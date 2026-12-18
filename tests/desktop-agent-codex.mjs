// Opt-in contract check against the installed Codex CLI with a disposable profile and loopback backend.
// Use a Node version with zstd support when the CLI compresses the request.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import { build } from 'esbuild';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-codex-test-'));
let request;
const server = createServer(async (req, res) => {
  const chunks = [];
  for await (const part of req) chunks.push(part);
  if (!req.url.endsWith('/responses')) {
    res.setHeader('Content-Type', 'application/json');
    const routing = { workspace_backend_origin: 'https://127.0.0.1', account_routing_override: 'NO_CONSTRAINT' };
    const account = { ...routing, account_id: 'test', plan_type: 'plus', name: 'test', structure: 'personal' };
    res.end(JSON.stringify(req.url.includes('/accounts/check')
      ? { accounts: { test: { ...routing, account } }, account_ordering: ['test'] } : { models: [] }));
    return;
  }
  const raw = Buffer.concat(chunks);
  request = JSON.parse(req.headers['content-encoding'] === 'zstd' ? zlib.zstdDecompressSync(raw) : raw);
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const item = { type: 'message', role: 'assistant', id: 'msg_mock', content: [], status: 'in_progress' };
  const text = '测试成功';
  for (const event of [
    { type: 'response.created', response: { id: 'resp_test' } },
    { type: 'response.output_item.added', output_index: 0, item },
    { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: text },
    { type: 'response.output_item.done', output_index: 0,
      item: { ...item, status: 'completed', content: [{ type: 'output_text', text }] } },
    { type: 'response.completed', response: { id: 'resp_test', status: 'completed' } },
  ]) res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n');
  res.end();
});
try {
  const module = path.join(root, 'runner.mjs');
  await build({ entryPoints: ['desktop/src/agentCodex.ts'], bundle: true, platform: 'node', format: 'esm', outfile: module });
  const { runCodex } = await import(pathToFileURL(module).href);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  const payload = { sub: 'fake', email: 'test@example.invalid', exp: Math.floor(Date.now() / 1000) + 3600,
    'https://api.openai.com/auth': { chatgpt_account_id: 'test', chatgpt_plan_type: 'plus', chatgpt_user_id: 'fake' } };
  const jwt = 'e30.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.dGVzdA';
  await fs.writeFile(path.join(root, 'auth.json'), JSON.stringify({ auth_mode: 'chatgpt',
    tokens: { id_token: jwt, access_token: jwt, refresh_token: 'mock', account_id: 'test' },
    last_refresh: new Date().toISOString() }));
  await fs.writeFile(path.join(root, 'config.toml'), [
    'chatgpt_base_url = "' + url + '/backend-api/"', 'openai_base_url = "' + url + '/v1"',
    'model_provider = "mock"', '[model_providers.mock]', 'name = "mock"', 'base_url = "' + url + '/v1"',
    'wire_api = "responses"', 'requires_openai_auth = true',
  ].join('\n'));
  await fs.mkdir(path.join(root, 'study'));
  await fs.writeFile(path.join(root, 'study', 'AGENTS.md'), 'do-not-load-this-test-rule');
  const models = await runCodex(root, AbortSignal.timeout(15000));
  assert.ok(models.length);
  const messages = [{ role: 'user', text: '前一问' }, { role: 'assistant', text: '前一答' }, { role: 'user', text: '继续' }];
  let output = '';
  await runCodex(root, AbortSignal.timeout(15000), { id: crypto.randomUUID(), account: 'fake',
    model: models[0].id, effort: '', messages }, s => { output += s; });
  assert.equal(output, '测试成功');
  assert.deepEqual(request.input.slice(-3).map(x => ({ role: x.role, text: x.content[0].text })), messages);
  // The CLI advertises namespaces under input[type=additional_tools].tools.
  // Inspect their children too, independently of Shale's own tool catalog.
  const tools = [...(request.tools ?? []), ...request.input.flatMap(item => item.tools ?? [])];
  const names = entries => entries.flatMap(tool => [tool.name ?? tool.type, ...names(tool.tools ?? [])]);
  const advertised = names(tools);
  console.log('Optional Codex runtime advertised tools:', advertised);
  for (const name of ['shell', 'shell_command', 'exec_command', 'write_stdin', 'apply_patch', 'view_image', 'web_search'])
    assert.ok(!advertised.includes(name), 'Unexpected built-in Codex tool: ' + name);
  assert.ok(JSON.stringify(request).includes('Shale 中的学习助手'));
  assert.ok(!JSON.stringify(request).includes('do-not-load-this-test-rule'));
  console.log('PASS Codex app-server, synthetic auth, models, no project instructions, history and stream');
} finally {
  server.closeAllConnections(); server.close();
  await fs.rm(root, { recursive: true, force: true });
}
