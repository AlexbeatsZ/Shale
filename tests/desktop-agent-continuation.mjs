// Synthetic local broker. No real subscription, profile, or notes.
import { makePdfFixture } from './browser/fixtures/pdf.ts';
import { draftEditor } from './agent-draft.mjs';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-continuation-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const folder = process.platform === 'darwin' ? 'Developer' : process.platform === 'win32' ? 'source/repos' : 'Projects';
const state = path.join(root, folder, 'codex-plus', '.codex-plus');
const file = '课程.md', secret = randomBytes(32).toString('hex');
const read = () => fs.readFile(path.join(vault, file), 'utf8');

const requests = [];
let app;
const start = async () => {
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), cwd: root,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'],
    env: { ...process.env, HOME: root, USERPROFILE: root } });
  const page = await app.firstWindow();
  await expect(page.locator('.agent-model')).toBeEnabled({ timeout: 60000 });
  return page;
};
const server = createServer(async (req, res) => {
  if (req.url === '/shale/v1/models') {
    const proof = createHmac('sha256', secret).update('server:' + req.headers['x-shale-nonce']).digest('hex');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ proof, functionTools: true, imageInput: true, developerInput: true, orderedInput: true, turnState: true, assistantCommentary: true, models: [
      { id: 'lesson', label: 'lesson', contextWindow: 258400, efforts: ['high', 'low'], verbosity: true, subscription: true },
    ] }));
  }
  if (req.url !== '/shale/v1/responses') return res.writeHead(404).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = JSON.parse(Buffer.concat(chunks));
  const step = requests.push(request);
  // The second lookup finishes, then inference fails before the first new character.
  if (step === 4) return res.writeHead(400, { 'Content-Type': 'application/json' })
    .end(JSON.stringify({ error: { message: 'synthetic failure' } }));
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'x-shale-route': step.toString().padStart(32, '0') + '.same.0' });
  const usage = { input_tokens: 100 * step, output_tokens: 10, input_tokens_details: { cached_tokens: step === 5 ? 0 : 50 } };
  const frame = data => res.write('data: ' + JSON.stringify(data) + '\n\n');
  if (step === 1 || step === 3) {
    const item = { type: 'function_call', name: 'view_document', call_id: 'call-' + step,
      arguments: JSON.stringify({ path: '课程.pdf', action: 'read', pages: [step === 1 ? 1 : 2] }) };
    frame({ type: 'response.output_item.done', item });
    frame({ type: 'response.completed', response: { status: 'completed', usage, output: [item] } });
  } else {
    frame({ type: 'response.output_text.delta', delta: step === 2 ? '已完成第九题。' : '已核对第十题。' });
    if (step === 2) return res.end('data: {');
    frame({ type: 'response.completed', response: { status: 'completed', usage, output: [] } });
  }
  res.end();
});
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const data = path.join(profile, 'server-data');
  for (const dir of [state, vault, data]) await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(state, 'shale-endpoint.json'), JSON.stringify({
    version: 1, port: server.address().port, secret,
  }), { mode: 0o600 });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  await fs.writeFile(path.join(data, 'settings.json'), JSON.stringify({ vault: { path: vault }, ui: { vimEnabled: true, vimInputMethod: false } }));
  await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({
    tabs: [{ path: file }], activePath: file, leftOpen: false, rightOpen: false,
  }));
  await fs.writeFile(path.join(vault, file), '---\nshale-page: agent\nagent-format: 3\nagent-id: ' + randomUUID() + '\n---\n');
  await fs.writeFile(path.join(vault, '课程.pdf'), makePdfFixture({ pages: ['Ehrenfest A123', 'Question 10 B456'] }));
  let page = await start();
  const draft = draftEditor(page);
  await app.evaluate(({ Menu }) => {
    const popup = Menu.prototype.popup;
    Menu.prototype.popup = function (options) {
      Menu.prototype.popup = popup;
      this.items.find(item => item.label === '完全访问').click();
      options.callback();
    };
  });
  await page.evaluate(async () => {
    const { vault } = await (await fetch('/api/vault-identity')).json();
    await window.shaleDesktop.agent.access(vault, { memory: 'off' });
    await window.shaleDesktop.agent.access(vault, 'choose');
  });
  await draft.fill('核对第九题和第十题'); await draft.press('Enter');
  await expect(page.getByText(/未自动重发/)).toBeVisible({ timeout: 15000 });
  await expect.poll(read).toContain('state=streaming');
  assert.match(JSON.stringify(requests[1].items), /A123/);
  assert.ok(requests[0].tools.some(t => t.name === 'exec_command'));
  const before = await read();
  const answerId = before.match(/\^msg-a-[\w-]+/)[0];
  const dir = path.join(profile, 'agent', 'continuations');
  const files = await fs.readdir(dir);
  assert.equal(files.length, 1);
  assert.doesNotMatch(await fs.readFile(path.join(dir, files[0]), 'utf8'), /A123|课程\.pdf/);
  await app.close();
  page = await start();
  await expect(page.getByText(/已找回未完成的回答/)).toBeVisible({ timeout: 15000 });
  assert.equal(requests.length, 2);
  await page.getByTitle('从中断处继续写').click();
  await expect.poll(() => requests.length, { timeout: 15000 }).toBe(4);
  await expect(page.getByTitle('从中断处继续写')).toBeVisible({ timeout: 15000 });
  const afterLookup = await read();
  assert.equal(afterLookup.split(answerId)[1], before.split(answerId)[1]);
  assert.match(afterLookup, /inputTokens=400;cachedTokens=100/);
  assert.match(afterLookup, /toolCalls=2;continuations=1;usageIncomplete=true;usageReports=2/);
  assert.equal(requests.length, 4);
  const resume = requests[2];
  assert.equal(resume.items.at(-3).content, '核对第九题和第十题');
  assert.equal(resume.items.at(-2).role, 'developer');
  assert.match(resume.items.at(-1).content, /A123[\s\S]*已完成第九题。/);
  assert.ok(resume.items.every(i => i.type === 'message'));
  assert.ok(resume.tools.some(t => t.name === 'view_document'));
  assert.ok(resume.tools.some(t => t.name === 'read_history'));
  assert.ok(resume.tools.every(t => ['read_history', 'view_document', 'view_image', 'list_dir', 'read_file', 'search_files',
    'request_user_input', 'update_plan'].includes(t.name)));
  assert.match(JSON.stringify(requests[3].items), /B456/);
  await page.getByTitle('从中断处继续写').click();
  await expect.poll(read, { timeout: 15000 }).toContain('已完成第九题。已核对第十题。');
  assert.equal(requests.length, 5);
  assert.match(requests[4].items.at(-1).content, /A123[\s\S]*B456[\s\S]*已完成第九题。/);
  const result = await read();
  assert.doesNotMatch(result, /state=streaming|A123|B456/);
  assert.deepEqual(requests[4].items.slice(0, -1), resume.items.slice(0, -1));
  assert.match(result, /inputTokens=900;cachedTokens=100;outputTokens=30;usedTokens=510/);
  assert.match(result, /toolCalls=2;continuations=2;usageIncomplete=true;usageReports=3/);
  const logs = (await fs.readFile(path.join(profile, 'agent/logs/agent.log'), 'utf8')).trim().split('\n').map(JSON.parse);
  const cache = logs.filter(row => row.event === 'cache');
  assert.deepEqual(cache.map(r => r.route.sample), [1, 3, 5].map(x => String(x).padStart(32, '0')));
  assert.equal(new Set(cache.map(r => r.answerTag)).size, 1);
  assert.equal(new Set(cache.map(r => r.turnTag)).size, 3);
  assert.doesNotMatch(JSON.stringify(logs), /A123|B456|课程\.pdf|核对第九题|msg-a-/);
  await expect(page.locator('.agent-answer-details').last()).toHaveAttribute('aria-label', /缓存命中 100 （11%）.*部分用量未报告|部分用量未报告.*缓存命中 100 （11%）/);
  assert.equal(result.split(answerId).length, 2);
  assert.equal(result.split('已完成第九题。').length, 2);
  assert.deepEqual(await fs.readdir(dir), []);
  console.log('PASS interrupted PDF lookup across restart, scoped read-only continuation and original answer ID');
} finally {
  await app?.close().catch(() => {});
  server.close();
  await fs.rm(root, { recursive: true, force: true });
}
