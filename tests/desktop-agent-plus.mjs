// Called only by codex-plus's synthetic Rust fixture. The test HOME never points to a live account.
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-plus-test-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const state = path.join(root, process.platform === 'darwin' ? 'Developer' :
  process.platform === 'win32' ? 'source/repos' : 'Projects', 'codex-plus', '.codex-plus');
let app;
try {
  await fs.mkdir(state, { recursive: true });
  await fs.copyFile(process.argv[2], path.join(state, 'shale-endpoint.json'));
  await fs.mkdir(vault); await fs.mkdir(profile);
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  const env = { ...process.env, HOME: root, USERPROFILE: root };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ executablePath: process.env.SHALE_TEST_APP, env, cwd: root,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'] });
  const page = await app.firstWindow();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.getByText('新建 Agent Page', { exact: true }).first().click({ timeout: 60000 });
  const account = page.getByLabel('账号', { exact: true });
  await expect(account).toHaveValue('codex-plus');
  await expect(page.getByLabel('模型', { exact: true })).toHaveValue(/^cp-pool-/);
  await page.getByLabel('推理强度').selectOption('high');
  await expect(page.getByLabel('回答详略')).toHaveValue('high');
  await page.getByLabel('回答详略').selectOption('medium');
  const input = page.locator('.agent-box textarea');
  for (const [i, question] of ['什么是整体相位？','再解释一次'].entries()) {
    await input.fill(question);
    await input.press('Enter');
    await expect(page.locator('.agent-message.assistant')).toHaveCount(i + 1, {timeout:12000});
    await expect(page.locator('.agent-message.assistant').last()).toContainText('OK');
  }
  await input.fill('第三问');
  await account.selectOption('codex-plus-api');
  await expect(page.getByLabel('模型', { exact: true })).toHaveValue(/^cp-/);
  await expect(page.getByLabel('回答详略')).toHaveCount(0);
  await expect(input).toHaveValue('第三问');
  await input.press('Enter');
  await expect(page.locator('.agent-message.assistant')).toHaveCount(3);
  const doc = await fs.readFile(path.join(vault,(await fs.readdir(vault)).find(n => n.endsWith('.md'))),'utf8');
  assert.ok(doc.includes('再解释一次') && !doc.includes('codex-plus') && !doc.includes('shale-endpoint'));
  assert.deepEqual(errors, []);
  console.log('PASS Shale packaged app, automatic pool, effort, verbosity, second turn, external switch and Markdown');
} finally {
  await app?.close().catch(() => {});
  await fs.rm(root, {recursive:true,force:true});
}
