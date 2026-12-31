import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import type { WebSocket } from 'ws';

const state = vi.hoisted(() => ({ root: '', native: {} as Record<string, unknown>, beforeSettings: undefined as (() => Promise<void>) | undefined,
  stream: undefined as import('node:stream').PassThrough | undefined }));
vi.mock('node:fs', async original => {
  const actual = await original<typeof import('node:fs')>();
  return { ...actual, createReadStream: (...args: Parameters<typeof actual.createReadStream>) => state.stream ?? actual.createReadStream(...args) };
});
vi.mock('./settings.js', () => ({
  getSettings: async () => ({ vault: { path: state.root, trash: '.trash', deleteMode: 'permanent' }, nativeFeatures: state.native }),
  updateSettings: async (change: (draft: any) => void) => {
    await state.beforeSettings?.();
    const draft = { vault: { path: state.root }, nativeFeatures: state.native };
    change(draft);
    return draft;
  },
}));
vi.mock('./git.js', () => ({ scheduleAutoCommitOnSave: vi.fn() }));
vi.mock('./fileupdates.js', () => ({ queueFileUpdate: async () => ({ status: 'indexed' }) }));
import { guardVaultMutations, withVaultMaintenance, bindMaintenanceClients, maintenanceClientMessage, beginBackgroundVaultWrite, vaultGeneration } from './vaultMaintenance.js';
import { vaultConfigurationIdentity } from './vaultConfiguration.js';
import { filesRouter } from '../routes/files.js';
import { indexFile, unindexFile } from './fileindex.js';
import { asyncHandler, errorHandler } from '../middleware/error.js';
import { nativeFeatureSettings } from './nativeFeatureSettings.js';
import { requireLocal, isLocalRequest } from '../middleware/localAccess.js';

const base = path.join(os.tmpdir(), '.agents');
let fixture = '', url = '', server: Server;
let finishWork: (() => void) | undefined;
beforeEach(async () => {
  await fs.mkdir(base, { recursive: true });
  fixture = await fs.mkdtemp(path.join(base, 'vault-request-lease-'));
  state.root = path.join(fixture, 'a'); state.native = {}; state.beforeSettings = undefined;
  await fs.mkdir(state.root); await fs.mkdir(path.join(fixture, 'b'));
  for (const root of ['a', 'b']) await fs.writeFile(path.join(fixture, root, 'same.md'), 'same bytes');
  const client = { readyState: 1, send(data: string) {
    const message = JSON.parse(data);
    if (message.phase === 'prepare') maintenanceClientMessage(client as unknown as WebSocket, {
      type: 'maintenance-ack', token: message.token, check: message.check, blockers: [],
    });
  } };
  bindMaintenanceClients(() => [client as unknown as WebSocket]);
  const app = express(); app.use(requireLocal, express.json()); app.use(guardVaultMutations);
  app.use('/api/files', filesRouter);
  app.get('/javascript-widget-runtime.js', (_req, res) => { res.type('js').send('/* public chart runtime */'); });
  app.get('/api/native-features', asyncHandler(async (_req, res) => { res.json(await nativeFeatureSettings()); }));
  app.post('/api/detached', asyncHandler(async (_req, res) => {
    const release = beginBackgroundVaultWrite();
    const pending = new Promise<void>(resolve => { finishWork = resolve; });
    void pending.finally(release);
    res.json({ ok: true });
  }));
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture port unavailable');
  url = `http://127.0.0.1:${address.port}`;
});
afterEach(async () => {
  finishWork?.(); finishWork = undefined;
  state.stream?.destroy(); state.stream = undefined;
  state.beforeSettings = undefined;
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  bindMaintenanceClients(() => []);
  if (path.dirname(fixture) !== base) throw new Error('Refusing fixture cleanup outside .agents');
  await fs.rm(fixture, { recursive: true, force: true });
});

