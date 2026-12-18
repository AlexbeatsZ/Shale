import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { makePdfFixture } from './browser/fixtures/pdf.ts';

const executablePath = path.resolve(process.argv[2]);
const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const work = await fs.mkdtemp(path.join(base, 'paged-reference-'));
const profile = path.join(work, 'profile'), vault = path.join(work, 'vault');
await fs.mkdir(profile); await fs.mkdir(vault);
await fs.mkdir(path.join(profile, 'server-data'));
await fs.writeFile(path.join(profile, 'server-data', 'uistate.json'), JSON.stringify({ leftOpen: false, rightOpen: false }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
await fs.writeFile(path.join(vault, '课本.pdf'), makePdfFixture({ pages: 2, imagePage: 2 }));
await fs.writeFile(path.join(vault, '公式.md'), '# 功与能\n\n$$\nE=mc^2\n$$ ^eq-energy\n');
const body = [
  '---', 'shale-page: agent', 'agent-format: 2', 'agent-id: ' + crypto.randomUUID(), '---', '',
  '**我** ^msg-u-' + 'a'.repeat(32), '', '需要原图和公式。', '',
  '**助手** ^msg-a-' + 'b'.repeat(32), '', '![[^eq-energy]]', '', '![[课本.pdf#page=2&object=image-1]]', '',
  '![[课本.pdf#page=2&rect=0.15,0.5,0.55,0.3]]', '',
].join('\n');
await fs.writeFile(path.join(vault, '引用会话.md'), body);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath, env, cwd: work, timeout: 120000,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1320, height: 1040 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+o');
  await page.locator('.palette-input').fill('引用会话');
  await page.locator('.palette-file-item').filter({ hasText: '引用会话' }).first().click();
  const answer = page.locator('.main-pane .agent-message.assistant');
  await expect(answer.locator('.cm-paged-embed canvas')).toHaveCount(2, { timeout: 20000 });
  await expect(answer.locator('.cm-note-embed mjx-container').first()).toBeVisible({ timeout: 10000 });
  const image = answer.locator('[data-paged-object] canvas');
  await expect(image).toBeVisible();
  const pixels = await image.evaluate(c => [5, c.width - 5].map(x => [...c.getContext('2d').getImageData(x, 5, 1, 1).data]));
  assert(pixels[0][0] > 240 && pixels[1][2] > 240);
  await page.screenshot({ path: path.join(work, 'answer.png') });
  await answer.locator('.cm-note-embed').first().scrollIntoViewIfNeeded();
  await expect(answer.locator('.cm-note-embed mjx-container').first()).toBeInViewport();
  await page.screenshot({ path: path.join(work, 'equation.png') });
  await image.scrollIntoViewIfNeeded();
  await image.click();
  await expect(page.locator('.main-pane [data-pdf-page="2"].is-ready')).toBeInViewport({ timeout: 15000 });
  const toggle = page.getByRole('button', { name: '显示/隐藏 PDF 工具栏' });
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.getByRole('button', { name: '引用页面' }).click();
  const dialog = page.locator('dialog.page-reference');
  await dialog.getByLabel('引用对象').selectOption('image-1');
  await expect(dialog.getByText('复制图片引用')).toBeEnabled();
  await page.screenshot({ path: path.join(work, 'picker.png') });
  assert.equal(await fs.readFile(path.join(vault, '引用会话.md'), 'utf8'), body);
  assert.deepEqual((await fs.readdir(vault, { recursive: true })).filter(name => /\.(png|jpe?g|webp|gif)$/i.test(name)), []);
  console.log('PASS saved answer, equation, PDF image and region, page navigation, picker, no raster files', work);
} catch (error) {
  const page = app?.windows()[0];
  if (page) await page.screenshot({ path: path.join(work, 'failure.png') }).catch(() => {});
  console.error(work);
  throw error;
} finally {
  await app?.close();
  for (const dir of [profile, vault]) await fs.rm(dir, { recursive: true, force: true });
}
