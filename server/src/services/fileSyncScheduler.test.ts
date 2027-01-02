import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileSyncStatus } from '../contracts/fileSync.js';

const fixture = vi.hoisted(() => ({
  enabled: true,
  run: vi.fn<(options: { probe?: boolean }) => Promise<Partial<FileSyncStatus>>>(),
  rescan: vi.fn(),
}));
vi.mock('./vaultFile.js', () => ({ getVaultRoot: async () => '/fixture', vaultPathKey: (root: string) => root }));
vi.mock('./fileSyncPreferences.js', () => ({ fileSyncPreferences: async () => ({ enabled: fixture.enabled, intervalSec: 3600 }) }));
vi.mock('./fileupdates.js', () => ({ setFileSyncNotifier: vi.fn() }));
vi.mock('./vaultMaintenance.js', () => ({}));
vi.mock('./vaultConfiguration.js', () => ({}));
vi.mock('./gitPreferences.js', () => ({}));
vi.mock('./realtime.js', () => ({ broadcast: vi.fn() }));
vi.mock('./fileSyncEngine.js', () => ({
  FileSyncEngine: class {
    constructor(_root: string, _directory: string, readonly preferences: { enabled: boolean }) {}
    load = async () => {};
    noteChanged = vi.fn();
    run = fixture.run;
    status = () => ({ phase: 'disabled' });
    requestFullScan = fixture.rescan;
  },
}));

let service: typeof import('./fileSync.js');
beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers();
  fixture.enabled = true;
  fixture.run.mockReset().mockResolvedValue({ phase: 'idle' });
  fixture.rescan.mockClear();
  service = await import('./fileSync.js');
  service.startFileSync();
  await service.fileSyncEngine();
});
afterEach(async () => {
  await service.stopFileSync();
  vi.useRealTimers();
});

it('coalesces short bursts and bounds continuous saves from the first change', async () => {
  for (let i = 0; i < 6; i++) {
    service.noteFileSyncChange('board.md');
    await vi.advanceTimersByTimeAsync(200);
  }
  expect(fixture.run).toHaveBeenCalledTimes(1);
  service.noteFileSyncChange('board.md');
  await vi.advanceTimersByTimeAsync(349);
  expect(fixture.run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fixture.run).toHaveBeenCalledTimes(2);
});

it('drains busy-time saves once without waiting for a pulse, manual sync or interval', async () => {
  let release!: () => void;
  fixture.run.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ phase: 'idle' }); }));
  const first = service.runFileSync();
  await vi.advanceTimersByTimeAsync(0);
  for (const file of ['board.md', 'other.md']) {
    service.noteFileSyncChange(file);
    await vi.advanceTimersByTimeAsync(400);
  }
  expect(fixture.run).toHaveBeenCalledTimes(1);
  release();
  await first;
  await vi.advanceTimersByTimeAsync(0);
  expect(fixture.run).toHaveBeenCalledTimes(2);
  expect(fixture.rescan).not.toHaveBeenCalled();
});

it('queues one follow-up behind a busy pass and upgrades it to a requested manual scan', async () => {
  let release!: () => void;
  fixture.run.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ phase: 'idle' }); }));
  const first = service.runFileSync();
  await vi.advanceTimersByTimeAsync(0);
  service.noteFileSyncChange('board.md');
  await vi.advanceTimersByTimeAsync(400);
  service.noteFileSyncChange('other.md');
  await vi.advanceTimersByTimeAsync(400);
  const manual = service.runFileSync({ rescan: true });
  expect(fixture.run).toHaveBeenCalledTimes(1);
  expect(fixture.rescan).not.toHaveBeenCalled();
  release();
  await Promise.all([first, manual]);
  expect(fixture.run).toHaveBeenCalledTimes(2);
  expect(fixture.rescan).toHaveBeenCalledTimes(1);
});

it('shares the two-second cadence across windows and expires seven seconds after the last pulse', async () => {
  await service.runFileSync();
  fixture.run.mockClear();
  service.noteBoardActive();
  service.noteBoardActive();
  await vi.advanceTimersByTimeAsync(5000);
  expect(fixture.run).toHaveBeenCalledTimes(2);
  service.noteBoardActive();
  await vi.advanceTimersByTimeAsync(10000);
  expect(fixture.run).toHaveBeenCalledTimes(5);
  expect(fixture.run.mock.calls.every(args => args[0]?.probe)).toBe(true);
});

it('never activates disabled sync or restarts a stopped service', async () => {
  fixture.enabled = false;
  service.noteBoardActive();
  await vi.advanceTimersByTimeAsync(5000);
  expect(fixture.run).not.toHaveBeenCalled();
  await service.stopFileSync();
  fixture.enabled = true;
  service.noteBoardActive();
  service.noteFileSyncChange('board.md');
  await vi.advanceTimersByTimeAsync(10000);
  expect(fixture.run).not.toHaveBeenCalled();
});
