import { expect, it, vi } from 'vitest';
import { startAutoSync, stopAutoSync } from './autosync.js';

const sync = vi.hoisted(() => vi.fn());
vi.mock('./git.js', () => ({ sync }));
vi.mock('./gitPreferences.js', () => ({ gitPreferences: async () => ({ enabled: true, autoSync: true, intervalSec: 300 }) }));
vi.mock('./fileSyncPreferences.js', () => ({ fileSyncPreferences: async () => ({ enabled: true }) }));

it('retries a backup skipped during maintenance on the next tick and respects the interval after success', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  sync.mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'VAULT_BUSY' })).mockResolvedValue({ ok: true, log: [] });
  try {
    startAutoSync();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(270_000);
    expect(sync).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sync).toHaveBeenCalledTimes(3);
  } finally {
    await stopAutoSync();
    warn.mockRestore();
    vi.useRealTimers();
  }
});
