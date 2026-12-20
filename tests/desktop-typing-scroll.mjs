import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

// Optional private note is copied only to the temporary acceptance Vault.
const [executablePath, privateSource] = process.argv.slice(2);
const generated = '# Typing\n\n' + Array.from({ length: 70 }, (_, index) =>
  `## 段落 ${index}\n\n中文正文与行内公式 \\(E_g\\)，继续解释轨道方向。\n\n$$\\boxed{E_${index}=\\frac{${index}+1}{2}\\Delta}$$\n\n> [!proof] 证明\n> 推导正文与 $x^2$。\n\n继续写作位置 ${index} sentinel.\n\n`).join('');
const original = privateSource ? await fs.readFile(privateSource, 'utf8') : generated;
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), '.agents/shale-typing-scroll-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
await fs.writeFile(path.join(vault, 'Typing.md'), original);
await fs.writeFile(path.join(vault, '.shale/writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
// In a narrow window the default overlay sidebars cover the typing target.
await fs.mkdir(path.join(profile, 'server-data'));
await fs.writeFile(path.join(profile, 'server-data', 'uistate.json'), JSON.stringify({ leftOpen: false, rightOpen: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], cwd: fixture, env, timeout: 120000 });
  const page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 30000 });
  await page.evaluate(async () => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui: { vimEnabled: true, vimInputMethod: false, fontTextSize: 23 } }) });
    if (!response.ok) throw new Error('Fixture settings failed: ' + response.status);
    const settings = await response.json(); window.dispatchEvent(new CustomEvent('settings-changed', { detail: settings }));
  });
  const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press(`${primary}+o`); await page.locator('.palette-input').fill('Typing'); await page.keyboard.press('Enter');
  const editor = page.locator('.workspace .main-pane .cm-editor'), scroll = editor.locator('.cm-scroller');
  await expect(editor).toBeVisible({ timeout: 30000 });
  await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
  for (const width of [1480, 800]) {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 780), width);
    await scroll.evaluate(element => { element.scrollTop = element.scrollHeight * 0.55; });
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
    await scroll.hover();
    await page.mouse.wheel(0, -160);
    await page.waitForTimeout(250);
    const line = editor.locator('.cm-line').filter({ hasText: privateSource ? /[\p{L}].{12}/u : /继续写作位置/ }).first();
    await expect(line).toBeVisible(); await line.click();
    if (await editor.getAttribute('data-vim-mode') === 'normal') await page.keyboard.press('i');
    await page.keyboard.press('End');
    await expect.poll(() => editor.locator('[data-render-pending]').count()).toBe(0);
    const snapshot = () => scroll.evaluate(element => {
      const selection = getSelection(), range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
      range?.collapse(false); const caret = range?.getBoundingClientRect(), viewport = element.getBoundingClientRect();
      return { scroll: element.scrollTop, caret: caret?.top ?? -1, height: caret?.height ?? 0, top: viewport.top, bottom: viewport.bottom };
    });
    // A real pointer positions the caret; settle its one-time reveal before typing.
    await expect.poll(async () => { const s = await snapshot(); return s.height > 0 && s.caret >= s.top && s.caret < s.bottom; }).toBe(true);
    await page.waitForTimeout(200);
    const before = await snapshot();
    for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      await page.keyboard.type(key, { delay: 30 });
      const after = await snapshot();
      assert(after.caret >= after.top && after.caret < after.bottom, 'Caret must remain in the viewport');
      assert(Math.abs(after.scroll - before.scroll) < 40, 'Short typing must not repeatedly move the page down');
    }
  }
  console.log(`PASS packaged typing at wide/narrow widths (${privateSource ? 'private temporary note' : 'synthetic math/callout note'}); this does not reproduce or close the intermittent user report`);
} finally {
  if (app) { await app.evaluate(({ app }) => { setImmediate(() => app.quit()); }).catch(() => {}); await app.close().catch(() => {}); }
  await fs.rm(fixture, { recursive: true, force: true });
}
