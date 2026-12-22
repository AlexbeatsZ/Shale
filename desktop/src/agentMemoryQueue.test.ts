import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import { memoryQueue, type MemoryWork } from './agentMemoryQueue';
import type { AgentMode, AgentTurn } from './agentTypes';

vi.mock('electron', () => ({
  safeStorage: {
    encryptStringAsync: async (text: string) => Buffer.from(Buffer.from(text).toString('base64')),
    decryptStringAsync: async (data: Buffer) => ({ result: Buffer.from(data.toString(), 'base64').toString() }),
  },
  dialog: {}, shell: {},
}));
const win = { id: 2, isDestroyed: () => false } as BrowserWindow;
let root: string, vault: string, mode: AgentMode, busy: boolean;
const id = 'msg-u-' + 'd'.repeat(32);
const infer = vi.fn(async () => '{"candidates":[]}');
const host = {
  sources: () => async () => new Map([[id, turn.pagePath]]),
  busy: () => busy,
  read: async () => ({ memory: 'auto' as const, mode }),
  run: async (_win: BrowserWindow, _turn: AgentTurn, _page: string, work: MemoryWork) => work(infer, new AbortController().signal),
};
const create = () => memoryQueue(root, root, host);
const turn = { id: randomUUID(), skillQuestion: '我学习到了积分', pagePath: '学习/数学/问答.md',
  account: 'test', model: 'study', effort: '', messages: [] };
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  infer.mockClear();
  mode = 'full';
  busy = false;
  const temp = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
  await fs.mkdir(temp, { recursive: true });
  root = await fs.realpath(await fs.mkdtemp(path.join(temp, 'agent-jobs-')));
  vault = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('base64url');
  await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({ vault: { path: root, agentFolder: '学习' } }));
});
afterEach(async () => { vi.useRealTimers(); await fs.rm(root, { recursive: true, force: true }); });
async function waitIdle(q: ReturnType<typeof create>) {
  for (let i = 0; i < 100; i++) if (!(await q.action(win, vault, 'status')).running) return;
  throw Error('Queue still running');
}

it('only accepts the saving window, waits for idle and resumes encrypted jobs on restart', async () => {
  const q = create();
  q.offer(2, turn, vault + '.' + randomUUID(), '学习', '完整回答');
  await q.saved({ id: 3 } as BrowserWindow, turn.id, id);
  expect((await q.action(win, vault, 'status')).pending).toBe(0);
  await q.saved(win, turn.id, id);
  expect((await q.action(win, vault, 'status')).pending).toBe(1);
  expect(await fs.readFile(path.join(root, 'memory-jobs', vault, id), 'utf8')).not.toContain('积分');
  vi.clearAllTimers();
  const resumed = create();
  resumed.wake(win, vault);
  busy = true;
  await vi.advanceTimersByTimeAsync(90000);
  expect(infer).not.toHaveBeenCalled();
  busy = false;
  await vi.advanceTimersByTimeAsync(90000);
  await waitIdle(resumed);
  expect(infer).toHaveBeenCalledOnce();
  expect((await resumed.action(win, vault, 'status')).pending).toBe(0);
});

it('queues ordinary numeric token budgets for memory extraction', async () => {
  const q = create();
  const budgetTurn = { ...turn, id: randomUUID(), skillQuestion: 'token = 4096, max_tokens: 8192' };
  q.offer(2, budgetTurn, vault + '.' + randomUUID(), '学习', '保留 token: 8192');
  await q.saved(win, budgetTurn.id, id);
  expect((await q.action(win, vault, 'status')).pending).toBe(1);
});

it('revocation discards both pending snapshots and unconfirmed answers', async () => {
  const q = create();
  q.offer(2, turn, vault + '.' + randomUUID(), '学习', '完整回答');
  await q.saved(win, turn.id, id);
  q.offer(2, turn, vault + '.' + randomUUID(), '学习', '另一个回答');
  mode = 'vault';
  await q.reset(vault);
  mode = 'full';
  await q.saved(win, turn.id, id);
  await vi.advanceTimersByTimeAsync(180000);
  expect(infer).not.toHaveBeenCalled();
  expect((await q.action(win, vault, 'status')).pending).toBe(0);
});
