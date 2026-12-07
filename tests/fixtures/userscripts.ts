import { app, BrowserWindow, session } from 'electron';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { scriptFetch } from '../../desktop/src/userscripts/network';
import { prepareBundle, UserscriptStore } from '../../desktop/src/userscripts/store';
import { identity } from '../../desktop/src/userscripts/metadata';
import { UserscriptUpdater } from '../../desktop/src/userscripts/updater';
import { UserscriptService } from '../../desktop/src/userscripts/service';

async function main() {
const root = process.argv[2];
app.setPath('userData', path.join(root, 'profile'));
await app.whenReady();
let targetRequests = 0;
const target = createServer((req, res) => {
  targetRequests++;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ method: req.method, headers: req.headers }));
});
await new Promise<void>(resolve => target.listen(0, '127.0.0.1', resolve));
const targetOrigin = `http://127.0.0.1:${(target.address() as { port: number }).port}`;
const source = (version: string) => `// ==UserScript==\n// @name Network fixture\n// @namespace shale.test\n// @version ${version}\n// @match https://example.com/*\n// @grant none\n// ==/UserScript==\n`;
let managedVersion = '1.0.0', managedApproval = false, managedFailure = false, managedHold = false, heldRequests = 0;
const managedRequests = { metadata: 0, source: 0 };
const managedSource = () => source(managedVersion).replace('Network fixture', 'Managed fixture')
  .replace('// ==/UserScript==', `// @updateURL ${origin}/managed.meta.js\n// @downloadURL ${origin}/managed.user.js\n${managedApproval ? '// @connect extra.test\n' : ''}// ==/UserScript==`);
