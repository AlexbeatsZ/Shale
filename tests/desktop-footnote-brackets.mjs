import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-footnote-brackets-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
const raw = '正文[^1] 继续正文\n\n公式 $x$\n\nEnd';
await fs.writeFile(path.join(vault, 'Footnote.md'), raw);
await fs.writeFile(path.join(vault, 'Brackets.md'), '正文 \n\n$x$');
await fs.writeFile(path.join(vault, '.shale', 'writing.jsonc'), JSON.stringify({ version: 1,
  latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippets: '[]', snippetVariables: '{}' },
  linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
const [executablePath, ...args] = process.argv.slice(2);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background', ...args], cwd: fixture, env, timeout: 120000 });
  const page = await app.firstWindow(); page.setDefaultTimeout(15000);
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  const open = async name => {
    await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill(name);
    await expect(page.getByRole('option', { name: `${name} ${name}.md`, exact: true })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('.workspace .main-pane [data-document-id="' + name + '.md"] .cm-content')).toBeVisible();
  };
  const save = async (name, expected) => {
    await page.keyboard.press(`${primary}+s`);
    await expect.poll(() => fs.readFile(path.join(vault, name + '.md'), 'utf8')).toBe(expected);
  };
  await open('Footnote');
  await page.locator('.workspace .main-pane .cm-footnote-reference').click();
  const popup = page.getByRole('dialog', { name: '编辑脚注' });
  await expect(popup.getByRole('textbox', { name: '脚注正文' })).toBeFocused();
  await popup.getByRole('textbox', { name: '脚注正文' }).fill('原位编辑脚注\n\n第二段');
  if (process.env.FOOTNOTE_SCREENSHOT) await page.screenshot({ path: process.env.FOOTNOTE_SCREENSHOT });
  await page.keyboard.press('Escape'); await expect(popup).toHaveCount(0);
  const expected = raw + '\n\n[^1]: 原位编辑脚注\n    \n    第二段';
  await save('Footnote', expected);
  await page.locator('.workspace .main-pane .cm-footnote-reference').click();
  await expect(popup.getByRole('textbox', { name: '脚注正文' })).toHaveValue('原位编辑脚注\n\n第二段');
  await page.keyboard.press('Escape');
  await open('Brackets');
  const content = page.locator('.workspace .main-pane .cm-content').first();
  await content.focus();
  await page.evaluate(() => window.app.workspace.activeLeaf.view.editor.setCursor(0, 3));
  await page.keyboard.type('(['); await page.keyboard.type('text])');
  await save('Brackets', '正文 ([text])\n\n$x$');
  await page.evaluate(() => window.app.workspace.activeLeaf.view.editor.setCursor(2, 2));
  await page.keyboard.type('({'); await page.keyboard.type('y})');
  await save('Brackets', '正文 ([text])\n\n$x({y})$');
  console.log('PASS packaged footnote click/create/edit/save and prose/TeX bracket pairing (' + process.platform + ')');
  console.log('Evidence fixture: ' + fixture);
} finally {
  if (app) { try { await app.evaluate(({ app }) => { setImmediate(() => app.quit()); }); } catch {} await app.close().catch(() => {}); }
}
