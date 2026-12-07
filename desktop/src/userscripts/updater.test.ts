import { promises as fs } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareBundle, UserscriptStore } from './store';
import { UserscriptUpdater } from './updater';
import { UserscriptService } from './service';

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('./network', () => ({ scriptFetch: mocks.fetch, verifyIntegrity: vi.fn() }));
vi.mock('electron', () => ({
  ipcMain: { handle: (name: string, handler: (...args: any[]) => any) => mocks.handlers.set(name, handler),
    on: vi.fn(), removeHandler: (name: string) => mocks.handlers.delete(name), removeListener: vi.fn() },
  clipboard: {}, Notification: {}, shell: {},
}));

const source = (version = '1.0.0', extra = '') => `// ==UserScript==
// @name Update fixture
// @namespace shale.test
// @version ${version}
// @match https://example.com/*
// @grant GM_getValue
// @updateURL https://fixture.test/script.meta.js
// @downloadURL https://fixture.test/script.user.js
${extra}// ==/UserScript==
`;
const response = (body: string, status = 200, headers: Record<string, string> = {}) => ({
  status, statusText: '', url: 'https://fixture.test/script.meta.js', headers, bytes: Buffer.from(body),
});

describe('userscript manual installation and automatic schedule', () => {
  let root: string, store: UserscriptStore, updater: UserscriptUpdater, service: UserscriptService | undefined;
  let id: string;
  beforeEach(async () => {
    await fs.mkdir('/tmp/.agents', { recursive: true });
    root = await fs.mkdtemp('/tmp/.agents/shale-updater-unit-');
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-12-06T20:00:00Z'));
    mocks.fetch.mockReset(); mocks.handlers.clear();
    mocks.fetch.mockResolvedValue(response(source('2.0.0')));
    store = new UserscriptStore(path.join(root, 'vault'), path.join(root, 'data'), () => {});
    await store.load();
    id = await store.install(await prepareBundle(source()), { approve: true });
    await store.mutate(d => { d.autoUpdate = true; d.scripts[0].autoUpdate = true; d.scripts[0].enabled = true; });
    updater = new UserscriptUpdater(store, error => { throw error; });
  });
  afterEach(async () => {
    await service?.stop(); service = undefined;
    await updater.stop(); await store.dispose();
    vi.useRealTimers();
    await fs.rm(root, { recursive: true, force: true });
  });
  const request = (action: string, payload: Record<string, unknown> = {}) => mocks.handlers.get('userscripts:manage')!({}, action, payload);
  async function startService() {
    service = new UserscriptService({ dataDir: path.join(root, 'data'), fallbackVault: store.vault,
      window: () => null, hostAllowed: () => true });
    await service.start();
  }

  it('installs a same-permission update through the real manual check management action', async () => {
    await startService();
    await request('check', { id });
    const script = (await request('list')).scripts[0];
    expect(script.metadata.version).toBe('2.0.0');
    expect(script.update.state).toBe('updated');
  });

  it('still runs a due automatic check after a successful manual no-update check', async () => {
    mocks.fetch.mockResolvedValue(response(source()));
    await updater.check(id);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    updater.start();
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2));
  });

  it.each(['check', 'update'])('preserves identity, enablement, approval, GM data and automatic clock through %s', async action => {
    const autoCheckedAt = Date.now() - 3600000;
    await store.mutate(d => { d.scripts[0].update.autoCheckedAt = autoCheckedAt; });
    await store.setValues(id, { draft: 'preserve', options: { enabled: false } });
    const before = store.get(id);
    await startService();
    await request(action, { id });
    const after = (await request('list')).scripts[0];
    expect(after).toMatchObject({ id, enabled: true, autoUpdate: true, importedAt: before.importedAt,
      approved: before.approved, metadata: { version: '2.0.0' },
      update: { state: 'updated', autoCheckedAt, checkedAt: Date.now() } });
    expect(after.revision).toBe(before.revision + 1);
    expect(await request('values', { id })).toEqual({ draft: 'preserve', options: { enabled: false } });
    expect(JSON.parse(await fs.readFile(store.file, 'utf8')).scripts[0]).toEqual(after);
  });

  it('manually installs even with both automatic switches disabled', async () => {
    await store.mutate(d => { d.autoUpdate = false; d.scripts[0].autoUpdate = false; });
    await updater.check(id);
    expect(store.get(id)).toMatchObject({ autoUpdate: false, update: { state: 'updated' }, metadata: { version: '2.0.0' } });
    expect(store.get(id).update.autoCheckedAt).toBeUndefined();
  });

  it.each([200, 304])('keeps the automatic clock unchanged on manual metadata HTTP %s', async status => {
    const autoCheckedAt = Date.now() - 23 * 3600000;
    await store.mutate(d => { d.scripts[0].update = { state: 'current', autoCheckedAt,
      validators: { 'https://fixture.test/script.meta.js': { etag: 'fixture-etag', modified: 'fixture-date' } } }; });
    mocks.fetch.mockResolvedValue(response(source(), status));
    await updater.check(id);
    expect(store.get(id).update).toMatchObject({ state: 'current', checkedAt: Date.now(), autoCheckedAt });
    expect(mocks.fetch.mock.calls[0][1].headers).toEqual({ 'If-None-Match': 'fixture-etag', 'If-Modified-Since': 'fixture-date' });
    updater.start();
    vi.setSystemTime(Date.now() + 2 * 3600000);
    const dueAt = Date.now() + 60000;
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() => expect(store.get(id).update.autoCheckedAt).toBeGreaterThanOrEqual(dueAt));
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it('waits the configured interval between successful automatic checks', async () => {
    mocks.fetch.mockResolvedValue(response(source()));
    updater.start();
    const dueAt = Date.now() + 60000;
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() => expect(store.get(id).update.autoCheckedAt).toBeGreaterThanOrEqual(dueAt));
    await vi.advanceTimersByTimeAsync(60000);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 24 * 3600000);
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2));
  });

  it.each(['global', 'script'])('does not schedule when the %s automatic switch is disabled', async which => {
    await store.mutate(d => { if (which === 'global') d.autoUpdate = false; else d.scripts[0].autoUpdate = false; });
    updater.start();
    await vi.advanceTimersByTimeAsync(60000);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('installs an already downloaded candidate without another metadata or source request', async () => {
    const pending = await prepareBundle(source('2.0.0'));
    await store.mutate(d => { d.scripts[0].update = { state: 'available', pending, candidateId: 'downloaded', availableVersion: '2.0.0',
      autoCheckedAt: 123 }; });
    await updater.check(id);
    expect(store.get(id).update).toMatchObject({ state: 'updated', autoCheckedAt: 123 });
    expect(store.get(id).update.pending).toBeUndefined();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('keeps widened permissions pending and protects the exact candidate until approval', async () => {
    mocks.fetch.mockResolvedValue(response(source('2.0.0', '// @connect extra.test\n')));
    await store.mutate(d => { d.scripts[0].update.autoCheckedAt = 123; });
    await startService();
    await request('check', { id });
    const script = (await request('list')).scripts[0];
    expect(script.metadata.version).toBe('1.0.0');
    expect(script.update).toMatchObject({ state: 'approval-required', autoCheckedAt: 123, availableVersion: '2.0.0' });
    mocks.fetch.mockResolvedValue(response(source('3.0.0')));
    await request('check', { id }); await request('update', { id });
    expect((await request('list')).scripts[0].update).toEqual(script.update);
    await request('approve', { id, revision: script.revision, pending: true, candidateId: script.update.candidateId });
    const approved = (await request('list')).scripts[0];
    expect(approved).toMatchObject({ metadata: { version: '2.0.0' }, approved: { connects: ['extra.test'] },
      update: { state: 'updated', autoCheckedAt: 123, checkedAt: script.update.checkedAt } });
  });

  it('leaves a manual import review untouched by either kind of check', async () => {
    await store.install(await prepareBundle(source('2.0.0')),
      { sourceUrl: 'https://fixture.test/reimport.user.js' });
    const before = store.get(id);
    await updater.check(id);
    updater.start();
    await vi.advanceTimersByTimeAsync(60000);
    expect(store.get(id)).toEqual(before);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('retains the last successful clocks and validators when a manual request fails', async () => {
    const update = { state: 'current', checkedAt: 123, autoCheckedAt: 100,
      validators: { 'https://fixture.test/script.meta.js': { etag: 'keep' } } };
    await store.mutate(d => { d.scripts[0].update = update; });
    mocks.fetch.mockRejectedValue(new Error('offline fixture'));
    await updater.check(id);
    expect(store.get(id).update).toEqual({ ...update, state: 'error', error: 'Error: offline fixture' });
    expect(store.get(id).metadata.version).toBe('1.0.0');
  });

  it('retries a failed automatic request on the next tick instead of waiting 24 hours', async () => {
    mocks.fetch.mockRejectedValueOnce(new Error('offline fixture')).mockResolvedValue(response(source()));
    updater.start();
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() => expect(store.get(id).update.state).toBe('error'));
    expect(store.get(id).update.autoCheckedAt).toBeUndefined();
    const retryAt = Date.now();
    await vi.advanceTimersByTimeAsync(60000);
    await vi.waitFor(() => expect(store.get(id).update.autoCheckedAt).toBeGreaterThanOrEqual(retryAt));
    expect(store.get(id).update.error).toBeUndefined();
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
  });

  it.each(['identity', 'version', 'asset'])('retains the old installation and validators on a downloaded %s failure', async failure => {
    await store.mutate(d => { d.scripts[0].update = { state: 'current', checkedAt: 123, autoCheckedAt: 100,
      validators: { 'https://fixture.test/script.meta.js': { etag: 'keep' } } }; });
    const downloaded = failure === 'identity' ? source('2.0.0').replace('Update fixture', 'Other fixture')
      : failure === 'version' ? source('1.0.0') : source('2.0.0', '// @require https://fixture.test/missing.js\n');
    mocks.fetch.mockResolvedValueOnce(response(source('2.0.0'), 200, { etag: 'discard' }))
      .mockResolvedValueOnce(response(downloaded)).mockResolvedValue(response('', 404));
    await updater.check(id);
    expect(store.get(id)).toMatchObject({ metadata: { version: '1.0.0' },
      update: { state: 'error', checkedAt: 123, autoCheckedAt: 100,
        validators: { 'https://fixture.test/script.meta.js': { etag: 'keep' } } } });
  });

  it('coalesces concurrent manual and automatic callers into one download and installation', async () => {
    let finish!: (value: ReturnType<typeof response>) => void;
    mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const manual = updater.check(id);
    expect(updater.check(id)).toBe(manual);
    const automatic = updater.check(id, 'automatic');
    expect(automatic).toBe(manual);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    finish(response(source('2.0.0')));
    await Promise.all([manual, automatic]);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(store.get(id)).toMatchObject({ revision: 2, update: { state: 'updated', autoCheckedAt: Date.now() } });
  });

  it('does not overwrite a concurrent edit with a late download or error', async () => {
    let finish!: (value: ReturnType<typeof response>) => void;
    mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const check = updater.check(id);
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    await store.install(await prepareBundle(source('1.5.0')), { id, revision: store.get(id).revision });
    const edited = store.get(id);
    finish(response(source('2.0.0')));
    await check;
    expect(store.get(id)).toEqual(edited);
  });

  it('cancels an in-flight check without installing or changing either clock, then refuses new work', async () => {
    let finish!: (value: ReturnType<typeof response>) => void;
    mocks.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const before = store.get(id), check = updater.check(id, 'automatic');
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const stopped = updater.stop();
    finish(response(source('2.0.0')));
    await Promise.all([check, stopped]);
    expect(store.get(id)).toEqual(before);
    mocks.fetch.mockClear();
    await updater.check(id);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it('continues a batch after one script fails and installs the other script', async () => {
    const secondSource = source().replace('Update fixture', 'Second fixture');
    const second = await store.install(await prepareBundle(secondSource), { approve: true });
    mocks.fetch.mockRejectedValueOnce(new Error('first offline')).mockResolvedValue(response(secondSource.replace('1.0.0', '2.0.0')));
    await startService();
    await request('check');
    const scripts = (await request('list')).scripts;
    expect(scripts.find((s: { id: string }) => s.id === id).update.state).toBe('error');
    expect(scripts.find((s: { id: string }) => s.id === second).metadata.version).toBe('2.0.0');
  });
});