const server = createServer((req, res) => {
  const url = new URL(req.url!, 'http://fixture');
  if (url.pathname === '/managed.meta.js' || url.pathname === '/managed.user.js') {
    managedRequests[url.pathname.endsWith('.meta.js') ? 'metadata' : 'source']++;
    if (managedHold) { heldRequests++; res.write('// held fixture'); return; }
    if (managedFailure) { res.writeHead(503).end(); return; }
    const etag = '"managed-' + managedVersion + '"';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/javascript', ETag: etag }).end(managedSource()); return;
  }
  if (url.pathname === '/script.user.js') { res.end(source('2.0.0')); return; }
  if (url.pathname === '/latest.user.js') { res.writeHead(302, { Location: '/script.user.js' }).end(); return; }
  if (url.pathname === '/cross') { res.writeHead(302, { Location: targetOrigin }).end(); return; }
  if (url.pathname === '/local') { res.writeHead(302, { Location: '/echo' }).end(); return; }
  if (url.pathname === '/post') { res.writeHead(303, { Location: '/echo' }).end(); return; }
  if (url.pathname === '/preserve') { res.writeHead(307, { Location: '/echo' }).end(); return; }
  if (url.pathname === '/loop') { res.writeHead(302, { Location: '/loop' }).end(); return; }
  if (url.pathname === '/denied') { res.writeHead(302, { Location: 'file:///etc/passwd' }).end(); return; }
  if (url.pathname === '/sized') { res.writeHead(200, { 'Content-Length': 1024 }); res.end('x'.repeat(1024)); return; }
  if (url.pathname === '/chunked') { res.write('x'.repeat(64)); res.end('x'.repeat(64)); return; }
  if (url.pathname === '/slow') { return; }
  if (url.pathname === '/slow-body') { res.write('start'); return; }
  if (url.pathname === '/cached') { res.writeHead(304).end(); return; }
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => res.end(JSON.stringify({ method: req.method, headers: req.headers, body })));
});
await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
let service: UserscriptService | undefined, window: BrowserWindow | undefined;
const waitFor = async (test: () => boolean | Promise<boolean>, timeout = 5000) => {
  const end = Date.now() + timeout;
  while (!await test()) {
    if (Date.now() >= end) throw new Error('Userscript fixture condition timed out');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
};
try {
  const redirect = await scriptFetch(origin + '/latest.user.js');
  assert.equal(redirect.status, 200);
  assert.equal(redirect.url, origin + '/script.user.js');
  assert.match(redirect.bytes.toString(), /@version 2.0.0/);
  const headers = { Authorization: 'fixture-secret', Cookie: 'fixture=cookie' };
  const cross = JSON.parse((await scriptFetch(origin + '/cross', { headers })).bytes.toString());
  assert.equal(cross.headers.authorization, undefined);
  assert.equal(cross.headers.cookie, undefined);
  const local = JSON.parse((await scriptFetch(origin + '/local', { headers })).bytes.toString());
  assert.equal(local.headers.authorization, headers.Authorization);
  const before = targetRequests;
  await assert.rejects(scriptFetch(origin + '/cross', { allow: url => new URL(url).origin === origin }), /URL denied/);
  assert.equal(targetRequests, before, 'Denied redirect must not reach target');
  await assert.rejects(scriptFetch(origin + '/denied'), /URL denied/);
  await assert.rejects(scriptFetch(origin + '/loop'), /Too many redirects/);
  const post = JSON.parse((await scriptFetch(origin + '/post', { method: 'POST', body: 'payload', headers: { 'Content-Type': 'text/plain' } })).bytes.toString());
  assert.equal(post.method, 'GET');
  assert.equal(post.body, '');
  assert.equal(post.headers['content-type'], undefined);
  const preserve = JSON.parse((await scriptFetch(origin + '/preserve', { method: 'POST', body: 'payload' })).bytes.toString());
  assert.equal(preserve.method, 'POST');
  assert.equal(preserve.body, 'payload');
  assert.equal((await scriptFetch(origin + '/post', { method: 'HEAD' })).bytes.length, 0);
  assert.equal((await scriptFetch(origin + '/cached')).status, 304);
  for (const route of ['/sized', '/chunked']) await assert.rejects(scriptFetch(origin + route, { maxBytes: 32 }), /size limit/);
  for (const route of ['/slow', '/slow-body']) await assert.rejects(scriptFetch(origin + route, { timeout: 150 }), /timeout/i);
  const controller = new AbortController();
  const aborted = scriptFetch(origin + '/slow-body', { signal: controller.signal });
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(aborted, /abort/i);
  const browsing = session.fromPartition('userscripts-cookie-fixture');
  await browsing.cookies.set({ url: origin, name: 'fixture', value: 'cookie' });
  assert.equal(JSON.parse((await scriptFetch(origin + '/echo', { session: browsing })).bytes.toString()).headers.cookie, undefined);
  assert.match(JSON.parse((await scriptFetch(origin + '/echo', { session: browsing, anonymous: false })).bytes.toString()).headers.cookie, /fixture=cookie/);

  const vault = path.join(root, 'vault');
  const store = new UserscriptStore(vault, path.join(root, 'data'), () => {});
  await store.load();
  const bundle = await prepareBundle(source('1.0.0'));
  const id = await store.install(bundle, { sourceUrl: origin + '/latest.user.js', approve: true });
  await store.setValues(id, { installed: 'preserve me' });
  const reloaded = new UserscriptStore(vault, path.join(root, 'data'), () => {});
  await reloaded.load();
  assert.deepEqual(reloaded.values(id), { installed: 'preserve me' });
  const updater = new UserscriptUpdater(reloaded, error => { throw error; });
  await updater.check(id);
  assert.equal(reloaded.get(id).metadata.version, '2.0.0');
  assert.equal(reloaded.get(id).update.state, 'updated');
  assert.deepEqual(reloaded.values(id), { installed: 'preserve me' });
  await updater.stop();
  await reloaded.dispose();
  await store.dispose();
  console.log('Userscripts: real Electron redirects, allow checks, credential stripping, methods, limits, timeout/abort, cookies, orphan cleanup and updater passed');

  // Exercise the actual service, production preload and settings buttons. This
  // process never loads the desktop main, daily profile, Vault or host server.
  window = new BrowserWindow({ show: false, webPreferences: { preload: path.join(root, 'preload.cjs'), sandbox: true, contextIsolation: true } });
  service = new UserscriptService({ dataDir: path.join(root, 'managed-data'), fallbackVault: path.join(root, 'managed-vault'),
    window: () => window ?? null, hostAllowed: event => event.sender === window?.webContents && event.senderFrame === window.webContents.mainFrame });
  await service.start();
  await window.loadFile(path.join(root, 'settings.html'));
  const run = <T>(code: string): Promise<T> => window!.webContents.executeJavaScript(code);
  const request = <T = any>(action: string, payload = {}): Promise<T> => run(`window.shaleDesktop.userscripts.request(${JSON.stringify(action)}, ${JSON.stringify(payload)})`);
  const list = () => request('list');
  const script = async () => (await list()).scripts[0];
  const idle = () => run<boolean>(`document.querySelector('[aria-label="内置浏览器用户脚本"]')?.getAttribute('aria-busy') === 'false'`);
  await waitFor(idle);
  const managedId = await request<string>('import', { url: origin + '/managed.user.js' });
  await request('approve', { id: managedId, revision: (await script()).revision });
  await request('configure', { id: managedId, enabled: true, autoUpdate: true });
  await request('settings', { autoUpdate: true });
  await request('set-values', { id: managedId, values: { draft: 'preserve me' } });
  await waitFor(() => run<boolean>(`!![...document.querySelectorAll('h3')].find(e => e.textContent === 'Managed fixture')`));
  const clickCheck = async (all = false) => {
    await waitFor(idle);
    await run(`(() => {
      const group = [...document.querySelectorAll('.setting-group')].find(e => e.querySelector('h3')?.textContent === ${JSON.stringify(all ? '更新调度' : 'Managed fixture')});
      [...group.querySelectorAll('button')].find(e => e.textContent === '检查更新').click();
    })()`);
  };
  managedVersion = '2.0.0';
  await clickCheck();
  await waitFor(async () => (await script()).metadata.version === '2.0.0' && await idle());
  const updated = await script();
  assert.equal(updated.update.state, 'updated');
  assert.equal(updated.update.pending, undefined);
  assert.equal(updated.update.autoCheckedAt, undefined);
  assert.deepEqual(await request('values', { id: managedId }), { draft: 'preserve me' });
  assert.equal(updated.enabled, true); assert.equal(updated.autoUpdate, true);
  assert.equal(managedRequests.metadata, 1); assert.equal(managedRequests.source, 2);
  await clickCheck(true);
  await waitFor(async () => (await script()).update.state === 'current' && await idle());
  assert.equal((await script()).update.autoCheckedAt, undefined, 'Manual 304 must not move the automatic clock');
  console.log('Userscripts: settings single/all check buttons automatically installed and preserved ID, flags, GM values; manual 304 kept automatic check due');

  managedVersion = '3.0.0';
  console.log('Userscripts: waiting for the real 60-second automatic tick in the hidden fixture');
  await waitFor(async () => (await script()).metadata.version === '3.0.0' && !!(await script()).update.autoCheckedAt, 75000);
  const automatic = await script();
  await clickCheck();
  await waitFor(async () => (await script()).update.state === 'current' && await idle());
  assert.equal((await script()).update.autoCheckedAt, automatic.update.autoCheckedAt);
  console.log('Userscripts: real automatic timer still ran after manual checks; successful automatic clock survived another manual check');

  managedVersion = '4.0.0'; managedApproval = true;
  await clickCheck();
  await waitFor(async () => (await script()).update.state === 'approval-required' && await idle());
  const pending = await script();
  assert.equal(pending.metadata.version, '3.0.0');
  await clickCheck();
  await waitFor(idle);
  assert.deepEqual((await script()).update, pending.update, 'Repeated manual check must not change a reviewed candidate');
  await request('approve', { id: managedId, revision: pending.revision, pending: true, candidateId: pending.update.candidateId });
  assert.equal((await script()).metadata.version, '4.0.0');
  assert.equal((await script()).update.autoCheckedAt, automatic.update.autoCheckedAt);

  managedFailure = true; managedVersion = '5.0.0';
  await clickCheck();
  await waitFor(async () => (await script()).update.state === 'error' && await idle());
  assert.equal((await script()).update.autoCheckedAt, automatic.update.autoCheckedAt);
  assert.equal((await script()).metadata.version, '4.0.0');
  managedFailure = false;
  await clickCheck(true);
  await waitFor(async () => (await script()).metadata.version === '5.0.0' && await idle());
  console.log('Userscripts: real permission approval, stable candidate, HTTP failure preservation and manual retry passed');

  const persisted = await request<{ store: string }>('paths');
  const beforeCancel = JSON.parse(await fs.readFile(persisted.store, 'utf8'));
  managedHold = true;
  const cancelled = request('check', { id: managedId });
  await waitFor(() => heldRequests > 0);
  await service.stop(); service = undefined;
  await cancelled;
  assert.deepEqual(JSON.parse(await fs.readFile(persisted.store, 'utf8')), beforeCancel);
  assert.equal(window.isVisible(), false); assert.equal(window.isFocused(), false);
  console.log('Userscripts: service stop aborted active Electron request and drained disk writes without changing the installation; hidden window remained unfocused');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await service?.stop();
  window?.destroy();
  for (const instance of [server, target]) {
    instance.closeAllConnections();
    await new Promise<void>(resolve => instance.close(() => resolve()));
  }
  app.exit(process.exitCode || 0);
}
}
void main().catch(error => { console.error(error); app.exit(1); });
