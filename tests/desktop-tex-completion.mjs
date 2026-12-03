import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-tex-completion-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
let note = path.join(vault, 'CompletionOrdinary.md');
await fs.writeFile(note, '$$\n\n$$');
await fs.writeFile(path.join(vault, 'CompletionVim.md'), '$$\n\n$$');
await fs.writeFile(path.join(vault, '.shale', 'writing.jsonc'), JSON.stringify({ version: 1,
  latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippetVariables: '{}',
    snippets: String.raw`[{trigger: /(?<![A-Za-z\\])dd/, replacement: "\\dd", options: "mA"},
      {trigger: "ff", replacement: "\\frac{$0}{$1}$2", options: "m"},
      {trigger: "@a", replacement: "\\alpha", options: "mA"}]` },
  linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
const [executablePath, ...args] = process.argv.slice(2);
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...args], cwd: fixture, env, timeout: 120000 });
  const page = await app.firstWindow(); page.setDefaultTimeout(12000);
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await page.bringToFront();
  page.on('pageerror', error => console.error('renderer:', error.message));
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '公式与片段', exact: true }).click();
  await expect(page.getByText('已载入 3 条片段。', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill('CompletionOrdinary'); await page.keyboard.press('Enter');
  const view = page.locator('.workspace .main-pane .cm-editor').first(), content = view.locator('.cm-content');
  await expect(content).toBeVisible(); await content.focus();
  const read = () => fs.readFile(note, 'utf8');
  const save = async expected => {
    await page.keyboard.press(`${primary}+s`);
    await expect.poll(read).toBe(expected);
  };
  for (const vim of [false, true]) {
    if (vim) {
      note = path.join(vault, 'CompletionVim.md');
      await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill('CompletionVim'); await page.keyboard.press('Enter');
    }
    await expect(page.locator('.workspace .main-pane .cm-host')).toHaveAttribute('data-document-id', vim ? 'CompletionVim.md' : 'CompletionOrdinary.md');
    await content.focus();
    await page.keyboard.press(`${primary}+p`); await page.locator('.palette-input').fill('切换到源码模式'); await page.keyboard.press('Enter');
    await content.focus();
    await expect(page.locator('.workspace .main-pane .cm-host')).toHaveAttribute('data-mode', 'source');
    await page.evaluate(() => window.app.workspace.activeLeaf.view.editor.setCursor(1, 0));
    if (vim) {
      await page.evaluate(async () => {
        const identity = await (await fetch('/api/vault-identity')).json();
        const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault },
          body: JSON.stringify({ ui: { vimEnabled: true, vimInputMethod: false } }) });
        if (!response.ok) throw new Error(await response.text());
        window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
      });
      await expect(view).toHaveAttribute('data-vim-mode', 'normal'); await page.keyboard.press('i');
    }
    await page.evaluate(() => window.app.workspace.activeLeaf.view.editor.setCursor(1, 0));
    await content.focus();
    await expect(content).toBeFocused();
    await page.keyboard.type('dd'); await save('$$\n\\dd\n$$');
    await page.keyboard.press(`${primary}+z`); await save('$$\ndd\n$$');
    await page.keyboard.press(`${primary}+Shift+z`); await save('$$\n\\dd\n$$');
  }
  await page.keyboard.type(' \\alph');
  await expect(page.getByRole('option', { name: /alpha/ }).first()).toBeVisible();
  if (process.env.TEX_COMPLETION_SCREENSHOT) await page.screenshot({ path: process.env.TEX_COMPLETION_SCREENSHOT });
  await page.keyboard.press('Tab'); await save('$$\n\\dd \\alpha\n$$');
  await page.keyboard.press(`${primary}+z`); await save('$$\n\\dd \\alph\n$$');
  await page.keyboard.type(' ff');
  await expect(page.getByRole('option', { name: /ff/ })).toHaveCount(0);
  await page.keyboard.press('Tab');
  await page.keyboard.type('a'); await page.keyboard.press('Tab'); await page.keyboard.type('b');
  await save('$$\n\\dd \\alph \\frac{a}{b}\n$$');
  await page.evaluate(() => {
    const editor = window.app.workspace.activeLeaf.view.editor;
    editor.setCursor(1, editor.getLine(1).length);
  });
  await page.keyboard.insertText(' ');
  await page.keyboard.insertText('@a');
  await save('$$\n\\dd \\alph \\frac{a}{b} \\alpha\n$$');
  await page.keyboard.press('Escape');
  if (await view.getAttribute('data-vim-mode') === 'insert') await page.keyboard.press('Escape');
  await expect(view).toHaveAttribute('data-vim-mode', 'normal');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '公式与片段', exact: true }).click();
  const toggle = page.getByRole('checkbox', { name: 'TeX 下拉补全', exact: true });
  await expect(toggle).toBeChecked(); await toggle.click(); await expect(toggle).not.toBeChecked();
  await expect.poll(async () => JSON.parse(await fs.readFile(path.join(vault, '.shale', 'writing.jsonc'), 'utf8')).latex.texCompletionEnabled).toBe(false);
  await toggle.click(); await expect(toggle).toBeChecked();
  assert.equal(await read(), '$$\n\\dd \\alph \\frac{a}{b} \\alpha\n$$');
  console.log('PASS packaged TeX completion: ordinary/Vim undo-redo, command picker, native snippet tabstops and persisted toggle');
} finally {
  await app?.close().catch(() => {});
  await fs.rm(fixture, { recursive: true, force: true });
}
