import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { createServer, request } from 'node:http';
import { _electron as electron, expect } from '@playwright/test';
import { makePdfFixture } from './browser/fixtures/pdf.ts';
import { setupRemote } from '../desktop/scripts/setup-agent-remote.mjs';

const executablePath = path.resolve(process.argv[2]);
const origin = process.env.SHALE_TEST_ORIGIN || 'https://test.invalid';
const resource = origin + '/mcp';
const tmp = await fs.realpath(await fs.mkdtemp('/tmp/.agents/shale-web-test-'));
const profile = path.join(tmp, 'profile'), vault = path.join(tmp, 'vault');
let app;
const sock = createServer();
await new Promise(resolve => sock.listen(0, '127.0.0.1', resolve));
const port = Number(process.env.SHALE_TEST_PORT || sock.address().port);
await new Promise(resolve => sock.close(resolve));
const send = async (route, data, token, form = false, host = new URL(origin).host) => {
  if (process.env.SHALE_TEST_PUBLIC) {
    const res = await fetch(origin + route, { redirect: 'manual', method: data ? 'POST' : 'GET',
      headers: { ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origin } : { 'Content-Type': 'application/json' }),
        Accept: 'application/json, text/event-stream', ...(token && { Authorization: 'Bearer ' + token }) },
      body: data ? form ? new URLSearchParams(data) : JSON.stringify(data) : undefined });
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  }
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port, path: route, method: data ? 'POST' : 'GET',
      headers: { Host: host, Accept: 'application/json, text/event-stream',
        ...(token && { Authorization: 'Bearer ' + token }), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origin } :
          { 'Content-Type': 'application/json' }) } }, res => {
      let text = '';
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, text }));
    });
    req.setTimeout(30000, () => req.destroy(Error('timeout')));
    req.on('error', reject);
    req.end(data ? form ? new URLSearchParams(data).toString() : JSON.stringify(data) : undefined);
  });
};
const parse = ({ text, status }, expected = 200) => {
  if (status !== expected) throw Error('HTTP ' + status + ', expected ' + expected + ': ' + text.slice(0, 130));
  return JSON.parse(text);
};
const menu = async prefix => app.evaluate(async ({ Menu, clipboard }, label) => {
  let value, submenu;
  const popup = Menu.prototype.popup, write = clipboard.writeText;
  try {
    Menu.prototype.popup = function () { submenu = this; };
    clipboard.writeText = async s => { value = s; };
    const action = Menu.getApplicationMenu().items.flatMap(i => i.submenu?.items || []).find(i => i.label === '远程学习助手');
    if (!action) throw Error('No remote menu');
    action.click();
    const item = submenu.items.find(i => i.label.startsWith(label));
    if (!item) throw Error('No menu action ' + label);
    await item.click();
    return value;
  } finally { Menu.prototype.popup = popup; clipboard.writeText = write; }
}, prefix);
async function pair(label, method) {
  const redirect_uri = 'https://chatgpt.com/connector/oauth/test_shale';
  const client = parse(await send('/register', { redirect_uris: [redirect_uri], client_name: 'Test',
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: method }), 201);
  const auth = { client_id: client.client_id, ...(client.client_secret && { client_secret: client.client_secret }) };
  const code_verifier = randomBytes(32).toString('base64url');
  const code_challenge = createHash('sha256').update(code_verifier).digest('base64url');
  const query = new URLSearchParams({ client_id: client.client_id, response_type: 'code', redirect_uri, code_challenge, code_challenge_method: 'S256', state: label, scope: 'shale', resource });
  const form = await send('/authorize?' + query);
  assert.equal(form.status, 200);
  const flow = /name="flow" value="([^"]+)"/.exec(form.text)?.[1];
  assert(flow);
  const invite = await menu('复制一次性配对码');
  assert(invite);
  assert.equal((await send('/pair', { label, flow, invite: 'x' }, null, true)).status, 400);
  const login = await send('/pair', { label, flow, invite }, null, true);
  assert.equal(login.status, 303);
  assert.equal((await send('/pair', { label, flow, invite }, null, true)).status, 400);
  const result = new URL(login.location).searchParams;
  assert.equal(result.get('iss'), origin + '/');
  assert.equal(result.get('state'), label);
  const request = { ...auth, grant_type: 'authorization_code', code: result.get('code'), code_verifier, redirect_uri, resource };
  assert.equal((await send('/token', { ...request, code_verifier: randomBytes(32).toString('base64url') }, null, true)).status, 400);
  const tokens = parse(await send('/token', request, null, true));
  assert.equal((await send('/token', request, null, true)).status, 400);
  return { ...tokens, auth };
}
let n = 0;
const rpc = async (token, method, params = {}) => {
  const data = parse(await send('/mcp', { jsonrpc: '2.0', id: ++n, method, params }, token));
  if (data.error) throw Error(data.error.message);
  return data.result;
};
const call = (token, name, args) => rpc(token, 'tools/call', { name, arguments: args });
const value = async (...args) => {
  const out = await call(...args);
  if (out.isError) throw Error(args[1] + ': ' + out.content[0]?.text?.slice(0, 170));
  return JSON.parse(out.content[0].text);
};
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.join(profile, 'agent/permissions'), { recursive: true });
  await fs.writeFile(path.join(vault, 'Sample.md'), 'Temporary fixture');
  await fs.writeFile(path.join(vault, 'Board.board'), '---\nshale-board: 1\n---\n\n');
  // 1,400 real delta-coded strokes, 150 pressure samples each. Keep the large
  // board open so this also exercises the live editor state check.
  const samples = Buffer.from(Array.from({length:150}, () => [2, 0, 8, 180]).flat()).toString('base64');
  const large = '---\nshale-board: 1\n---\n\n' + Array.from({length:1400},
    (_, i) => '<!-- ink ' + i.toString(16) + ' 0 ' + samples + ' -->\n').join('');
  assert(large.length > 1024 * 1024);
  await fs.writeFile(path.join(vault, 'Large.md'), large);
  await fs.writeFile(path.join(vault, 'test.pdf'), makePdfFixture());
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
  const settings = await setupRemote({ profile, vault, origin, port, plus: process.env.SHALE_TEST_PLUS, root: vault });
  const change = mode => fs.writeFile(path.join(profile, 'agent/permissions', settings.vault + '.json'), JSON.stringify({ mode, approved: {} }));
  await change('full');
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'], cwd: tmp, env });
  const page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 60000 });
  await expect.poll(async () => (await send('/.well-known/oauth-authorization-server').catch(() => ({}))).status, { timeout: 20000 }).toBe(200);
  assert.equal(await menu('复制公网 MCP 地址'), resource);
  assert.equal((await send('/mcp', {})).status, 401);
  assert.equal((await send('/api/operations/call', {})).status, 404);
  if (!process.env.SHALE_TEST_PUBLIC) {
    assert.equal((await send('/mcp', {}, null, false, 'other.invalid')).status, 403);
    // Verify loopback direct entry with local-token works without OAuth.
    const localCfg = JSON.parse(await menu('复制本机直连配置'));
    const localToken = localCfg.mcpServers.shale.headers.Authorization.replace(/^Bearer /, '');
    const loopbackHost = `127.0.0.1:${port}`;
    assert.equal((await send('/mcp', { jsonrpc: '2.0', id: ++n, method: 'tools/list', params: {} }, 'bad-token', false, loopbackHost)).status, 401);
    const localList = parse(await send('/mcp', { jsonrpc: '2.0', id: ++n, method: 'tools/list', params: {} }, localToken, false, loopbackHost));
    assert(localList.result.tools.some(tool => tool.name === 'get_context'));
    assert(localList.result.tools.some(tool => tool.name === 'propose_changes'));
    assert(!localList.result.tools.some(tool => ['update_plan', 'request_user_input', 'web_search'].includes(tool.name)));
  }
  assert.equal(parse(await send('/.well-known/oauth-protected-resource/mcp')).resource, resource);
  assert.equal((await send('/register', { redirect_uris: ['https://example.org/callback'] })).status, 400);
  const one = await pair('First', 'none'), two = await pair('Second', 'client_secret_post');
  const t = one.access_token, u = two.access_token;
  const init = await rpc(t, 'initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1' }, capabilities: {} });
  assert.equal(init.serverInfo.name, 'shale-agent');
  const names = async token => (await rpc(token, 'tools/list')).tools.map(t => t.name);
  const tools = await names(t);
  console.log('Discovered', tools.length, 'tools:', tools.filter(x => !x.startsWith('mcp__')).join(', '));
  assert(!tools.some(name => name.startsWith('shale_')));
  for (const removed of ['update_plan', 'request_user_input', 'web_search']) assert(!tools.includes(removed));
  for (const added of ['get_context', 'search_notes', 'read_note', 'find_targets', 'propose_changes', 'get_change_status']) assert(tools.includes(added));
  assert.equal((await value(t, 'read_file', { path: 'Sample.md' })).content, 'Temporary fixture');
  const noteRead = await value(t, 'read_note', { path: 'Sample.md' });
  assert.equal(noteRead.content, 'Temporary fixture');
  assert(noteRead.revision);
  const proposed = await value(t, 'propose_changes', {
    request_id: 'remote-review-1',
    title: '远程修改提案',
    operations: [{ kind: 'edit', path: 'Sample.md', base_revision: noteRead.revision, edits: [{ from: { line: 1, ch: 0 }, to: { line: 1, ch: 9 }, expected_text: 'Temporary', replacement: 'Updated' }] }],
  });
  assert.equal(proposed.status, 'awaiting_user_review');
  assert.equal((await value(t, 'get_change_status', { proposal_id: proposed.proposal_id })).status, 'awaiting_user_review');
  assert.equal((await value(t, 'view_document', { path: 'test.pdf', action: 'info' })).page_count, 6);
  assert.equal((await call(t, 'view_document', { path: 'test.pdf', action: 'render', pages: [1] })).content[1]?.type, 'image');
  const board = { path: 'Board.board' };
  await page.locator('.tree-row[data-path="Board.board"]').first().click({timeout:8000});
  const liveBoard = page.locator('.whiteboard:visible').first();
  await expect(liveBoard).toBeVisible();
  const edit = args => value(t, 'edit_board', { ...board, ...args });
  const state = await edit({ action: 'state' });
  assert.equal(state.total, 0);
  const note = await edit({ action: 'insert', base_revision: state.revision, x: 5.2, y: 3, markdown: '**复习**' });
  assert.equal(note.object.x, 5);
  await expect(liveBoard.locator('.board-block')).toContainText('复习');
  const mark = await edit({ action: 'draw', base_revision: note.revision, shape: 'arrow', color: 'red', points: [[3, 3], [5, 4]] });
  assert.equal(mark.object.color, 'red');
  const redInk = () => liveBoard.locator('canvas').first().evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 190 && data[i + 1] < 100 && data[i + 3] > 160) return true;
    }
    return false;
  });
  await expect.poll(redInk).toBe(true);
  const read = await value(t, 'view_document', { ...board, action: 'read', pages: [1] });
  assert.equal(read.pages[0].text, '**复习**');
  assert.equal(read.strokes, 1);
  const image = await call(t, 'view_document', { ...board, action: 'render', pages: [1] });
  assert.equal(image.content[1]?.type, 'image', image.content[0]?.text);
  const erase = { ...board, action: 'erase', ids: [mark.object.id] };
  assert((await call(t, 'edit_board', { ...erase, base_revision: note.revision })).isError);
  await edit({ ...erase, base_revision: mark.revision });
  assert.equal((await edit({ action: 'state' })).total, 1);
  await expect.poll(redInk).toBe(false);
  await page.locator('.tree-row[data-path="Large.md"]').first().click({ timeout: 8000 });
  await expect(page.getByText('1400 笔', { exact: true }).first()).toBeVisible();
  const big = { path: 'Large.md' };
  const before = await edit({ ...big, action: 'state' });
  assert.equal(before.total, 1400);
  const after = await edit({ ...big, action: 'insert', x: 8, y: 5, base_revision: before.revision, markdown: '**大白板**' });
  await expect(liveBoard.locator('.board-block')).toContainText('大白板');
  assert.equal((await value(t, 'view_document', { ...big, action: 'info' })).strokes, 1400);
  await edit({ ...big, action: 'update', base_revision: after.revision, id: after.object.id, markdown: '继续书写' });
  await expect(liveBoard.locator('.board-block')).toContainText('继续书写');
  assert((await fs.readFile(path.join(vault, big.path), 'utf8')).startsWith(large));
  console.log('Large board live edits passed:', large.length, 'UTF-16 units');

  await value(t, 'apply_patch', { patch: '*** Begin Patch\n*** Add File: patch.md\n+ok\n*** End Patch' });
  assert.equal((await fs.readFile(path.join(vault, 'patch.md'), 'utf8')).trim(), 'ok');
  await value(t, 'save_artifact', { name: 'artifact.txt', content: 'data' });
  if (settings.plusFingerprint) {
    assert(tools.includes('mcp__codex_plus__workspace_info'));
    await value(t, 'mcp__codex_plus__workspace_info', {});
    const catalog = await value(t, 'codex_plus_models', {});
    console.log('Local model counts', catalog['codex-plus'].length, catalog['codex-plus-api'].length);
  }
  const term = await value(t, 'exec_command', { cmd: 'read word && echo "$word"', yield_time_ms: 30 });
  assert(term.session_id);
  assert((await call(u, 'write_stdin', { session_id: term.session_id, chars: 'wrong\n' })).isError);
  assert.match(JSON.stringify(await value(t, 'write_stdin', { session_id: term.session_id, chars: 'OK\n' })), /OK/);
  const refresh = { ...one.auth, grant_type: 'refresh_token', refresh_token: one.refresh_token, resource };
  const fresh = parse(await send('/token', refresh, null, true));
  assert.equal((await send('/token', refresh, null, true)).status, 400);
  assert.equal((await send('/mcp', {}, t)).status, 401);
  await change('vault');
  assert(!(await names(fresh.access_token)).includes('edit_board'));
  assert(!(await names(fresh.access_token)).includes('exec_command'));
  assert((await call(fresh.access_token, 'exec_command', { cmd: 'echo no' })).isError);
  await menu('撤销 First');
  assert.equal((await send('/mcp', {}, fresh.access_token)).status, 401);
  assert((await names(u)).includes('read_file'));
  const saved = await fs.readFile(path.join(profile, 'agent-remote/access.json'), 'utf8');
  for (const secret of [t, u, one.refresh_token, two.auth.client_secret]) assert(!saved.includes(secret));
  await menu('停用学习助手 MCP');
  assert.equal(JSON.parse(await fs.readFile(path.join(profile, 'agent-remote/config.json'))).enabled, false);
  console.log('PASS OAuth, tools, PDF, terminals, revocation, permissions and shutdown');
} finally {
  await app?.close();
  await fs.rm(tmp, { recursive: true, force: true });
}
