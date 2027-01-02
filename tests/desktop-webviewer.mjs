import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { clipboardImageSize, restoreClipboard as restoreSavedClipboard, saveClipboard } from './support/electron-clipboard.mjs';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-webviewer-'));
const vault = path.join(fixture, 'vault'), profile = path.join(fixture, 'profile');
await fs.mkdir(vault);
await fs.mkdir(path.join(vault, '.shale'));
const hotkeyFile = path.join(vault, '.shale/hotkeys.jsonc');
await fs.writeFile(hotkeyFile, JSON.stringify({ version: 1, bindings: {} }));
await fs.mkdir(profile);
await fs.writeFile(path.join(vault, 'Note.md'), '# WebViewer fixture');
await fs.writeFile(path.join(vault, 'Plain.txt'), 'A plain text fixture');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({
  vaultPath: vault, trustedPlugins: process.env.WEBVIEWER_TEST_TRUSTED === '1',
}));

let version = '1.0.0', updateRequests = 0;
const source = (name, version, extra = '') => `// ==UserScript==
// @name ${name}
// @namespace shale.fixture
// @version ${version}
// @match http://127.0.0.1/*
// @grant none
// @run-at document-end
${extra}// ==/UserScript==
document.body.dataset.fixtureScript = '${version}';
`;
const server = createServer((req, res) => {
  if (req.url === '/after-attach') {
    res.writeHead(302, { Location: '/ready-after-attach' }).end();
    return;
  }
  if (req.url === '/redirect.user.js') {
    res.writeHead(302, { Location: '/fixture.user.js' }).end();
    return;
  }
  if (req.url === '/fixture.user.js') {
    updateRequests++;
    const extra = version === '3.0.0' ? '// @match https://example.com/*\n' : '';
    res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(source('URL fixture', version, extra));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!DOCTYPE html>
    <title>Fixture ${req.url}</title>
    <a href="/second">Next page</a>
    <a href="/popup" target="_blank">New tab</a>
    <p id="selection">Guest selection for native menu</p><input id="edit" value="input draft">
    <img id="picture" width="40" height="24" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='24'%3E%3Crect width='40' height='24' fill='red'/%3E%3C/svg%3E">`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const [executablePath, ...launchArgs] = process.argv.slice(2);
const background = process.env.SHALE_TEST_BACKGROUND !== '0' && (process.platform === 'darwin' || process.env.SHALE_TEST_BACKGROUND === '1');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let app, failure;
const restoreClipboard = () => restoreSavedClipboard(app);
const launch = () => electron.launch({
  executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(background ? ['--shale-test-background'] : []), ...launchArgs], cwd: fixture, env, timeout: 120000,
});
const quit = async () => {
  await Promise.all([
    app.waitForEvent('close', { timeout: 25000 }),
    app.evaluate(({ app }) => { setImmediate(() => app.quit()); }),
  ]);
  app = undefined;
};
try {
  app = await launch();
  await saveClipboard(app);
  const page = await app.firstWindow();
  const assertBackground = async () => {
    if (background) assert.deepEqual(await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]; return { visible: window.isVisible(), focused: window.isFocused() };
    }), { visible: false, focused: false }, 'Background regression must never show or focus its native window');
  };
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  if (!background) {
    await page.bringToFront();
    await app.evaluate(({app,BrowserWindow})=>{const window=BrowserWindow.getAllWindows()[0];window.show();window.focus();app.focus({steal:true});});
  }
  await assertBackground();
  const command = async name => {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+p' : 'Control+p');
    const input = page.locator('.palette-input');
    await input.fill(name);
    await expect(page.getByRole('option', { name, exact: false }).first()).toBeVisible();
    await input.press('Enter');
    await expect(page.locator('.palette-backdrop')).toHaveCount(0);
  };
  const main = page.locator('.workspace .main-pane');
  const left = page.getByRole('complementary', { name: '左侧栏' });
  const right = page.getByRole('complementary', { name: '右侧栏' });
  const mainTabs = page.getByRole('tablist', { name: '已打开的文件' });
  const address = right.getByRole('textbox', { name: '网页地址' });
  const refresh = right.getByRole('button', { name: '刷新网页' });
  const tabs = page.getByRole('tablist', { name: '右侧标签页' });
  const capturedGuest = page.locator('webview#shale-active-webviewer');
  const open = async (url, area = right) => {
    const field = area.getByRole('textbox', { name: '网页地址' });
    await field.fill(url);
    await field.press('Enter');
    await expect(area.getByRole('button', { name: '刷新网页' })).toBeEnabled();
    await expect(area.getByRole('progressbar', { name: '正在打开网页' })).toHaveCount(0);
  };
  const evaluateGuest = async (expression, area = right) => {
    const id = await area.locator('.webviewer-tab:visible webview').evaluate(element => element.getWebContentsId());
    return app.evaluate(({ webContents }, { id, expression }) => webContents.fromId(id).executeJavaScript(expression, true), { id, expression });
  };
  const browserButton = area => area.getByRole('button', { name: '打开网页浏览器', exact: true });
  const centralNewTab = page.getByRole('button', { name: '新建中央标签页' });
  const centralHomepages = mainTabs.locator('[data-tab-path^="home://"]');
  await centralNewTab.click();
  await expect(centralHomepages).toHaveCount(1);
  await browserButton(page.locator('.workspace')).click();
  const mainAddress = main.getByRole('textbox', { name: '网页地址' });
  await expect(mainAddress).toBeFocused();
  await expect(tabs.getByRole('tab')).toHaveCount(0);
  await open(origin + '/central', main);
  await expect(capturedGuest).toHaveCount(1);
  await expect(main.locator('webview#shale-active-webviewer')).toHaveCount(1);
  const centralTab = mainTabs.getByRole('tab', { name: /Fixture \/central/ });
  await expect(centralTab).toBeVisible();
  await expect(centralHomepages).toHaveCount(0);
  await expect(mainTabs.getByRole('tab')).toHaveCount(1);
  const retainedGuest = await main.locator('webview').evaluate(view => view.getWebContentsId());
  await centralNewTab.click();
  await browserButton(page.locator('.workspace')).click();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.prependOnceListener('will-attach-webview', event => event.preventDefault());
  });
  await mainAddress.fill(origin + '/retry-attach');
  await mainAddress.press('Enter');
  await expect(main.getByRole('alert')).toHaveText('网页未能打开，请刷新页面');
  await mainAddress.press('Enter');
  await expect(mainTabs.getByRole('tab', { name: 'Fixture /retry-attach' })).toBeVisible();
  await mainTabs.getByRole('button', { name: '关闭 Fixture /retry-attach', exact: true }).click();
  assert.equal(await main.locator('webview').evaluate(view => view.getWebContentsId()), retainedGuest);

  await centralNewTab.click();
  await browserButton(page.locator('.workspace')).click();
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.prependOnceListener('will-attach-webview', () => {
      // Keep createGuest outstanding while the renderer receives a new address.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 450);
    });
  });
  await mainAddress.evaluate((field, origin) => {
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const submit = path => {
      setValue.call(field, origin + path);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.form.requestSubmit();
    };
    const host = field.closest('.webviewer-tab').querySelector('.webviewer-content');
    const next = new MutationObserver(() => {
      next.disconnect();
      setTimeout(() => submit('/after-attach'), 25);
    });
    next.observe(host, { childList: true });
    submit('/attach-in-flight');
  }, origin);
  await expect(mainAddress).toHaveValue(origin + '/ready-after-attach');
  await expect(mainTabs.getByRole('tab', { name: 'Fixture /ready-after-attach' })).toBeVisible();
  await mainTabs.getByRole('button', { name: '关闭 Fixture /ready-after-attach', exact: true }).click();
  assert.equal(await main.locator('webview').evaluate(view => view.getWebContentsId()), retainedGuest);
  await evaluateGuest('document.querySelector("[target]").click()', main);
  await expect(mainAddress).toHaveValue(origin + '/popup');
  await expect(mainTabs.getByRole('tab', { name: /Fixture \/popup/ })).toBeVisible();
  await expect(mainTabs.getByRole('tab')).toHaveCount(2);
  await expect(tabs.getByRole('tab')).toHaveCount(0);
  await mainTabs.getByRole('button', { name: '关闭 Fixture /popup', exact: true }).click();
  await expect(mainAddress).toHaveValue(origin + '/central');
  await centralNewTab.click();
  await centralNewTab.click();
  await expect(centralHomepages).toHaveCount(2);
  const replacedHomepage = await centralHomepages.first().getAttribute('data-tab-path');
  await centralHomepages.first().click();
  await mainTabs.getByRole('tab', { name: /Fixture \/central/ }).locator('.title').click();
  // Returning to an existing tab consumes just the active launcher.
  await expect(centralHomepages).toHaveCount(1);
  await expect(mainTabs.locator(`[data-tab-path="${replacedHomepage}"]`)).toHaveCount(0);
  await centralNewTab.click();
  await expect(centralHomepages).toHaveCount(2);
  const firstHomepage = await centralHomepages.first().getAttribute('data-tab-path');
  const lastHomepage = await centralHomepages.last().getAttribute('data-tab-path');
  await centralHomepages.first().click();
  await expect(browserButton(page.locator('.workspace'))).toBeVisible();
  await command('打开网页浏览器');
  await expect(mainAddress).toBeFocused();
  await expect(mainTabs.locator('[data-tab-path]').nth(1)).toHaveAttribute('data-tab-path', /^webviewer:\/\//);
  await expect(mainTabs.locator(`[data-tab-path="${firstHomepage}"]`)).toHaveCount(0);
  await expect(mainTabs.locator('[data-tab-path]').nth(2)).toHaveAttribute('data-tab-path', lastHomepage);
  await mainTabs.getByRole('button', { name: '关闭 浏览器', exact: true }).click();
  await expect(browserButton(page.locator('.workspace'))).toBeVisible();
  const launcher = page.locator('.workspace .workspace-launcher');
  const pickFile = async name => {
    await page.locator('.palette-input').fill(name);
    await page.locator('.palette-file-item').filter({ hasText: name }).first().click();
  };
  await launcher.getByRole('button', { name: /打开文件/ }).click();
  await pickFile('Note');
  await expect(main.locator('.cm-content')).toContainText('WebViewer fixture');
  await expect(capturedGuest).toHaveCount(0);
  await expect(centralHomepages).toHaveCount(0);
  await expect(mainTabs.getByRole('tab')).toHaveCount(2);
  // Selecting an already open file reuses its existing tab and consumes the launcher.
  await centralNewTab.click();
  await launcher.getByRole('button', { name: /打开文件/ }).click();
  await pickFile('Note');
  await expect(centralHomepages).toHaveCount(0);
  await expect(mainTabs.getByRole('tab')).toHaveCount(2);
  await centralNewTab.click();
  await launcher.getByRole('button', { name: /新建笔记/ }).click();
  await expect(mainTabs.locator('[data-tab-path="新建笔记.md"]')).toHaveAttribute('aria-selected', 'true');
  await expect(centralHomepages).toHaveCount(0);
  await expect(mainTabs.getByRole('tab')).toHaveCount(3);
  await centralNewTab.click();
  await launcher.getByRole('button', { name: '打开关系图谱', exact: true }).click();
  await expect(main.locator('.graph-view')).toBeVisible();
  await expect(centralHomepages).toHaveCount(0);
  await expect(mainTabs.getByRole('tab')).toHaveCount(4);
  await centralTab.locator('.title').click();
  await expect(mainAddress).toHaveValue(origin + '/central');

  // Bound Shale shortcuts still run while the page guest has keyboard focus.
  await main.locator('webview').evaluate(view => view.focus());
  await expect.poll(() => main.locator('webview').evaluate(view => document.activeElement === view)).toBe(true);
  const guestId = await main.locator('webview').evaluate(element => element.getWebContentsId());
  // Exercise the real guest event and native menu items without showing a popup
  // over the user's desktop. Only this isolated test process replaces popup().
  await app.evaluate(({ BrowserWindow, Menu }) => {
    globalThis.fixtureMenus = [];
    globalThis.fixtureHotkeys = [];
    globalThis.fixtureOriginalPopup = Menu.prototype.popup;
    Menu.prototype.popup = function () { globalThis.fixtureMenus.push(this); };
    BrowserWindow.getAllWindows()[0].webContents.ipc.on('webviewer:hotkeys', (_event, keys) => { globalThis.fixtureHotkeys = keys; });
  });
  const guestKey = async (key, shifted = false) => app.evaluate(({ webContents }, { id, key, shifted }) => {
    const guest = webContents.fromId(id), modifiers = [process.platform === 'darwin' ? 'meta' : 'control', ...(shifted ? ['shift'] : [])];
    guest.sendInputEvent({ type: 'keyDown', keyCode: key, modifiers });
    guest.sendInputEvent({ type: 'keyUp', keyCode: key, modifiers });
  }, { id: guestId, key, shifted });
  const signature = process.platform === 'darwin' ? 'Meta' : 'Ctrl';
  await fs.writeFile(hotkeyFile, JSON.stringify({ version: 1, bindings: {
    'app:toggle-left-sidebar': [{ modifiers: ['Ctrl', 'Shift'], key: 'Z' }],
    'app:toggle-right-sidebar': [{ modifiers: ['Ctrl', 'Shift'], key: 'X' }],
  } }));
  await expect.poll(() => app.evaluate(() => globalThis.fixtureHotkeys)).toEqual(expect.arrayContaining([`${signature}+Shift+z`, `${signature}+Shift+x`]));
  for (const [key, side] of [['Z', '左'], ['X', '右']]) {
    const toggle = page.getByRole('button', { name: `折叠/展开${side}侧边栏`, exact: true });
    const before = await toggle.getAttribute('aria-expanded');
    await guestKey(key, true);
    await expect(toggle).toHaveAttribute('aria-expanded', before === 'true' ? 'false' : 'true');
    await guestKey(key, true);
    await expect(toggle).toHaveAttribute('aria-expanded', before);
  }
  const showGuestMenu = async selector => {
    const before = await app.evaluate(() => globalThis.fixtureMenus.length);
    const point = await evaluateGuest(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)}; })()`, main);
    await app.evaluate(({ webContents }, { id, point }) => {
      const guest = webContents.fromId(id);
      guest.sendInputEvent({ type: 'mouseDown', button: 'right', clickCount: 1, ...point });
      guest.sendInputEvent({ type: 'mouseUp', button: 'right', clickCount: 1, ...point });
    }, { id: guestId, point });
    await expect.poll(() => app.evaluate(() => globalThis.fixtureMenus.length)).toBe(before + 1);
    return app.evaluate(() => globalThis.fixtureMenus.at(-1).items.map(item => ({ label: item.label, enabled: item.enabled, accelerator: item.accelerator })));
  };
  const chooseGuestMenu = label => app.evaluate(({}, label) => {
    const menu = globalThis.fixtureMenus.at(-1), item = menu.items.find(item => item.label === label);
    if (!item?.enabled) throw new Error('Guest menu action unavailable: ' + label);
    item.click();
  }, label);
  await evaluateGuest(`(() => { const range = document.createRange(); range.selectNodeContents(document.querySelector('#selection')); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); })()`, main);
  const menu = await showGuestMenu('#selection');
  assert(menu.some(item => item.label === '复制' && item.enabled));
  assert(menu.every(item => !item.accelerator), 'Guest menus must not create hidden accelerators');
  await chooseGuestMenu('复制');
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Guest selection for native menu');
  await evaluateGuest(`document.querySelector('#edit').focus(); document.querySelector('#edit').select()`, main);
  await app.evaluate(({ clipboard }) => clipboard.writeText('pasted through native guest menu'));
  await showGuestMenu('#edit'); await chooseGuestMenu('粘贴');
  await expect.poll(() => evaluateGuest(`document.querySelector('#edit').value`, main)).toBe('pasted through native guest menu');
  await showGuestMenu('#edit'); await chooseGuestMenu('撤销');
  await expect.poll(() => evaluateGuest(`document.querySelector('#edit').value`, main)).toBe('input draft');
  await showGuestMenu('#edit'); await chooseGuestMenu('重做');
  await expect.poll(() => evaluateGuest(`document.querySelector('#edit').value`, main)).toBe('pasted through native guest menu');
  await showGuestMenu('#picture'); await chooseGuestMenu('复制图片');
  await expect.poll(() => clipboardImageSize(app)).toEqual({ width: 40, height: 24 });
  await showGuestMenu('a[href="/second"]'); await chooseGuestMenu('复制链接地址');
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(origin + '/second');
  // Removing an override updates an already mounted guest, without a reload.
  await fs.writeFile(hotkeyFile, JSON.stringify({ version: 1, bindings: {} }));
  await expect.poll(() => app.evaluate(() => globalThis.fixtureHotkeys)).not.toContain(`${signature}+Shift+z`);
  await app.evaluate(({ Menu }) => { Menu.prototype.popup = globalThis.fixtureOriginalPopup; });
  await assertBackground();
  if (!background) {
    await page.bringToFront();
    await app.evaluate(({ app, BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].focus();
      if (process.platform === 'darwin') app.focus({ steal: true });
    });
  }
  if (!background) {
    await main.locator('webview').click();
    await expect.poll(() => app.evaluate(({ webContents }, id) => webContents.fromId(id).isFocused(), guestId)).toBe(true);
    await app.evaluate(({ webContents }, id) => {
      const guest = webContents.fromId(id), modifiers = [process.platform === 'darwin' ? 'meta' : 'control'];
      guest.sendInputEvent({ type: 'keyDown', keyCode: 'P', modifiers });
      guest.sendInputEvent({ type: 'keyUp', keyCode: 'P', modifiers });
    }, guestId);
    await expect(page.locator('.palette-input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.palette-backdrop')).toHaveCount(0);
  } else console.log('Background mode verified guest input events and menu clipboard actions; physical native focus/fullscreen are excluded.');

  // A note tab dropped on the page itself (not only its toolbar) replaces it.
  const noteTab = mainTabs.locator('[data-tab-path="Note.md"]');
  const guestBox = await main.locator('webview').boundingBox();
  const tabBox = await noteTab.boundingBox();
  // Floating docks can cover the old 25% point (including their resize grip).
  // Stay inside the exposed left half: the right/bottom halves create a split.
  const leftDock = await left.boundingBox(), rightDock = await right.boundingBox();
  const exposedLeft = Math.max(guestBox.x + 16, leftDock.x + leftDock.width + 16);
  const exposedRight = Math.min(guestBox.x + guestBox.width / 2 - 16, rightDock.x - 16);
  assert.ok(exposedRight > exposedLeft, 'The exposed web page has a replacement drop target');
  const targetX = (exposedLeft + exposedRight) / 2, targetY = guestBox.y + guestBox.height * 0.25;
  assert.equal(await main.locator('webview').evaluate((guest, point) =>
    guest.closest('.webviewer-content').contains(document.elementFromPoint(point.x, point.y)),
  { x: targetX, y: targetY }), true, 'The drop point must hit the web page, not a floating dock');
  await page.mouse.move(tabBox.x + tabBox.width / 2, tabBox.y + tabBox.height / 2);
  await page.mouse.down();
  for (const step of [0.2, 0.5, 0.8, 1]) await page.mouse.move(tabBox.x + (targetX - tabBox.x) * step, tabBox.y + (targetY - tabBox.y) * step);
  for (const offset of [2, 4, 6]) await page.mouse.move(targetX + offset, targetY + offset);
  await expect(page.locator('.pane-drop-indicator')).toBeVisible();
  await page.mouse.up();
  await expect(noteTab).toHaveAttribute('aria-selected', 'true');
  await expect(main.locator('.cm-content')).toContainText('WebViewer fixture');
  await expect(page.locator('body.is-app-dragging')).toHaveCount(0);
  await centralTab.locator('.title').click();
  await expect(mainAddress).toHaveValue(origin + '/central');

  // Switch to a float without a second pointer movement above the guest.
  const floatKey = process.platform === 'darwin' ? 'Meta' : 'Control';
  const noteBox = await noteTab.boundingBox();
  await page.mouse.move(noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetX, targetY);
  await expect(page.locator('.pane-drop-indicator')).toBeVisible();
  await page.keyboard.down(floatKey);
  await expect(page.locator('.floating-drop-preview')).toBeVisible();
  await page.mouse.up();
  await page.keyboard.up(floatKey);
  const floatedNote = page.locator('.floating-window[data-floating-path="Note.md"]');
  await expect(floatedNote.locator('.cm-content')).toContainText('WebViewer fixture');
  await expect(noteTab).toHaveCount(0);
  await expect(page.locator('.pane-drop-indicator, .floating-drop-preview, body.is-app-dragging')).toHaveCount(0);
  await floatedNote.getByRole('button', { name: '收起到标签栏' }).click();
  await expect(noteTab).toBeVisible();
  await expect(mainAddress).toHaveValue(origin + '/central');

  const openSideFile = async (side, area, name) => {
    await page.getByRole('button', { name: `新建${side}标签页` }).click();
    await area.getByRole('button', { name: /打开文件/ }).click();
    await pickFile(name);
  };
  await openSideFile('左侧', left, 'Note');
  await expect(left.getByRole('tab', { name: 'Note', exact: true })).toBeVisible();
  await expect(left.getByRole('tab', { name: '主页', exact: true })).toHaveCount(0);
  await expect(left.locator('.cm-content')).toContainText('WebViewer fixture');
  // Side notes show only the editor; the vertical rail owns title and close.
  await expect(left.locator('.sidebar-tab-header')).toHaveCount(0);
  await openSideFile('右侧', right, 'Plain');
  await expect(tabs.getByRole('tab', { name: 'Plain.txt', exact: true })).toBeVisible();
  await expect(tabs.getByRole('tab', { name: '主页', exact: true })).toHaveCount(0);
  await expect(right.locator('.cm-content')).toContainText('A plain text fixture');
  await tabs.getByRole('tab', { name: 'Plain.txt', exact: true }).press('Delete');
  await page.getByRole('button', { name: '新建右侧标签页' }).click();
  await right.getByRole('button', { name: '打开关系图谱' }).click();
  await expect(right.locator('.graph-view')).toBeVisible();
  await tabs.getByRole('tab', { name: '关系图谱' }).press('Delete');
  await page.getByRole('button', { name: '新建左侧标签页' }).click();
  await browserButton(left).click();
  await open(origin + '/left', left);
  await expect(left.locator('webview#shale-active-webviewer')).toHaveCount(1);
  await expect(capturedGuest).toHaveCount(1);
  await expect(left.getByRole('tab', { name: 'Fixture /left', exact: true })).toBeVisible();
  await expect(left.getByRole('tab', { name: '主页', exact: true })).toHaveCount(0);
  await left.getByRole('tab', { name: 'Fixture /left', exact: true }).press('Delete');
  await page.getByRole('button', { name: '新建右侧标签页' }).click();
  await browserButton(right).click();
  await expect(address).toBeFocused();
  await expect(tabs.getByRole('tab', { name: '主页', exact: true })).toHaveCount(0);
  const rightToggle = page.getByRole('button', { name: '折叠/展开右侧边栏' });
  const checkSidebarExpansion = async () => {
    await rightToggle.click();
    await expect(page.locator('.dock-right')).toHaveCSS('visibility', 'hidden');
    const movement = await rightToggle.evaluate(button => new Promise(resolve => {
      const workspace = document.querySelector('.workspace');
      const startLeft = workspace.getBoundingClientRect().left;
      const startScroll = window.scrollX;
      const startTime = performance.now();
      let maxMovement = 0;
      // The scroll can return to zero by the end of the transition.
      function sample() {
        const now = performance.now();
        maxMovement = Math.max(maxMovement, Math.abs(window.scrollX - startScroll),
          Math.abs(workspace.getBoundingClientRect().left - startLeft));
        if (now - startTime < 200) setTimeout(sample, 16);
        else resolve(maxMovement);
      }
      button.click();
      setTimeout(sample, 16);
    }));
    assert.equal(movement, 0, 'Opening an empty side browser should not scroll the workspace');
    await expect(address).toBeFocused();
  };
  await checkSidebarExpansion();
  if (process.platform === 'darwin' && !background) {
    const setFullScreen = async fullscreen => {
      await app.evaluate(async ({ BrowserWindow }, enabled) => {
        const window = BrowserWindow.getAllWindows()[0];
        if (window.isFullScreen() === enabled) return;
        await new Promise((resolve,reject) => {
          const event = enabled ? 'enter-full-screen' : 'leave-full-screen';
          const done = () => { clearTimeout(timer); resolve(); };
          const timer = setTimeout(() => { window.removeListener(event,done); reject(new Error('Native fullscreen transition timed out')); },15000);
          window.once(event,done);window.setFullScreen(enabled);
        });
      }, fullscreen);
      await page.waitForFunction(enabled => document.documentElement.hasAttribute('data-desktop-fullscreen') === enabled, fullscreen);
    };
    await setFullScreen(true);
    await expect(page.locator('.desktop-fullscreen-controls button')).toHaveCount(3);
    await expect(page.locator('.desktop-fullscreen-controls')).toBeVisible();
    await expect(page.locator('.tab-bar').first()).toHaveCSS('padding-left', '84px');
    await checkSidebarExpansion();
    await setFullScreen(false);
  }
  await address.fill('file:///invalid');
  await address.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('请输入有效的 HTTP(S) 网页地址');
  await open(origin);
  await expect.poll(() => evaluateGuest('document.title')).toBe('Fixture /');
  assert.deepEqual(await evaluateGuest('[typeof require, typeof process, typeof shaleDesktop, window.opener === null]'),
    ['undefined', 'undefined', 'undefined', true]);
  assert.equal(await evaluateGuest(`fetch(${JSON.stringify(new URL('/healthz', page.url()).href)}, { mode: 'no-cors' }).then(() => true, () => false)`), false);
  await evaluateGuest(`document.body.insertAdjacentHTML('beforeend', '<div style="height:1800px"></div><h2>第二节</h2>')`);
  await right.getByRole('button', { name: '跳转到 第二节' }).click({timeout: 5000});
  await expect.poll(() => evaluateGuest('window.scrollY')).toBeGreaterThan(0);
  await evaluateGuest('document.querySelector("a").click()');
  await expect(address).toHaveValue(origin + '/second');
  await right.getByRole('button', { name: '后退', exact: true }).click();
  await expect(address).toHaveValue(origin + '/');
  await right.getByRole('button', { name: '前进', exact: true }).click();
  await expect(address).toHaveValue(origin + '/second');
  await evaluateGuest('document.querySelector("[target]").click()');
  await expect(address).toHaveValue(origin + '/popup');
  const second = tabs.getByRole('tab', { name: 'Fixture /second', exact: true });
  const popup = tabs.getByRole('tab', { name: 'Fixture /popup', exact: true });
  await expect(popup).toHaveAttribute('aria-selected', 'true');
  await expect(tabs.getByRole('tab')).toHaveCount(2);
  await expect(page.locator('.right-sidebar .sidebar-tab-header')).toHaveCount(0);
  await expect(right.locator('webview')).toHaveCount(2);
  await expect(refresh).toBeEnabled();
  await second.click();
  await expect(address).toHaveValue(origin + '/second');
  await popup.click();
  await expect(address).toHaveValue(origin + '/popup');
  await popup.press('Delete');
  await expect(address).toHaveValue(origin + '/second');
  await expect(right.locator('webview')).toHaveCount(1);

  await command('内置浏览器：管理用户脚本');
  const settings = page.getByRole('region', { name: '内置浏览器用户脚本' });
  await expect(settings).toBeVisible();
  const script = name => settings.locator('.setting-group').filter({ has: page.getByRole('heading', { name, exact: true }) });
  const urlRow = settings.getByRole('group', { name: '从网址导入' });
  await urlRow.getByRole('textbox').fill(origin + '/redirect.user.js');
  await urlRow.getByRole('button', { name: '导入', exact: true }).click();
  const entry = script('URL fixture');
  const enable = async checkbox => {
    await checkbox.click();
    await expect(checkbox).toBeChecked();
  };
  await expect(entry).toContainText('1.0.0');
  await expect(entry.getByRole('checkbox', { name: '启用脚本' })).not.toBeChecked();
  await entry.getByText('匹配、权限与兼容提示', { exact: true }).click();
  await entry.getByRole('checkbox', { name: '已检查当前源码、匹配范围与权限' }).check();
  await entry.getByRole('button', { name: '批准当前版本权限' }).click();
  await enable(entry.getByRole('checkbox', { name: '启用脚本' }));
  await enable(entry.getByRole('checkbox', { name: '允许自动更新' }));

  await expect(settings).toHaveAttribute('aria-busy', 'false');
  await settings.getByLabel('从文件导入用户脚本').setInputFiles({
    name: 'local.user.js', mimeType: 'text/javascript', buffer: Buffer.from(source('File fixture', '1.0.0')),
  });
  await expect(script('File fixture')).toBeVisible();
  const request = (action, payload) => page.evaluate(({ action, payload }) => window.shaleDesktop.userscripts.request(action, payload), { action, payload });
  const fileId = (await request('list')).scripts.find(script => script.metadata.name === 'File fixture').id;
  await request('set-values', { id: fileId, values: { fixture: 'erase on uninstall' } });
  await script('File fixture').getByRole('button', { name: '卸载', exact: true }).click();
  await page.locator('.plugin-modal').getByRole('button', { name: '卸载', exact: true }).click();
  await expect(script('File fixture')).toHaveCount(0);
  const storeFile = (await request('paths')).store;
  const removed = JSON.parse(await fs.readFile(storeFile, 'utf8'));
  assert.equal(Object.hasOwn(removed.values, fileId), false);
  // The list can update before the uninstall action settles; imports are ignored while busy.
  await expect(settings).toHaveAttribute('aria-busy', 'false');
  await settings.getByLabel('从文件导入用户脚本').setInputFiles({
    name: 'local.user.js', mimeType: 'text/javascript', buffer: Buffer.from(source('File fixture', '1.0.0')),
  });
  await expect(script('File fixture')).toBeVisible();
  const reinstalledId = (await request('list')).scripts.find(script => script.metadata.name === 'File fixture').id;
  assert.notEqual(reinstalledId, fileId);
  assert.deepEqual(await request('values', { id: reinstalledId }), {});
  await page.getByRole('button', { name: '关闭设置' }).click();
  await refresh.click();
  await expect.poll(() => evaluateGuest('document.body?.dataset.fixtureScript')).toBe('1.0.0');

  // A real scheduler tick should update without clicking a check/install action.
  // On slow machines the first tick can otherwise consume the daily check
  // while the file-import assertions still serve 1.0.0.
  await command('内置浏览器：管理用户脚本');
  const previousRequests = updateRequests;
  version = '2.0.0';
  await enable(settings.getByRole('checkbox', { name: '定期检查更新' }));
  await expect(settings).toHaveAttribute('aria-busy', 'false');
  await page.getByRole('button', { name: '关闭设置' }).click();
  await expect.poll(() => updateRequests, { timeout: 75000, intervals: [1000] }).toBeGreaterThan(previousRequests);
  await command('内置浏览器：管理用户脚本');
  await expect(entry).toContainText('2.0.0');
  await expect(entry.getByRole('group', { name: '检查更新', exact: true })).toContainText('已更新');
  version = '3.0.0';
  await entry.getByRole('button', { name: '检查更新', exact: true }).click();
  await expect(entry.getByText('待更新版本 3.0.0', { exact: true })).toBeVisible();
  await expect(entry.getByRole('group', { name: '检查更新', exact: true })).toContainText('新版本等待批准');
  await page.getByRole('button', { name: '关闭设置' }).click();
  await refresh.click();
  await expect.poll(() => evaluateGuest('document.body?.dataset.fixtureScript')).toBe('2.0.0');
  await address.focus();
  await command('打开网页浏览器');
  await expect(address).toBeFocused();
  await expect(address).toHaveValue('');
  try {
    await centralTab.press('Enter');
    await expect(centralTab).toHaveAttribute('aria-selected', 'true');
    await expect(mainAddress).toHaveValue(origin + '/central');
  } catch (error) {
    console.error('Central tab state:', await mainTabs.ariaSnapshot());
    throw error;
  }
  await tabs.getByRole('tab', { name: '浏览器', exact: true }).press('Delete');
  await expect(address).toHaveValue(origin + '/second');
  await expect.poll(async () => {
    const state = await (await page.request.get(new URL('/api/uistate/', page.url()).href)).json();
    return { center: state.tabs?.find(tab => tab.path === state.activePath)?.webUrl,
      right: state.rightTabs?.find(tab => tab.id === state.rightActiveId)?.state.url };
  }).toEqual({ center: origin + '/central', right: origin + '/second' });
  await expect(page.getByText(/工作区保存失败/)).toHaveCount(0);
  await restoreClipboard();
  await quit();

  app = await launch();
  const resumed = await app.firstWindow();
  await expect(resumed.locator('.main-pane').getByRole('textbox', { name: '网页地址' })).toHaveValue(origin + '/central', { timeout: 30000 });
  await expect(resumed.locator('.dock-right').getByRole('textbox', { name: '网页地址' })).toHaveValue(origin + '/second');
  await expect(resumed.getByRole('button', { name: '刷新网页' })).toHaveCount(2);
  await assertBackground();
  await quit();
  console.log(`Desktop WebViewer: launcher, guest hotkey config refresh, native context menu and OS clipboard, ${background ? 'background coverage (physical native focus/fullscreen excluded)' : 'native focus/fullscreen'}, note drop on page, side tabs, stable sidebar expansion, guest isolation, navigation, imports, automatic update, permission review, layout persistence and normal quit passed`);
} catch (error) {
  failure = error;
  throw error;
} finally {
  if (app) await restoreClipboard().catch(() => {});
  const process = app?.process();
  if (process && process.exitCode === null && process.signalCode === null) {
    const exited = new Promise(resolve => process.once('exit', resolve));
    process.kill('SIGKILL');
    await exited;
  }
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  try { await fs.rm(fixture, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }); }
  catch (error) {
    if (!failure) throw error;
    console.warn('Isolated WebViewer profile could not be removed:', error.message);
  }
}
