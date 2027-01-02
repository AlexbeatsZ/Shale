import { draftEditor } from './agent-draft.mjs';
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
  page.on('pageerror', err => errors.push(err.stack ?? err.message));
  await page.getByText('新建对话', { exact: true }).first().click({ timeout: 60000 });
  const picker = page.locator('.agent-model');
  await expect(picker).toBeEnabled();
  await expect(page.getByLabel('账号', { exact: true })).toHaveCount(0);
  // Keep the Rust fixture's three calls focused on picture replay. A manual name suppresses title inference.
  await draftEditor(page).fill('/rename 我指定的标题');
  await draftEditor(page).press('Enter');
  await expect(page.locator('.agent-page')).toHaveAttribute('data-agent-path', '我指定的标题.md');
  for (const side of ['左', '右']) {
    const toggle = page.getByLabel('折叠/展开' + side + '侧边栏');
    if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
  }
  await page.getByRole('button', { name: '账号剩余额度' }).click();
  await expect(page.locator('.agent-quotas')).toContainText('学习一号');
  await page.keyboard.press('Escape');
  await picker.click();
  const effort = page.getByLabel('推理强度', { exact: true });
  await effort.press('Home');
  for (let i = 0; i < Number(await effort.getAttribute('max')) && await effort.getAttribute('aria-valuetext') !== '高'; i++)
    await effort.press('ArrowRight');
  await expect(effort).toHaveAttribute('aria-valuetext', '高');
  const detail = page.getByLabel('回答详略', { exact: true });
  await expect(detail).toHaveAttribute('aria-valuetext', '详细');
  await detail.press('ArrowLeft');
  await expect(detail).toHaveAttribute('aria-valuetext', '适中');
  const send = page.locator('.agent-send');
  await expect.poll(() => send.evaluate(el => {
    const a = el.getBoundingClientRect(), b = el.closest('.agent-page').getBoundingClientRect();
    const top = document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2);
    return a.right <= b.right && a.left >= b.left && el.contains(top);
  })).toBe(true);
  if (process.env.SHALE_AGENT_SCREENSHOT) await page.screenshot({path:process.env.SHALE_AGENT_SCREENSHOT});
  await page.keyboard.press('Escape');
  const input = draftEditor(page);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQUFoFAAEiAN3UvgCaAAAAAElFTkSuQmCC';
  const paste = () => input.input.evaluate((box, image) => {
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([Uint8Array.from(atob(image), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, png);
  let attachment;
  for (const [i, question] of ['什么是整体相位？','再解释一次'].entries()) {
    if (i === 1) {
      // A rendered reply can precede the document and workspace save. Respect the real unload guard.
      await expect.poll(async () => fs.readFile(path.join(vault, '我指定的标题.md'), 'utf8')).toContain('OK');
      await page.waitForFunction(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      await page.reload();
      await expect(picker.locator('.agent-model-badge')).toHaveText('高', { timeout: 15000 });
      await picker.click();
      await detail.press('ArrowLeft');
      await expect(detail).toHaveAttribute('aria-valuetext', '适中');
      await page.keyboard.press('Escape');
    }
    await input.fill(question + '替换');
    await input.select(question.length, question.length + 2);
    await paste();
    await expect.poll(input.value).toMatch(/!\[\[05 附件\/Pasted image .*\.png\]\]/);
    const value = await input.value();
    assert.ok(value.startsWith(question + '\n![[') && !value.includes('替换'));
    if (!i) {
      attachment = value.split('![[')[1].split(']]')[0];
      assert.equal((await fs.readFile(path.join(vault, attachment))).toString('base64'), png);
    } else await input.fill(question + '\n`![[05 附件/不存在.png]]`');
    await input.press('Enter');
    await expect(page.locator('.agent-message.assistant')).toHaveCount(i + 1, {timeout:12000});
    await expect(page.locator('.agent-message.assistant').last()).toContainText('OK');
    await page.locator('.agent-message.assistant .agent-answer-details').last().hover();
    const who = (await page.locator('.agent-message.assistant .agent-md').last().innerText()).includes('OK (B)') ? '学习二号' : '学习一号';
    await expect(page.getByRole('tooltip').filter({ hasText: who })).toBeInViewport({ ratio: 1 });
    await page.mouse.move(10, 10);
    await expect(page.locator('.agent-answer-details-tooltip')).toHaveCount(0);
  }
  await input.fill('第三问');
  await picker.click();
  await page.locator('.agent-show-models').click();
  await page.locator('[data-service="codex-plus-api"] button').first().click();
  await expect(page.getByLabel('回答详略')).toHaveCount(0);
  await expect.poll(input.value).toBe('第三问');
  await input.press('Enter');
  await expect(page.locator('.agent-message.assistant')).toHaveCount(3);
  const readDoc = () => fs.readFile(path.join(vault, '我指定的标题.md'), 'utf8');
  await expect.poll(async () => ((await readDoc()).match(/ \^msg-a-[a-f0-9]{32}$/gm) ?? []).length).toBe(3);
  const doc = await readDoc();
  assert.match(doc, /^agent-default-effort: "?high"?$/m);
  assert.equal((doc.match(/modelId=[^;]+;effort=high;verbosity=medium/g) || []).length, 2);
  assert.ok(doc.includes('再解释一次') && !doc.includes('codex-plus') && !doc.includes('shale-endpoint'));
  assert.ok(doc.includes('![[' + attachment + ']]') && !doc.includes('base64') && !doc.includes(png));
  await expect.poll(() => page.locator('.agent-message.user .cm-image-wrap img[src]').first().evaluate(img => img.naturalWidth)).toBe(1);
  assert.deepEqual(errors, []);
  console.log('PASS Shale packaged app, clipboard image, replay, deletion, automatic pool, effort, verbosity, second turn, external switch and Markdown');
} finally {
  await app?.close().catch(() => {});
  await fs.rm(root, {recursive:true,force:true});
}
