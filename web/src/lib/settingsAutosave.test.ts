import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsAutosave } from './settingsAutosave';

type Preferences = { branch: string; enabled: boolean };
const defer = () => {
  let resolve!: () => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
afterEach(() => vi.useRealTimers());

describe('settings autosave queue', () => {
  it('flushes the current draft before its typing delay and serializes writes', async () => {
    vi.useFakeTimers();
    const first = defer();
    const persist = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(undefined);
    const saver = new SettingsAutosave<Preferences>({ persist });
    saver.change('branch', 'edited', true);
    expect(persist).not.toHaveBeenCalled();
    const flushed = saver.flush();
    await Promise.resolve();
    expect(persist).toHaveBeenCalledWith({ branch: 'edited' });
    saver.change('enabled', true);
    await Promise.resolve();
    expect(persist).toHaveBeenCalledTimes(1);
    first.resolve();
    await flushed;
    expect(await saver.flush()).toBe(true);
    expect(persist).toHaveBeenLastCalledWith({ enabled: true });
    expect(saver.getSnapshot().draft).toEqual({});
  });

  it('keeps a failed draft, reports failure to dependent actions, and retries it', async () => {
    const onIdle = vi.fn(), detached = vi.fn();
    const persist = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    const saver = new SettingsAutosave<Preferences>({ persist, onIdle, onDetachedError: detached });
    saver.change('branch', 'local edit', true);
    expect(await saver.flush()).toBe(false);
    expect(saver.getSnapshot()).toMatchObject({ draft: { branch: 'local edit' }, errors: { branch: '保存失败：offline' }, retryable: true });
    expect(onIdle).not.toHaveBeenCalled();
    expect(detached).toHaveBeenCalledWith('保存失败：offline');
    expect(await saver.flush()).toBe(true);
    expect(persist).toHaveBeenLastCalledWith({ branch: 'local edit' });
    expect(onIdle).toHaveBeenCalledTimes(1);
    expect(saver.busy()).toBe(false);
  });

  it('does not let an older response erase a newer invalid edit', async () => {
    const pending = defer();
    const saver = new SettingsAutosave<Preferences>({ persist: () => pending.promise,
      validate: (key, value) => key === 'branch' && !value ? '分支不能为空' : undefined });
    saver.change('branch', 'valid');
    await Promise.resolve();
    saver.change('branch', '');
    pending.resolve();
    expect(await saver.flush()).toBe(false);
    expect(saver.getSnapshot()).toMatchObject({ draft: { branch: '' }, errors: { branch: '分支不能为空' } });
  });

  it('lets the user explicitly discard a failed or invalid draft before closing', async () => {
    const persist = vi.fn().mockRejectedValue(new Error('offline'));
    const saver = new SettingsAutosave<Preferences>({ persist, validate: (key, value) => key === 'branch' && !value ? '请输入分支' : undefined });
    saver.change('branch', 'failed', true);
    expect(await saver.flush()).toBe(false);
    expect(saver.getSnapshot().canDiscard).toBe(true);
    expect(saver.discard()).toBe(true);
    expect(saver.busy()).toBe(false);
    expect(await saver.flush()).toBe(true);
    saver.change('branch', '');
    expect(await saver.flush()).toBe(false);
    saver.discard();
    expect(await saver.flush()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('saves the newer value after a failed older request without restoring its error', async () => {
    const pending = defer();
    const persist = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined);
    const saver = new SettingsAutosave<Preferences>({ persist });
    saver.change('branch', 'old');
    await Promise.resolve();
    saver.change('branch', 'new');
    pending.reject(new Error('old request failed'));
    expect(await saver.flush()).toBe(true);
    expect(persist.mock.calls).toEqual([[{ branch: 'old' }], [{ branch: 'new' }]]);
    expect(saver.getSnapshot()).toEqual({ errors: {}, draft: {}, retryable: false, canDiscard: false });
  });
});
