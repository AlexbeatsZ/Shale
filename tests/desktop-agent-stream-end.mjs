// Synthetic local broker. No real subscription, profile, or notes.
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
const root = await fs.mkdtemp(path.join(base, 'shale-stream-end-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const folder = process.platform === 'darwin' ? 'Developer' : process.platform === 'win32' ? 'source/repos' : 'Projects';
const state = path.join(root, folder, 'codex-plus', '.codex-plus');
const file = '课程.md', secret = randomBytes(32).toString('hex');
const read = () => fs.readFile(path.join(vault, file), 'utf8');
const lesson = '光穿过溶液。'.repeat(6000) + '第一讲结束。';
const partial = '第二讲未完。'.repeat(2500);
let app, requests = 0;
const progress = '找到了六张图。';
const update = '正在检查标签。';
const commands = ["echo '<svg>sample</svg>'\necho second", 'echo check', 'exit 7'];
const turns = [];
let finishTools;
const server = createServer(async (req, res) => {
  if (req.url === '/shale/v1/models') {
    const proof = createHmac('sha256', secret).update('server:' + req.headers['x-shale-nonce']).digest('hex');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ proof, functionTools: true, models: [
      { id: 'lesson', label: 'lesson', contextWindow: 258400, efforts: ['high'], subscription: true },
    ] }));
  }
  if (req.url !== '/shale/v1/responses') return res.writeHead(404).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = JSON.parse(Buffer.concat(chunks));
  turns.push(request);
  ++requests;
  if (requests === commands.length + 1) {
    res.writeHead(502, { 'Retry-After': '1' });
    return res.end('gateway error');
  }
  if (requests === commands.length + 2) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"type":"response.output_text.delta","delta":"暂存旧片段"}\n\n');
    return res.end('data: {"type":"response.failed","response":{"error":{"code":"upstream_stream_error"}}}\n\n');
  }
  const next = requests > commands.length ? requests - 2 : requests;
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const delta = text => res.write('data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: text }) + '\n\n');
  if (next <= commands.length) {
    if (next === 1) delta(progress);
    if (next === 3) delta(update);
    const item = { type: 'function_call', call_id: 'step-' + next, name: 'exec_command',
      arguments: JSON.stringify({ cmd: commands[next - 1], ...(next === 2 && { workdir: '.' }), yield_time_ms: 5000 }) };
    res.write('data: ' + JSON.stringify({ type: 'response.output_item.done', item }) + '\n\n');
    res.end('data: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed', output: [item] } }));
  } else if (next === commands.length + 1) {
    await new Promise(resolve => { finishTools = resolve; });
    res.write('data: {"type":"response.output_item.added","item":{"type":"message","phase":"final_answer"}}\n\n');
    for (let i = 0; i < lesson.length; i += 900) delta(lesson.slice(i, i + 900));
    // The old relay stopped after one LF. The large final record also crosses HTTP chunks.
    res.end('event: response.completed\ndata: ' + JSON.stringify({ type: 'response.completed',
      response: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: lesson }] }] },
    }) + '\n');
  } else {
    delta(partial);
    res.end('event: response.completed\ndata: {"type":"response.completed","response":{');
  }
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
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), cwd: root,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'],
    env: { ...process.env, HOME: root, USERPROFILE: root } });
  const page = await app.firstWindow();
  const draft = draftEditor(page);
  await expect(page.locator('.agent-model')).toBeEnabled({ timeout: 60000 });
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
  await draft.fill('第一讲'); await draft.press('Enter');
  await expect(page.getByText(/HTTP 502，自动重连/)).toBeVisible({ timeout: 15000 });
  await expect.poll(() => typeof finishTools, { timeout: 15000 }).toBe('function');
  for (const [index, turn] of turns.entries()) {
    assert.equal(turn.toolItems.length, 2 * Math.min(index, commands.length));
    if (index > commands.length) assert.deepEqual(turn, turns[commands.length]);
    assert.equal(JSON.stringify(turn.toolItems).split(progress).length, index ? 2 : 1);
    assert.equal(JSON.stringify(turn.toolItems).split(update).length, index >= 3 ? 2 : 1);
    if (index >= 3) assert.ok(turn.toolItems[5].output.includes(update));
    assert.ok(!JSON.stringify(turn.input).includes(progress));
    if (index) assert.match(turn.toolItems[1].output, /second/);
  }
  const live = page.locator('.agent-turn-live .agent-activity');
  await expect(live.locator('.is-comment')).toHaveText([progress, update]);
  await expect(live.locator('.agent-command')).toHaveCount(3);
  await expect(live.locator('.is-failed')).toContainText('exit 7');
  const first = live.locator('.agent-command').first();
  await expect(first.locator('summary')).toContainText('<svg>sample</svg>');
  await first.locator('summary').click();
  assert.equal(await first.locator('pre').textContent(), commands[0]);
  await expect(first.locator('pre svg')).toHaveCount(0);
  await expect(first).toContainText('对话工作目录');
  if (process.env.SHALE_ACTIVITY_IMAGE) await live.screenshot({ path: process.env.SHALE_ACTIVITY_IMAGE, scale: 'css' });
  finishTools();
  await expect.poll(async () => (await read()).split(lesson).length, { timeout: 20000 }).toBe(2);
  await expect(page.locator('.agent-message.assistant')).toHaveCount(1);
  await expect(page.locator('.agent-log')).toBeFocused();
  const saved = page.locator('.agent-message.assistant .agent-activity');
  await expect(saved.locator('button')).toHaveAttribute('aria-expanded', 'false');
  await saved.locator('button').click();
  await saved.locator('summary').nth(1).click();
  await expect(saved.locator('.agent-command[open]')).toContainText('仓库根目录');
  await expect(saved.locator('.agent-command[open] pre')).toHaveText(commands[1]);
  await expect(page.getByText(/自动重连/)).toHaveCount(0);
  assert.doesNotMatch(await read(), /暂存旧片段|找到了六张图|echo check|step-1/);
  console.log('PASS three commands, public progress once per follow-up, live and folded details, clean Markdown');
  await draft.fill('第二讲'); await draft.press('Enter');
  await expect(page.getByText(/未收到完整结束事件/)).toBeVisible({ timeout: 15000 });
  await expect.poll(read).toContain('state=streaming');
  await assert.rejects(fs.stat(path.join(profile, 'agent', 'recovery')), {code:'ENOENT'});
  await page.reload();
  await expect(page.getByText(/已找回未完成的回答/)).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.agent-turn-live')).toContainText(partial);
  await expect(page.locator('.agent-log')).toBeFocused();
  const doc = await read();
  assert.equal(doc.split(lesson).length, 2);
  assert.equal(doc.split(partial).length, 2);
  assert.equal(requests, commands.length + 3 + 6);
  assert.doesNotMatch(JSON.stringify(turns.at(-1)), /找到了六张图|echo check|step-1/);
  console.log('PASS complete long lesson saved once, truncated response recovered after reload, no replay');
} finally {
  finishTools?.();
  await app?.close().catch(() => {});
  server.close();
  await fs.rm(root, { recursive: true, force: true });
}
