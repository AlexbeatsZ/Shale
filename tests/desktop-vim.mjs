import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-vim-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
if (process.platform === 'darwin') await fs.writeFile(path.join(vault, '.shale/hotkeys.jsonc'), JSON.stringify({
  version: 1, bindings: { 'editor:toggle-blockquote': [{ modifiers: ['Alt'], key: 'C' }] },
}));
await fs.writeFile(path.join(profile, 'keychain-migrated-v1'), 'done\n');
await fs.writeFile(path.join(vault, 'Note.md'), 'alpha beta\nsecond line\n');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
const [executablePath, ...args] = process.argv.slice(2);
const run = promisify(execFile);
let app, initial, helper, pid, page, guestServer;
const native = async (action, state) => {
  if (process.platform === 'darwin' && action === 'select') {
    await run(path.join(os.homedir(), '.local', 'bin', 'macism'), [state.source], { timeout: 5000 });
    // Require native focus and the requested source before the next command.
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused())).toBe(true);
    await expect.poll(async () => (await native('get')).source).toBe(state.source);
    return;
  }
  const args = [action, ...(action === 'list' ? [] : [String(pid)]), ...(state ? [JSON.stringify(state)] : [])];
  const invoke = () => run(helper, args, { timeout: 5000, windowsHide: true });
  try { return JSON.parse((await invoke()).stdout); }
  catch (error) {
    if (process.platform !== 'darwin' || !String(error.stderr).includes('Shale is not the foreground application')) throw error;
    await page.bringToFront();
    await app.evaluate(({ app, BrowserWindow }) => { app.focus({ steal: true }); BrowserWindow.getAllWindows()[0].focus(); });
    return JSON.parse((await invoke()).stdout);
  }
};
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...args], cwd: fixture, env, timeout: 120000 });
  page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await app.evaluate(({ app, BrowserWindow }) => { app.focus({ steal: true }); const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus(); });
  await page.keyboard.press(`${primary}+o`);
  await page.locator('.palette-input').fill('Note');
  await expect(page.getByRole('option', { name: 'Note Note.md', exact: true })).toBeVisible();
  await page.keyboard.press('Enter');
  const view = page.locator('.workspace .main-pane .cm-editor').first(), content = view.locator('.cm-content');
  await expect(content).toContainText('alpha beta'); await content.focus();
  await expect(view.locator('.cm-selectionLayer')).toHaveCount(0);
  const ordinaryColor = await content.evaluate(element => getComputedStyle(element).color);
  await expect(content).toHaveCSS('caret-color', ordinaryColor);
  const nativeHost = await app.evaluate(() => ({ pid: process.pid, resources: process.resourcesPath, platform: process.platform }));
  pid = nativeHost.pid; helper = path.join(nativeHost.resources, 'input-method', nativeHost.platform === 'win32' ? 'im-select.exe' : 'im-select');
  initial = await native('get');
  const sources = await native('list');
  const english = sources.find(source => source.english);
  const chinese = sources.find(source => /Squirrel|Pinyin|pinyin|0804|0404|Chinese/i.test(source.id) && !source.english);
  assert.ok(english, 'an enabled English input source must exist');
  assert.ok(chinese, 'an enabled Chinese input source must exist for this acceptance');
  const chineseState = { source: chinese.id, open: true, conversion: 1 };
  const englishID = english.id.replace(/^ime:/, '');
  const settings = async ui => page.evaluate(async ui => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui }) });
    if (!response.ok) throw new Error(await response.text());
    const settings = await response.json(); window.dispatchEvent(new CustomEvent('settings-changed', { detail: settings }));
  }, ui);
  const settled = async () => expect(view).not.toHaveAttribute('data-vim-input-pending');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '编辑器', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '启用 Vim', exact: true })).not.toBeChecked();
  await page.getByRole('checkbox', { name: '启用 Vim', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '启用 Vim', exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: '自动切换输入法', exact: true })).toBeChecked();
  if (process.env.VIM_SCREENSHOT_DIR) {
    await fs.mkdir(process.env.VIM_SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(process.env.VIM_SCREENSHOT_DIR, 'vim-settings.png'), animations: 'disabled' });
  }
  for (const [theme, color, key] of [['浅色', '#123456', 'vimCursorLight'], ['深色', '#abcdef', 'vimCursorDark']]) {
    const picker = page.getByRole('textbox', { name: `${theme}主题光标颜色`, exact: true });
    await picker.fill(color);
    await expect.poll(() => page.evaluate(async key => (await (await fetch('/api/settings/')).json()).ui[key], key)).toBe(color);
  }
  await page.keyboard.press('Escape'); await content.focus();
  await expect(view.locator('.cm-fat-cursor').first()).toHaveCSS('outline-color', 'rgb(18, 52, 86)');
  await page.keyboard.press('i'); await settled();
  await expect(content).toHaveCSS('caret-color', 'rgb(18, 52, 86)');
  await settings({ theme: 'shale-dark' });
  await expect(content).toHaveCSS('caret-color', 'rgb(171, 205, 239)');
  await expect(view).toHaveAttribute('data-vim-mode', 'insert');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: '编辑器', exact: true }).click();
  for (const theme of ['浅色', '深色']) {
    await page.getByRole('button', { name: `恢复${theme}主题光标颜色默认值`, exact: true }).click();
    await expect(page.getByRole('button', { name: `恢复${theme}主题光标颜色默认值`, exact: true })).toBeDisabled();
  }
  await page.keyboard.press('Escape'); await settings({ theme: 'shale-light' }); await content.focus();
  const defaultColor = await content.evaluate(element => getComputedStyle(element).color);
  await expect(content).toHaveCSS('caret-color', defaultColor);
  await page.keyboard.press('Escape');
  await expect(view.locator('.cm-fat-cursor').first()).toHaveCSS('outline-color', defaultColor);
  await expect(view.locator('.cm-selectionLayer')).toHaveCount(0);
  await page.keyboard.type('ve');
  await expect(view).toHaveAttribute('data-vim-mode', 'visual');
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('alpha');
  const selectionColors = await view.locator('.cm-line').first().evaluate(element => {
    const marker = document.createElement('span'); marker.style.backgroundColor = 'var(--text-selection)'; element.append(marker);
    const expected = getComputedStyle(marker).backgroundColor; marker.remove();
    return { expected, actual: getComputedStyle(element, '::selection').backgroundColor };
  });
  assert.equal(selectionColors.actual, selectionColors.expected);
  await page.keyboard.press('Escape');
  if (process.env.VIM_SCREENSHOT_DIR) await view.screenshot({ path: path.join(process.env.VIM_SCREENSHOT_DIR, 'vim-default-cursor.png'), animations: 'disabled' });
  await page.keyboard.press('i'); await settled();
  await native('select', chineseState);
  await page.keyboard.press('Escape'); await settled();
  await settings({ vimEnabled: true, vimInputMethod: true });
  await expect(view).toHaveAttribute('data-vim-mode', 'normal'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  if (process.env.VIM_OS_KEYS) {
    await settings({ vimInputMethod: false });
    await content.focus();
    await page.keyboard.press('g'); await page.keyboard.press('g');
    await expect(content).toHaveAttribute('data-vim-command-focus', 'true');
    await expect(content).toHaveAttribute('contenteditable', 'false');
    await content.evaluate(element => {
      element.dataset.testCompositionStarts = '0';
      element.addEventListener('compositionstart', () => { element.dataset.testCompositionStarts = '1'; }, { once: true });
    });
    await native('select', chineseState);
    await expect.poll(async () => (await native('get')).source).toBe(chinese.id);
    await run(process.env.VIM_OS_KEYS, [String(pid), process.platform === 'darwin' ? '38' : '74']);
    await expect.poll(() => content.evaluate(() => window.getSelection()?.focusNode?.parentElement?.closest('.cm-line')?.textContent)).toBe('second line');
    await expect(content).toHaveAttribute('data-test-composition-starts', '0');
    await expect.poll(async () => (await native('get')).source).toBe(chinese.id);
    await native('select', { source: english.id, open: false });
    await page.keyboard.press('g'); await page.keyboard.press('g');
    await settings({ vimInputMethod: true }); await settled();
    console.log('PASS physical Normal j moves the cursor with CJK still active and no composition');
  }
  await page.keyboard.press('i'); await expect(view).toHaveAttribute('data-vim-mode', 'insert'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  // Chinese is explicitly selected in Insert; returning with i does not restore it.
  await native('select', chineseState);
  // Do not wait for Normal to settle: this cancelled macism entirely in 0.1.131.
  await page.keyboard.press('Escape'); await page.keyboard.press('i'); await settled();
  await expect(view).toHaveAttribute('data-vim-mode', 'insert');
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await native('select', chineseState);
  if (process.platform === 'win32') assert.equal((await native('get')).open, true);
  if (process.env.VIM_OS_KEYS) {
    // Optional OS-level composition acceptance. CGEvent goes through the actual
    // input method, unlike Chromium's synthetic text insertion.
    const keys = process.platform === 'darwin' ? ['45', '34', '4', '0', '31', '49'] : ['78', '73', '72', '65', '79', '32'];
    await run(process.env.VIM_OS_KEYS, [String(pid), ...keys]);
    await expect(content).toContainText('你好');
    await page.keyboard.press('Escape'); await settled(); await page.keyboard.press('u');
    await page.keyboard.press('i'); await settled();
  }
  await page.keyboard.insertText('中文测试');
  await page.keyboard.press('Escape'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await page.keyboard.press('u'); await expect(content).toHaveText('alpha betasecond line');
  await page.keyboard.press('Control+r'); await expect(content).toContainText('中文测试');
  await page.keyboard.press('i'); await settled();
  await native('select', { source: english.id, open: false });
  await page.keyboard.press('Escape'); await page.keyboard.press('a'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await native('select', chineseState);
  await page.keyboard.press('Escape'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await page.keyboard.press('i'); await page.keyboard.press('Escape'); await page.keyboard.press('a'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await page.keyboard.press('Escape'); await settled();
  await page.keyboard.type(':w'); await page.keyboard.press('Enter');
  await expect.poll(() => fs.readFile(path.join(vault, 'Note.md'), 'utf8')).toContain('中文测试');
  // Opening Vim's own command panel requests English even if the user manually
  // selected Chinese while Normal was already active.
  await native('select', chineseState);
  await page.keyboard.press(':');
  await expect(view.locator('.cm-vim-panel input')).toBeFocused(); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await page.keyboard.press('Escape'); await settled();
  await page.keyboard.press('i'); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  await settings({ vimEnabled: false }); await expect(view).not.toHaveAttribute('data-vim-mode'); await settled();
  await expect(view.locator('.cm-selectionLayer')).toHaveCount(0);
  await expect(content).toHaveCSS('caret-color', defaultColor);
  await expect.poll(async () => (await native('get')).source).toBe(englishID);
  // A manually selected Chinese source remains selected on blur/settings/disable.
  await settings({ vimEnabled: true }); await content.focus(); await settled();
  await page.keyboard.press('i'); await settled();
  await native('select', chineseState);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect.poll(async () => (await native('get')).source).toBe(chinese.id);
  await settings({ vimEnabled: false }); await settled();
  await expect.poll(async () => (await native('get')).source).toBe(chinese.id);
  await page.keyboard.press('Escape');
  if (process.platform === 'darwin' && process.env.VIM_OS_KEYS) {
    await content.focus();
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
    await page.keyboard.press('Alt+c');
    await expect(content.locator('.cm-quote-prefix').last()).toHaveText('> ');
    await expect(content.locator('.cm-quote-prefix').last()).not.toHaveClass(/is-revealed/);
    await native('select', chineseState);
    await page.evaluate(() => window.shaleDesktop.inputMethod.update({ owner: 'vim:old-pane', mode: 'normal' }));
    assert.equal((await native('get')).source, chinese.id, 'An unrelated editor cannot select English');
    await run(process.env.VIM_OS_KEYS, [String(pid), '45', '34', '4', '0', '31', '49']);
    await expect(content.locator('.md-quote .cm-line').last()).toHaveText('> 你好');
    await expect(content.locator('.cm-quote-prefix').last()).toHaveText('> ');
    console.log('PASS Option+C followed by OS Chinese input in a quote');
  }
  guestServer = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><title>IME fixture</title><style>body{display:grid;place-items:center;height:100vh;margin:0}</style><input aria-label="Guest IME" autofocus>');
  });
  await new Promise(resolve => guestServer.listen(0, '127.0.0.1', resolve));
  await page.getByRole('button', { name: '新建中央标签页', exact: true }).click();
  await page.locator('.workspace').getByRole('button', { name: '打开网页浏览器', exact: true }).click();
  const address = page.getByRole('textbox', { name: '网页地址', exact: true });
  await address.fill(`http://127.0.0.1:${guestServer.address().port}/`);
  await address.press('Enter');
  await expect(page.getByRole('tab', { name: 'IME fixture' })).toBeVisible();
  const guest = page.locator('webview:visible');
  const guestId = await guest.evaluate(element => element.getWebContentsId());
  await guest.click();
  await expect.poll(() => app.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.id)).toBe(guestId);
  await expect.poll(() => app.evaluate(({ webContents }, id) =>
    webContents.fromId(id).executeJavaScript('document.activeElement.tagName'), guestId)).toBe('INPUT');
  // Simulate a stale host Vim request arriving after the native focus handoff.
  await page.evaluate(() => window.shaleDesktop.inputMethod.update({ owner: 'vim:late-fixture', mode: 'normal' }));
  assert.equal((await native('get')).source, chinese.id, 'A focused guest keeps its input source');
  await page.evaluate(() => window.shaleDesktop.inputMethod.update({ owner: 'vim:late-fixture', mode: 'release' }));
  console.log('PASS native guest focus prevents a late Markdown Vim input-source switch');
  console.log(`PASS packaged Vim colors/settings, English-only Normal/command-line, manual Chinese Insert, rapid transitions, undo/redo, :w and no restore on settings/disable (${process.platform})`);
  console.log(JSON.stringify({ english: english.id, chinese: chinese.id, original: initial }));
} catch (error) {
  if (process.platform === 'darwin' && pid && process.env.VIM_IME_DIAGNOSTICS) {
    process.kill(pid, 'SIGUSR2');
    await new Promise(resolve => setTimeout(resolve, 300));
    console.error((JSON.parse(await fs.readFile(path.join(profile, 'logs', 'ime.json'), 'utf8'))).events.slice(-22));
  }
  throw error;
} finally {
  if (app) {
    if (initial) {
      await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus(); }).catch(() => {});
      if (page) await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { vimEnabled: false } } }))).catch(() => {});
      await native('select', initial).catch(error => { console.error('Could not restore original input source:', error.message); process.exitCode = 1; });
    }
    await app.evaluate(({ app }) => { setImmediate(() => app.quit()); }).catch(() => {});
    await app.close().catch(() => {});
  }
  if (guestServer) await new Promise(resolve => guestServer.close(resolve));
  if (path.dirname(fixture) === base) await fs.rm(fixture, { recursive: true, force: true });
}