it('denies opaque-origin reads and writes before reaching Vault routes', async () => {
  const runtime = await fetch(url + '/javascript-widget-runtime.js', { headers: { Origin: 'null' } });
  expect(runtime.status).toBe(200);
  expect(isLocalRequest({ headers: { host: '127.0.0.1', origin: 'null' }, socket: { remoteAddress: '127.0.0.1' } } as import('node:http').IncomingMessage)).toBe(false);
  const read = await fetch(url + '/api/files/content?path=same.md', { headers: { Origin: 'null' } });
  expect(read.status).toBe(403);
  const navigation = await fetch(url + '/api/native-features', { headers: { 'Sec-Fetch-Dest': 'iframe' } });
  expect(navigation.status).toBe(403);
  const write = await fetch(url + '/api/files/content?path=same.md', {
    method: 'PUT', headers: { Origin: 'null', 'Content-Type': 'application/json' }, body: JSON.stringify({ content: 'changed' }),
  });
  expect(write.status).toBe(403);
  expect(await fs.readFile(path.join(state.root, 'same.md'), 'utf8')).toBe('same bytes');
});

it('queues revision saves during sync and detects remote edits after publication', async () => {
  const vault = (await vaultConfigurationIdentity()).vault;
  const headers = { 'X-Vault-Identity': vault, 'Content-Type': 'application/json' };
  const content = url + '/api/files/content';
  const { revision } = await (await fetch(content + '?path=same.md', { headers })).json() as { revision: string };
  await fs.writeFile(path.join(state.root, 'other.md'), 'same bytes');
  const save = (path: string, baseRevision?: string) => fetch(content, {
    method: 'PUT', headers, body: JSON.stringify({ path, content: 'new edit', baseRevision }),
  });
  let edited!: Promise<Response>, unrelated!: Promise<Response>;
  await withVaultMaintenance(async () => {}, async () => {
    edited = save('same.md', revision);
    unrelated = save('other.md', revision);
    expect(await (await save('same.md')).json()).toMatchObject({ code: 'VAULT_BUSY' });
    expect(await fs.readFile(path.join(state.root, 'other.md'), 'utf8')).toBe('same bytes');
    await fs.writeFile(path.join(state.root, 'same.md'), 'incoming');
  }, { syncPaths: ['same.md'] });
  expect(await (await edited).json()).toMatchObject({ code: 'REVISION_CONFLICT' });
  expect((await unrelated).status).toBe(200);
  expect(await fs.readFile(path.join(state.root, 'same.md'), 'utf8')).toBe('incoming');
  expect(await fs.readFile(path.join(state.root, 'other.md'), 'utf8')).toBe('new edit');
});

it('rejects stale same-path same-revision writes and structural requests without any socket notification', async () => {
  const vault = (await vaultConfigurationIdentity()).vault;
  const initial = await fetch(url + '/api/files/content?path=same.md', { headers: { 'X-Vault-Identity': vault } });
  const file = await initial.json() as { vault: string; revision: string };
  expect(file.vault).toBe(vault);
  await withVaultMaintenance(async () => {}, async () => { state.root = path.join(fixture, 'b'); });
  for (const [route, method, body] of [
    ['/content', 'PUT', { path: 'same.md', content: 'wrong', baseRevision: file.revision }],
    ['/content', 'PUT', { path: 'new.md', content: 'wrong', createOnly: true }],
    ['/rename', 'PATCH', { from: 'same.md', to: 'renamed.md' }],
    ['/rename-batch', 'PATCH', { items: [{ from: 'same.md', to: 'renamed.md' }] }],
    ['/copy', 'POST', { from: 'same.md', to: 'copied.md' }],
    ['/folder', 'POST', { path: 'wrong' }],
    ['/?path=same.md', 'DELETE', undefined],
  ] as const) {
    const response = await fetch(url + '/api/files' + route, { method, headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': vault }, body: body ? JSON.stringify(body) : undefined });
    expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ code: 'VAULT_CHANGED' });
  }
  expect((await fetch(url + `/api/files/content?path=same.md&vault=${vault}`)).status).toBe(409);
  expect((await fetch(url + '/api/files/content?path=same.md')).status).toBe(409);
  for (const root of ['a', 'b']) {
    expect(await fs.readFile(path.join(fixture, root, 'same.md'), 'utf8')).toBe('same bytes');
    expect(await fs.readdir(path.join(fixture, root))).toEqual(['same.md']);
  }
});

