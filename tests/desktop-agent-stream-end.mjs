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
const partial = '第二讲未完。';
let app, requests = 0;
const server = createServer(async (req, res) => {
  if (req.url === '/shale/v1/models') {
    const proof = createHmac('sha256', secret).update('server:' + req.headers['x-shale-nonce']).digest('hex');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ proof, functionTools: true, models: [
      { id: 'lesson', label: 'lesson', contextWindow: 258400, efforts: ['high'], subscription: true },
    ] }));
  }
  if (req.url !== '/shale/v1/responses') return res.writeHead(404).end();
  for await (const chunk of req) void chunk;
  const next = ++requests;
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const delta = text => res.write('data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: text }) + '\n\n');
  if (next === 1) {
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
  await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({ tabs: [{ path: file }], activePath: file }));
  await fs.writeFile(path.join(vault, file), '---\nshale-page: agent\nagent-format: 2\nagent-id: ' + randomUUID() + '\n---\n');
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), cwd: root,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'],
    env: { ...process.env, HOME: root, USERPROFILE: root } });
  const page = await app.firstWindow();
  const draft = draftEditor(page);
  await expect(page.locator('.agent-model')).toBeEnabled({ timeout: 60000 });
  await draft.fill('第一讲'); await draft.press('Enter');
  await expect.poll(async () => (await read()).split(lesson).length, { timeout: 20000 }).toBe(2);
  await expect(page.locator('.agent-message.assistant')).toHaveCount(1);
  await expect(page.locator('.agent-log')).toBeFocused();
  await draft.fill('第二讲'); await draft.press('Enter');
  await expect(page.getByText(/未收到完整结束事件/)).toBeVisible({ timeout: 15000 });
  await expect.poll(async () => (await fs.readdir(path.join(profile, 'agent', 'recovery'))).length).toBe(1);
  await page.reload();
  await expect(page.getByText(/已找回未完成的回答/)).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.agent-turn-live')).toContainText(partial);
  await expect(page.locator('.agent-log')).toBeFocused();
  const doc = await read();
  assert.equal(doc.split(lesson).length, 2);
  assert.equal(doc.includes(partial), false);
  assert.equal(requests, 2);
  console.log('PASS complete long lesson saved once, truncated response recovered after reload, no replay');
} finally {
  await app?.close().catch(() => {});
  server.close();
  await fs.rm(root, { recursive: true, force: true });
}
