import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-editor-reliability-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
const configuration = label => JSON.stringify({ types: { proof: { label, color: '34, 197, 94', icon: 'lucide-check-circle' } } });
const note = '# Empty\n\n# Chapter\n\n> [!proof] Energy balance\n> A native proof.\n>\n> ^proof-energy-balance\n\n$$\\boxed{E=mc^2}$$\n\n[|~]\n| A |\n|---|\n| B |\n\n^table-energy-balance\n\nEnd';
await fs.writeFile(path.join(vault, 'Note.md'), note);
await fs.writeFile(path.join(vault, 'Refs.md'), '[[^proof-energy-balance]] [[^proof-energy-balance|~]] [[^table-energy-balance]]\n\nEnd');
await fs.writeFile(path.join(vault, 'Range.md'), 'Before exactword');
await fs.writeFile(path.join(vault, '.shale/callouts.jsonc'), configuration('Proof'));
await fs.writeFile(path.join(vault, '.shale/writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
const background = process.env.SHALE_TEST_BACKGROUND !== '0';
const [executablePath, ...args] = process.argv.slice(2);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
const launch = () => electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(background ? ['--shale-test-background'] : []), ...args], cwd: fixture, env, timeout: 120000 });
const quit = async () => { await Promise.all([app.waitForEvent('close', { timeout: 25000 }), app.evaluate(({ app }) => { setImmediate(() => app.quit()); })]); app = undefined; };
try {
  app = await launch();
  let page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await app.evaluate(({ clipboard }) => { globalThis.__editorClipboard = clipboard.availableFormats().map(type => [type, clipboard.readBuffer(type)]); });
  const open = async name => {
    await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill(name); await page.keyboard.press('Enter');
    await expect(page.locator('.workspace .main-pane .cm-content')).toBeVisible();
  };
  const command = async title => {
    await page.keyboard.press(`${primary}+p`); await page.locator('.palette-input').fill(title); await page.keyboard.press('Enter');
    await expect(page.locator('.palette-backdrop')).toHaveCount(0);
  };
  await open('Note');
  const main = page.locator('.workspace .main-pane');
  await expect(main.locator('.cm-callout-type')).toHaveText('Proof 2-1');
  await expect(main.locator('.cm-callout-title')).toHaveText('Energy balance');
  await expect(main.locator('caption')).toHaveText('Table 2-1 energy-balance');
  // Natural filesystem watcher -> WebSocket -> existing renderer, with no test event injection.
  await fs.writeFile(path.join(vault, '.shale/callouts.jsonc'), configuration('Demonstration'));
  await expect(main.locator('.cm-callout-type')).toHaveText('Demonstration 2-1', { timeout: 20000 });
  assert.equal(await fs.readFile(path.join(vault, 'Note.md'), 'utf8'), note);
  await fs.writeFile(path.join(vault, '.shale/callouts.jsonc'), configuration('Proof'));
  await expect(main.locator('.cm-callout-type')).toHaveText('Proof 2-1', { timeout: 20000 });
  await command('打开变量表');
  const panel = page.getByRole('region', { name: '变量表', exact: true });
  await expect(panel.locator('mjx-container')).toHaveAttribute('aria-label', String.raw`\boxed{E=mc^2}`);
  await panel.getByRole('button', { name: '隐式引用', exact: true }).click();
  const reference = await app.evaluate(({ clipboard }) => clipboard.readText());
  assert.match(reference, /^\[\[\^eq-[\p{L}\p{N}-]+\]\]$/u);
  await panel.getByRole('button', { name: '显式引用', exact: true }).click();
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), '!' + reference);
  assert.equal((await fs.readFile(path.join(vault, 'Note.md'), 'utf8')).match(/\^eq-/g).length, 1);
  await open('Refs');
  await expect(main.locator('.cm-wikilink')).toHaveText(['Proof 2-1', 'energy-balance', 'Table 2-1']);
  await open('Note');
  const content = main.locator('.cm-content');
  await content.focus(); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await command('插入脚注');
  const footnote = page.getByRole('dialog', { name: '编辑脚注' });
  await expect(footnote.getByRole('textbox', { name: '脚注正文' })).toBeFocused();
  await footnote.getByRole('textbox', { name: '脚注正文' }).fill('Native footnote body');
  await page.keyboard.press('Escape'); await expect(footnote).toHaveCount(0);
  await page.keyboard.press(`${primary}+s`);
  await expect.poll(() => fs.readFile(path.join(vault, 'Note.md'), 'utf8')).toContain('Native footnote body');
  await open('Range');
  await main.locator('.cm-content').focus();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  for (let index = 0; index < 'exactword'.length; index++) await page.keyboard.press('Shift+ArrowLeft');
  await command('复制选中文字的范围引用');
  assert.match(await app.evaluate(({ clipboard }) => clipboard.readText()), /^\[\[\^range-[\p{L}\p{N}-]+\]\]$/u);
  await page.keyboard.press(`${primary}+s`);
  await expect.poll(() => fs.readFile(path.join(vault, 'Range.md'), 'utf8')).toMatch(/^Before %%\^range-[\p{L}\p{N}-]+:start%%exactword%%\^range-[\p{L}\p{N}-]+:end%%$/u);
  await open('Note');
  await expect(panel.locator('mjx-container')).toHaveCount(1);
  if (process.env.EDITOR_RELIABILITY_SCREENSHOT) await page.screenshot({ path: process.env.EDITOR_RELIABILITY_SCREENSHOT });
  await app.evaluate(({ clipboard }) => { clipboard.clear(); for (const [type, data] of globalThis.__editorClipboard) clipboard.writeBuffer(type, data); });
  await quit(); app = await launch(); page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.getByRole('region', { name: '变量表', exact: true }).locator('mjx-container')).toHaveCount(1);
  await expect(page.locator('.workspace .main-pane .cm-callout-type')).toHaveText('Proof 2-1');
  assert.equal((await fs.readFile(path.join(vault, 'Note.md'), 'utf8')).match(/\^eq-/g).length, 1);
  console.log('PASS packaged editor: natural callout config hot reload, approved numbering, table captions, catalog references, boxed clipboard/ID/save, inline footnote, exact range and workspace restart (' + process.platform + ')');
} finally {
  if (app) {
    await app.evaluate(({ clipboard }) => { if (globalThis.__editorClipboard) { clipboard.clear(); for (const [type, data] of globalThis.__editorClipboard) clipboard.writeBuffer(type, data); } }).catch(() => {});
    await app.evaluate(({ app }) => { setImmediate(() => app.quit()); }).catch(() => {});
    await app.close().catch(() => {});
  }
  if (path.dirname(fixture) === base) await fs.rm(fixture, { recursive: true, force: true });
}
