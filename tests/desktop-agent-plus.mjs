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
  await fs.mkdir(path.join(profile, 'server-data'));
  await fs.writeFile(path.join(profile, 'server-data', 'settings.json'), JSON.stringify({
    vault: { path: vault, attachmentLocation: 'folder', attachmentDir: '05 附件' },
  }));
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
  // Keep the Rust fixture's three calls focused on picture replay. A manual name suppresses title inference.
  await page.evaluate(async () => {
    const v = window.app.vault;
    await v.rename(v.getAbstractFileByPath('学习对话.md'), '我指定的标题.md');
  });
  await page.getByLabel('推理强度').selectOption('high');
  await expect(page.getByLabel('回答详略')).toHaveValue('high');
  await page.getByLabel('回答详略').selectOption('medium');
  const input = page.locator('.agent-box textarea');
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQUFoFAAEiAN3UvgCaAAAAAElFTkSuQmCC';
  const paste = () => input.evaluate((box, image) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([Uint8Array.from(atob(image), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, png);
  let attachment;
  for (const [i, question] of ['什么是整体相位？','再解释一次'].entries()) {
    await input.fill(question + '替换');
    await input.evaluate(box => box.setSelectionRange(box.value.length - 2, box.value.length));
    await paste();
    await expect(input).toHaveValue(/!\[\[05 附件\/Pasted image .*\.png\]\]/);
    const value = await input.inputValue();
    assert.ok(value.startsWith(question + '\n![[') && !value.includes('替换'));
    if (!i) {
      attachment = value.split('![[')[1].split(']]')[0];
      assert.equal((await fs.readFile(path.join(vault, attachment))).toString('base64'), png);
    } else await input.fill(question + '\n`![[05 附件/不存在.png]]`');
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
  const doc = await fs.readFile(path.join(vault, '我指定的标题.md'), 'utf8');
  assert.ok(doc.includes('再解释一次') && !doc.includes('codex-plus') && !doc.includes('shale-endpoint'));
  assert.ok(doc.includes('![[' + attachment + ']]') && !doc.includes('base64') && !doc.includes(png));
  await expect.poll(() => page.locator('.agent-message.user .cm-image-wrap img[src]').first().evaluate(img => img.naturalWidth)).toBe(1);
  assert.deepEqual(errors, []);
  console.log('PASS Shale packaged app, clipboard image, replay, deletion, automatic pool, effort, verbosity, second turn, external switch and Markdown');
} finally {
  await app?.close().catch(() => {});
  await fs.rm(root, {recursive:true,force:true});
}