it('keeps exact reads separate from explicit link resource resolution', async () => {
  const target = 'new/link-identity.md';
  await fs.mkdir(path.join(state.root, 'new'));
  await fs.writeFile(path.join(state.root, target), 'same name in another folder');
  indexFile(target);
  try {
    const vault = await vaultConfigurationIdentity();
    const content = `${url}/api/files/content?path=link-identity.md`;
    const options = { headers: { 'X-Vault-Identity': vault.vault } };
    expect((await fetch(content, options)).status).toBe(404);
    expect(await (await fetch(content + '&sourcePath=', options)).json()).toMatchObject({ path: target });
    expect(await (await fetch(content + '&sourcePath=new%2Fsource.md', options)).json()).toMatchObject({ path: target });
  } finally { unindexFile(target); }
});

it('keeps a disconnected HTTP write leased until its physical rename finishes', async () => {
  const vault = (await vaultConfigurationIdentity()).vault;
  let started!: () => void;
  const writing = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { finishWork = resolve; });
  const original = fs.rename.bind(fs);
  vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (String(to) === path.join(fixture, 'a', 'same.md')) { started(); await gate; }
    return original(from, to);
  });
  const controller = new AbortController();
  const request = fetch(url + '/api/files/content', { method: 'PUT', signal: controller.signal,
    headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': vault }, body: JSON.stringify({ path: 'same.md', content: 'completed in A' }) }).catch(() => undefined);
  await writing; controller.abort(); await request;
  let switched = false;
  const switching = withVaultMaintenance(async () => {}, async () => { state.root = path.join(fixture, 'b'); switched = true; });
  await new Promise(resolve => setTimeout(resolve, 45));
  expect(switched).toBe(false);
  finishWork!(); await switching;
  expect(await fs.readFile(path.join(fixture, 'a', 'same.md'), 'utf8')).toBe('completed in A');
  expect(await fs.readFile(path.join(fixture, 'b', 'same.md'), 'utf8')).toBe('same bytes');
});

it('holds a delayed text read on its original Vault until its snapshot settles', async () => {
  const vault = (await vaultConfigurationIdentity()).vault;
  const read = fs.readFile.bind(fs);
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { finishWork = resolve; });
  vi.spyOn(fs, 'readFile').mockImplementation(async (...args: Parameters<typeof fs.readFile>) => {
    const result = await read(...args);
    if (String(args[0]) === path.join(fixture, 'a', 'same.md')) { started(); await gate; }
    return result;
  });
  const request = fetch(url + '/api/files/content?path=same.md', { headers: { 'X-Vault-Identity': vault } });
  await reading;
  let switched = false;
  const switching = withVaultMaintenance(async () => {}, async () => { switched = true; state.root = path.join(fixture, 'b'); });
  await new Promise(resolve => setTimeout(resolve, 35));
  expect(switched).toBe(false);
  finishWork!();
  const response = await request;
  expect(await response.json()).toMatchObject({ content: 'same bytes', vault });
  await switching;
  expect(switched).toBe(true);
});

it('waits for actual GET migration writes and releases failed route/background operations exactly once', async () => {
  let started!: () => void;
  const migrating = new Promise<void>(resolve => { started = resolve; });
  const gate = new Promise<void>(resolve => { finishWork = resolve; });
  state.beforeSettings = async () => { started(); await gate; };
  const controller = new AbortController();
  const request = fetch(url + '/api/native-features', { signal: controller.signal }).catch(() => undefined);
  await migrating; controller.abort(); await request;
  let switched = false;
  const switching = withVaultMaintenance(async () => {}, async () => { state.root = path.join(fixture, 'b'); switched = true; });
  expect((await fetch(url + '/api/native-features')).status).toBe(409);
  expect(switched).toBe(false);
  finishWork!(); await switching;
  expect(Object.keys(state.native)).toHaveLength(1);
  const release = beginBackgroundVaultWrite(); release(); release();
  const generation = vaultGeneration();
  expect((await fetch(url + '/api/files/content?path=missing.md', { headers: { 'X-Vault-Identity': (await vaultConfigurationIdentity()).vault } })).status).toBe(404);
  expect(vaultGeneration()).toBe(generation);
  await withVaultMaintenance(async () => {}, async () => {});
});

