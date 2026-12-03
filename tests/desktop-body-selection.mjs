import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { saveClipboard, restoreClipboard, readClipboardText, writeClipboardText } from './support/electron-clipboard.mjs';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-body-selection-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
const properties = '---\naliases: []\ntags: []\ndate created: 2026 11 29 02:49\ndate modified: 2026 12 2 18:27\n---\n';
const body = '\nfirst body line\n\nlast body line';
const widget = '```js-widget\nconst input=document.createElement("input"); input.value="graph input"; container.append(input);\n```';
await fs.writeFile(path.join(vault, 'Note.md'), properties + body);
await fs.writeFile(path.join(vault, 'Chart.md'), '# Chart\n\n' + widget + '\n\nend');
await fs.writeFile(path.join(vault, '.shale/writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: true, ruleConfigs: {
  'proper-ellipsis-on-paste': { enabled: true }, 'remove-leftover-footnotes-from-quote-on-paste': { enabled: true },
} }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], env, cwd: fixture, timeout: 120000 });
try {
  await saveClipboard(app);
  const page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  const open = async name => { await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill(name); await page.keyboard.press('Enter'); };
  const content = page.locator('.workspace .main-pane .cm-content');
  const source = () => page.evaluate(() => window.app.workspace.activeLeaf.view.editor.getValue());
  const selected = () => page.evaluate(() => window.app.workspace.activeLeaf.view.editor.getSelection());
  const focusBody = async () => {
    await page.evaluate(() => { const editor = window.app.workspace.activeLeaf.view.editor; editor.setCursor(7, 0); editor.focus(); });
    await expect(content).toBeFocused();
  };
  const settings = async enabled => page.evaluate(async enabled => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const r = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui: { vimEnabled: enabled, vimInputMethod: false } }) });
    if (!r.ok) throw new Error(await r.text());
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await r.json() }));
  }, enabled);
  await open('Note'); await expect(content).toContainText('last body line');
  for (const vim of [false, true]) {
    await settings(vim); await focusBody();
    if (vim) { await expect(page.locator('.workspace .main-pane .cm-editor')).toHaveAttribute('data-vim-mode', 'normal'); await page.keyboard.press('i'); }
    await page.keyboard.press(`${primary}+a`); await page.keyboard.press(`${primary}+a`);
    assert.equal(await selected(), body);
    await page.keyboard.press(`${primary}+c`); await expect.poll(() => readClipboardText(app)).toBe(body);
    await page.keyboard.press(`${primary}+x`); await expect.poll(source).toBe(properties);
    await page.keyboard.press(`${primary}+z`); await expect.poll(source).toBe(properties + body);
    await page.keyboard.press(`${primary}+Shift+Z`); await expect.poll(source).toBe(properties);
    await page.keyboard.press(`${primary}+v`); await expect.poll(source).toBe(properties + body);
    await page.keyboard.press(`${primary}+s`); await expect.poll(() => fs.readFile(path.join(vault, 'Note.md'), 'utf8')).toBe(properties + body);
    await page.keyboard.press(`${primary}+f`); await expect(page.locator('.main-pane .cm-search')).toBeVisible();
    const search = page.locator('.main-pane .cm-search input').first(); await search.fill('body'); await search.focus();
    await page.keyboard.press(`${primary}+a`);
    assert.equal(await search.evaluate(input => input.selectionEnd - input.selectionStart), 4);
    await page.keyboard.press('Escape');
  }
  await settings(false); await focusBody();
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find(i => i.label === '编辑').submenu.items.find(i => i.id === 'native:select-all').click());
  await expect.poll(selected).toBe(body);
  const payload = '```js-widget\nconst payload=' + JSON.stringify({ player: 'container.textContent=JSON.stringify({...{n:.52},m:1});' }) + ';\nnew Function("container",payload.player)(container);\n```';
  await writeClipboardText(app, payload); await page.keyboard.press(`${primary}+v`);
  await page.keyboard.press(`${primary}+s`);
  await expect.poll(() => fs.readFile(path.join(vault, 'Note.md'), 'utf8')).toBe(properties + payload);
  await page.evaluate(() => window.app.workspace.activeLeaf.view.editor.setCursor(0, 0));
  const graph = page.frameLocator('.main-pane .interactive-js-frame');
  await expect(graph.locator('#widget-container')).toHaveText('{"n":0.52,"m":1}');
  await open('Chart'); const input = page.frameLocator('.main-pane .interactive-js-frame').locator('input'); await input.focus();
  await input.press(`${primary}+p`); await expect(page.locator('.palette-input')).toBeVisible(); await page.keyboard.press('Escape');
  await input.focus(); await input.press(`${primary}+o`); await expect(page.locator('.palette-input')).toBeVisible(); await page.keyboard.press('Escape');
  console.log(JSON.stringify({ passed: true, version: await app.evaluate(({ app }) => app.getVersion()), fixture, checks: ['body-only repeat selection', 'copy/cut/paste', 'undo/redo', 'save disk readback', 'find field selection', 'Vim off/Insert', 'native menu', 'pasted nested JS execution', 'chart O/P'] }));
} finally {
  await restoreClipboard(app).catch(() => {});
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {});
  await fs.rm(profile, { recursive: true, force: true }); await fs.rm(vault, { recursive: true, force: true });
}
