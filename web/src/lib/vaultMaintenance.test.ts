import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const host = vi.hoisted(() => ({ pending: 0, changed: undefined as (() => void) | undefined,
  snapshots: [] as { id: string; dirty?: boolean; saving?: boolean }[], stale: false }));
vi.mock('./documents', () => ({ documents: { snapshots: () => host.snapshots } }));
vi.mock('./store', () => ({ useStore: { getState: () => ({ vaultSessionStale: host.stale }), setState: vi.fn() } }));
vi.mock('./api', () => ({ pendingMutations: () => host.pending,
  subscribeMutations: (listener: () => void) => { host.changed = listener; return () => { host.changed = undefined; }; } }));
import { bindVaultMaintenance, workspaceMaintenanceBlockers } from './vaultMaintenance';
let unbind: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers(); host.pending = 0; host.snapshots = []; host.stale = false;
  vi.stubGlobal('window', new EventTarget()); vi.stubGlobal('WebSocket', { OPEN: 1 });
});
afterEach(() => { unbind?.(); unbind = undefined; vi.unstubAllGlobals(); vi.useRealTimers(); });
function inspect() {
  const socket = Object.assign(new EventTarget(), { readyState: 1, send: vi.fn() });
  unbind = bindVaultMaintenance(socket as unknown as WebSocket);
  socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'maintenance', phase: 'inspect', token: 't', check: 'c' }) }));
  return socket;
}
it('waits for overlapping writes to settle before the authoritative inspection acknowledgment', async () => {
  host.pending = 1; const socket = inspect();
  expect(workspaceMaintenanceBlockers()).toContain('仍有写入请求未完成');
  await vi.advanceTimersByTimeAsync(100); expect(socket.send).not.toHaveBeenCalled();
  host.pending = 0; host.changed?.(); await vi.advanceTimersByTimeAsync(0);
  expect(JSON.parse(socket.send.mock.lastCall![0]).blockers).toEqual([]);
  expect(host.changed).toBeUndefined();
});
it('retains pending writes after the bounded wait and retains dirty/conflict state after a write settles', async () => {
  host.pending = 1; const socket = inspect();
  await vi.advanceTimersByTimeAsync(750);
  expect(JSON.parse(socket.send.mock.lastCall![0]).blockers).toContain('仍有写入请求未完成');
  unbind?.(); host.pending = 1; host.snapshots = [{ id: 'a.md', dirty: true }];
  const next = inspect(); host.pending = 0; host.changed?.(); await vi.advanceTimersByTimeAsync(0);
  expect(JSON.parse(next.send.mock.lastCall![0]).blockers).toContain('有未保存或冲突的文档，请先保存');
});

it('answers sync immediately with only affected paths even with native plugins and pending saves', () => {
  Object.assign(window, { shaleDesktop: { nativePlugins: true } });
  host.pending = 1;
  host.snapshots = [{ id: 'edited.md', dirty: true }, { id: 'clean.md' }, { id: 'saving.md', saving: true }];
  const socket = Object.assign(new EventTarget(), { readyState: 1, send: vi.fn() });
  unbind = bindVaultMaintenance(socket as unknown as WebSocket);
  const prepare = () => socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
    type: 'maintenance', phase: 'prepare', token: 'sync', check: 'c', syncPaths: true,
  }) }));
  prepare();
  expect(JSON.parse(socket.send.mock.lastCall![0])).toEqual({
    type: 'maintenance-ack', token: 'sync', check: 'c', blockers: [], pathBlockers: ['edited.md', 'saving.md'],
  });
  host.stale = true;
  prepare();
  expect(JSON.parse(socket.send.mock.lastCall![0]).blockers).toHaveLength(1);
});

it('allows switching and cleanup in native plugin mode when there is no unsaved work', () => {
  Object.assign(window, { shaleDesktop: { nativePlugins: true } });
  expect(workspaceMaintenanceBlockers()).toEqual([]);
  host.snapshots = [{ id: 'note.md', dirty: true }];
  expect(workspaceMaintenanceBlockers()).toEqual(['有未保存或冲突的文档，请先保存']);
});
