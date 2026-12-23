// Pass a packaged Shale executable and a debug codex-plus with --broker-only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-fingerprint-'));
const profile = path.join(root, 'profile'), vault = path.join(root, 'vault');
const state = path.join(root, process.platform === 'darwin' ? 'Developer' :
  process.platform === 'win32' ? 'source/repos' : 'Projects', 'codex-plus', '.codex-plus');
const env = { ...process.env, HOME: root, USERPROFILE: root, CODEX_PLUS_STATE_DIR: state, CODEX_HOME: path.join(root, 'codex') };
delete env.ELECTRON_RUN_AS_NODE;
let app, broker, calls = 0;
const server = createServer(async (req, res) => {
  for await (const _ of req) { /* consume */ }
  calls++;
  await new Promise(r => setTimeout(r, 600));
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ status: 'completed', model: 'reported-fixture',
    output_text: Array.from({ length: 500 }, (_, i) => (i * 37 + calls * 29) % 1000).join(' ') }));
});
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await fs.mkdir(path.join(state, 'accounts'), { recursive: true });
  const ids = ['a'.repeat(64), 'b'.repeat(64)];
  for (const id of ids) await fs.writeFile(path.join(state, 'accounts', id + '.json'), '{}');
  await fs.writeFile(path.join(state, 'account-aliases.json'), JSON.stringify({ [ids[0]]: '学习主号' }));
  const model = { modelId: 'gpt-6.3-astra', displayName: 'Astra', visible: true };
  await fs.writeFile(path.join(state, 'subscription.json'), JSON.stringify({ enabled: true, accountOrder: ids, models: [model] }));
  await fs.writeFile(path.join(state, 'providers.json'), JSON.stringify({ providers: [{
    id: 'local-fixture', name: '本机模拟', baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1', enabled: true,
    protocol: 'responses', apiKey: 'fixture', models: [{ ...model, routeId: 'cp-local-fixture', contextWindow: 8192, toolMode: 'direct' }],
  }] }));
  broker = spawn(process.argv[3], ['--broker-only'], { env, cwd: root, stdio: 'ignore' });
  await expect.poll(() => fs.access(path.join(state, 'shale-endpoint.json')).then(() => true, () => false)).toBe(true);
  await fs.mkdir(vault);
  await fs.mkdir(path.join(profile, 'server-data'), { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  await fs.writeFile(path.join(profile, 'server-data', 'settings.json'), JSON.stringify({ vault: { path: vault } }));
  app = await electron.launch({ executablePath: process.argv[2], env, cwd: root,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'] });
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  await page.getByText('新建 Agent Page', { exact: true }).first().click({ timeout: 60000 });
  const trigger = page.locator('.agent-foot button[aria-label="模型指纹测试"]').first();
  const panel = page.locator('.agent-model-test');
  const start = panel.getByText('开始测试', { exact: true });
  const shot = async name => {
    if (process.env.SHALE_TEST_SHOTS) await page.screenshot({ path: path.join(process.env.SHALE_TEST_SHOTS, name + '.png') });
  };
  const quota = page.locator('.agent-foot button[aria-label="账号剩余额度"]').first();
  await quota.click();
  await expect(page.locator('.agent-quotas')).toContainText('学习主号');
  await expect(page.locator('.agent-quotas')).toContainText('订阅账号 2');
  await trigger.click();
  await expect(start).toBeDisabled();
  await expect(panel).toContainText('学习主号');
  await expect(panel).toContainText('订阅账号 2');
  await panel.getByText('全选账号').click();
  await expect(panel.locator('input:checked')).toHaveCount(2);
  await expect(panel).toContainText('最多 6 条探针');
  await panel.getByText('清空').click();
  await expect(start).toBeDisabled();
  await expect(panel.locator('input:checked')).toHaveCount(0);
  await panel.getByText('本机模拟', { exact: false }).click();
  await expect(start).toBeEnabled();
  await shot('before');
  assert.equal(calls, 0);
  await start.click();
  await expect(panel).toContainText('后台测试中');
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await expect.poll(() => calls, { timeout: 15000 }).toBe(3);
  await trigger.click();
  await expect(panel.getByText('新测试')).toBeVisible();
  if (await panel.getByText('开始测试').count())
    await panel.getByText(/历史记录/).click();
  await expect(panel).toContainText('reported-fixture', { timeout: 15000 });
  await panel.getByText('离线重算').click();
  await expect(panel).toContainText('已重算', { timeout: 15000 });
  await panel.getByRole('button', { name: 'Astra 快测', exact: true }).click();
  await expect(panel).toContainText('全部已保存账户 · 2');
  await expect(panel).toContainText('学习主号');
  await expect(panel).toContainText('订阅账号 2');
  await panel.getByRole('button', { name: '快测 学习主号 的 GPT-6.3 Astra' }).click();
  await expect(panel.locator('.fp-astra-result')).toContainText('Astra 快测 ·', { timeout: 15000 });
  assert.equal((await panel.textContent())?.includes(ids[0]), false);
  await trigger.click();
  await expect(panel).toHaveCount(0);
  await trigger.click();
  await panel.getByRole('button', { name: 'Astra 快测', exact: true }).click();
  await expect(panel.locator('.fp-astra-result')).toContainText('Astra 快测 ·');
  await shot('after');
  assert.equal(calls, 3);
  console.log('PASS model test selection, background processing, history, offline rescoring, Astra quick check and three loopback probes');
} finally {
  await app?.close().catch(() => {});
  broker?.kill();
  server.close();
  await fs.rm(root, { recursive: true, force: true });
}