it('keeps detached background work leased after the originating handler returns', async () => {
  expect((await fetch(url + '/api/detached', { method: 'POST' })).status).toBe(200);
  let maintained = false;
  const maintenance = withVaultMaintenance(async () => {}, async () => { maintained = true; });
  await new Promise(resolve => setTimeout(resolve, 45));
  expect(maintained).toBe(false);
  finishWork!(); await maintenance;
  expect(maintained).toBe(true);
});

it('holds the read operation through the last media-stream byte', async () => {
  await fs.writeFile(path.join(state.root, 'media.bin'), 'firstlast');
  state.stream = new PassThrough();
  const request = fetch(url + `/api/files/content?path=media.bin&vault=${(await vaultConfigurationIdentity()).vault}`);
  state.stream.write('first');
  const response = await request;
  let maintained = false;
  const maintenance = withVaultMaintenance(async () => {}, async () => { maintained = true; });
  await new Promise(resolve => setTimeout(resolve, 45));
  expect(maintained).toBe(false);
  state.stream.end('last');
  expect(await response.text()).toBe('firstlast');
  await maintenance;
  expect(maintained).toBe(true);
});

it('serves scoped PDF bytes and ranges while rejecting missing and stale identities', async () => {
  const bytes = '%PDF-1.7\nfixture PDF bytes\n%%EOF';
  await fs.writeFile(path.join(state.root, 'paper.pdf'), bytes);
  const vault = (await vaultConfigurationIdentity()).vault;
  const scoped = url + `/api/files/content?path=paper.pdf&vault=${vault}`;
  const response = await fetch(scoped);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe('application/pdf');
  expect(await response.text()).toBe(bytes);
  const partial = await fetch(scoped, { headers: { Range: 'bytes=0-7' } });
  expect(partial.status).toBe(206);
  expect(partial.headers.get('content-range')).toBe(`bytes 0-7/${bytes.length}`);
  expect(await partial.text()).toBe('%PDF-1.7');
  for (const request of [
    fetch(url + '/api/files/content?path=paper.pdf'),
    fetch(scoped, { headers: { 'X-Vault-Identity': 'old-vault' } }),
    fetch(url + '/api/files/content?path=paper.pdf&vault=old-vault'),
  ]) {
    const rejected = await request;
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject({ code: 'VAULT_CHANGED' });
  }
  expect((await vaultConfigurationIdentity()).vault).toBe(vault);
});

it('allows only same-app HTML preview navigations with an offline opaque response', async () => {
  await fs.writeFile(path.join(state.root, 'graph.html'), '<!doctype html><body><script>window.test=1</script></body>');
  const query = '/api/files/content?path=graph.html&htmlPreview=1&resizeToken=00000000-0000-0000-0000-000000000000&vault=' + (await vaultConfigurationIdentity()).vault;
  for (const referer of [undefined, 'https://example.com/', url.replace('127.0.0.1', 'localhost') + '/']) {
    const res = await fetch(url + query, { headers: { 'Sec-Fetch-Dest': 'iframe', ...(referer ? { Referer: referer } : {}) } });
    expect(res.status).toBe(403);
  }
  const response = await fetch(url + query, { headers: { 'Sec-Fetch-Dest': 'iframe', Referer: url + '/' } });
  expect(response.status).toBe(200);
  expect(response.headers.get('content-security-policy')).toContain('sandbox allow-scripts');
  expect(response.headers.get('content-security-policy')).toContain("connect-src 'none'");
  expect(await response.text()).toContain('shale-html-height');
  const opaque = await fetch(url + query, { headers: { 'Sec-Fetch-Dest': 'iframe', Referer: url + '/', Origin: 'null' } });
  expect(opaque.status).toBe(403);
});
