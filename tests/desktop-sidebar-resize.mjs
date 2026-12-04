import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const [executablePath] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the signed application executable');
const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const directory = await fs.mkdtemp(path.join(base, 'shale-sidebar-resize-'));
const profile = path.join(directory, 'profile'), vault = path.join(directory, 'vault');
await fs.mkdir(profile); await fs.mkdir(vault);
await fs.writeFile(path.join(vault, 'Note.md'), '# Sidebar resize\n\nFixture');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const output = process.env.SHALE_RESIZE_OUTPUT;
if (output) await fs.mkdir(output, { recursive: true });
const server = createServer((_request, response) => response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>Resize guest</title><body style="margin:0;height:100vh;background:#234"><input value="kept"><iframe srcdoc="<p>iframe</p>" style="width:100%;height:60vh"></iframe></body>'));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const checks = [], failures = [];
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], cwd: directory, env, timeout: 120000 });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await page.evaluate(() => {
    window.resizeInputs = [];
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture', 'mouseup', 'blur']) window.addEventListener(type, event => {
      window.resizeInputs.push({ type, x: event.clientX, y: event.clientY, pointer: event.pointerId, buttons: event.buttons, target: event.target?.className ?? event.target?.tagName });
      if (window.resizeInputs.length > 100) window.resizeInputs.shift();
    }, true);
  });
  const background = async () => {
    if (process.platform === 'darwin') assert.deepEqual(await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]; return { visible: window.isVisible(), focused: window.isFocused() };
    }), { visible: false, focused: false });
  };
  await background();
  await page.locator('.workspace').getByRole('button', { name: '打开网页浏览器', exact: true }).click();
  const address = page.locator('.workspace').getByRole('textbox', { name: '网页地址' });
  await address.fill(origin); await address.press('Enter');
  await expect(page.getByRole('tab', { name: 'Resize guest' })).toBeVisible();
  const guest = await page.locator('.workspace webview').evaluate(element => element.getWebContentsId());
  await app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript('window.resizeInstance = Math.random(); document.querySelector("input").value = "unchanged draft"'), guest);
  const instance = await app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript('window.resizeInstance'), guest);
  const toggle = side => page.getByRole('button', { name: `折叠/展开${side === 'left' ? '左' : '右'}侧边栏`, exact: true });
  const dock = side => page.locator(`.dock-${side}`);
  const handle = side => dock(side).locator('.sidebar-resizer');
  const width = side => dock(side).locator(':scope > .dock-panel').evaluate(element => element.getBoundingClientRect().width);
  const reset = async side => {
    await page.mouse.up();
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    for (const other of ['left', 'right']) if (other !== side && await dock(other).evaluate(element => element.classList.contains('is-open'))) await toggle(other).click();
    await page.evaluate(side => document.documentElement.style.setProperty(side === 'left' ? '--sidebar-width' : '--right-width', '320px'), side);
    if (!await dock(side).evaluate(element => element.classList.contains('is-open'))) await toggle(side).click();
    await expect(handle(side)).toBeVisible();
    await expect.poll(() => dock(side).evaluate(element => getComputedStyle(element).transform)).toBe('matrix(1, 0, 0, 1, 0, 0)');
  };
  const press = async side => {
    const box = await handle(side).boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    await expect(handle(side)).toHaveClass(/active/); return { x, y };
  };
  const clean = async side => {
    await expect(handle(side)).not.toHaveClass(/active/);
    await expect(page.locator('body')).not.toHaveClass(/wo-col-resizing/);
    const before = await width(side); await page.mouse.move(640, 500); await page.mouse.move(700, 520);
    assert.ok(Math.abs(await width(side) - before) < 0.01, 'Released sidebar must stay still');
  };
  const check = async (name, run) => {
    try { const result = await run(); checks.push({ name, result }); console.log('PASS', name, JSON.stringify(result)); }
    catch (error) {
      const inputs = await page.evaluate(() => window.resizeInputs.slice(-30));
      failures.push({ name, error: String(error), inputs }); console.error('FAIL', name, String(error), JSON.stringify(inputs));
    }
  };
  for (const side of ['left', 'right']) {
    const direction = side === 'left' ? 1 : -1;
    await check(`${side}: visible boundary accepts a press`, async () => {
      await reset(side);
      const result = await dock(side).evaluate((element, side) => {
        const box = element.getBoundingClientRect(), y = box.y + box.height / 2, edge = side === 'left' ? box.right : box.left;
        return [-3, -1, 0, 1, 3].map(offset => ({ offset, handle: !!document.elementFromPoint(edge + offset, y)?.closest('.sidebar-resizer') }));
      }, side);
      assert.ok(result.every(hit => hit.handle), JSON.stringify(result)); return result;
    });
    await check(`${side}: fast drag over native guest and release`, async () => {
      await reset(side); const before = await width(side), start = await press(side);
      // Shrinking crosses the live guest before the next layout can move the edge.
      await page.mouse.move(start.x - direction * 100, start.y);
      await expect.poll(async () => Math.abs(await width(side) - (before - 100))).toBeLessThanOrEqual(1);
      await page.mouse.up(); await clean(side);
      const saved = await page.evaluate(side => localStorage.getItem(side === 'left' ? 'wo-sidebar-width' : 'wo-right-sidebar-width'), side);
      assert.ok(Number(saved) > 180); return { before, after: await width(side), saved };
    });
    await check(`${side}: lost release stops on the next unpressed move`, async () => {
      await reset(side); const start = await press(side);
      await page.mouse.move(start.x + direction * 60, start.y);
      const before = await width(side);
      await page.evaluate(({ x, y }) => window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, buttons: 0 })), { x: start.x + direction * 140, y: start.y });
      assert.ok(Math.abs(await width(side) - before) < 0.01); await page.mouse.up(); await clean(side);
    });
    for (const reason of ['blur', 'lostpointercapture', 'pointercancel']) await check(`${side}: ${reason} releases the drag`, async () => {
      await reset(side); const start = await press(side); await page.mouse.move(start.x + direction * 30, start.y);
      await handle(side).evaluate((element, reason) => {
        if (reason === 'blur') window.dispatchEvent(new Event('blur'));
        else if (reason === 'lostpointercapture') {
          const takeover = document.createElement('div'); takeover.id = 'capture-takeover'; document.body.append(takeover); takeover.setPointerCapture(1);
        }
        else element.dispatchEvent(new PointerEvent(reason, { bubbles: true, pointerId: 1, pointerType: 'mouse' }));
      }, reason);
      // Chromium processes a pending capture release before its next pointer event.
      if (reason === 'lostpointercapture') await page.mouse.move(start.x, 24);
      await clean(side); await page.mouse.up();
      await page.evaluate(() => document.getElementById('capture-takeover')?.remove());
    });
    await check(`${side}: other pointers do not move or finish the drag`, async () => {
      await reset(side); await press(side); const before = await width(side);
      await page.evaluate(() => {
        window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 99, clientX: 800, buttons: 1 }));
        window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 99 }));
      });
      assert.ok(Math.abs(await width(side) - before) < 0.01); await expect(handle(side)).toHaveClass(/active/);
      await page.mouse.up(); await clean(side);
    });
    await check(`${side}: closing during drag cleans up and allows another drag`, async () => {
      await reset(side); await press(side);
      await toggle(side).evaluate(element => element.click()); await clean(side); await page.mouse.up();
      await reset(side); const before = await width(side), start = await press(side);
      await page.mouse.move(start.x + direction * 40, start.y);
      await expect.poll(async () => Math.abs(await width(side) - (before + 40))).toBeLessThanOrEqual(1);
      await page.mouse.up(); await clean(side);
    });
    await check(`${side}: release outside the viewport stays released`, async () => {
      await reset(side); const start = await press(side);
      await page.mouse.move(side === 'left' ? -20 : 1300, start.y); await page.mouse.up(); await clean(side);
    });
  }
  await check('Dragged width survives light/dark theme changes', async () => {
    await reset('left'); const before = await width('left'), start = await press('left');
    await page.mouse.move(start.x + 70, start.y);
    const expected = before + 70;
    await expect.poll(async () => Math.abs(await width('left') - expected)).toBeLessThanOrEqual(1);
    await page.mouse.up();
    for (const theme of ['shale-light', 'shale-dark']) {
      await page.evaluate(async theme => {
        const { vault } = await (await fetch('/api/vault-identity')).json();
        const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': vault }, body: JSON.stringify({ ui: { theme } }) });
        if (!response.ok) throw new Error(await response.text());
        window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
      }, theme);
      assert.ok(Math.abs(await width('left') - expected) <= 1);
      if (output) await page.screenshot({ path: path.join(output, `sidebar-${theme}.png`), animations: 'disabled' });
    }
  });
  // Exercise the central divider that supplies the shared lifecycle, including
  // sidebar snapping and cancellation when that divider is unmounted.
  for (const side of ['left', 'right']) if (await dock(side).evaluate(element => element.classList.contains('is-open'))) await toggle(side).click();
  await page.locator('.tab-add').focus(); await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+o');
  await page.locator('.palette-input').fill('Note'); await page.getByRole('option', { name: /Note/ }).click();
  await expect(page.locator('.workspace .cm-content')).toContainText('Sidebar resize');
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  const webTab = page.getByRole('tab', { name: 'Resize guest' });
  await webTab.dispatchEvent('dragstart', { dataTransfer: transfer });
  const area = page.locator('.workspace .editor-area'), box = await area.boundingBox();
  const drop = { dataTransfer: transfer, clientX: box.x + box.width * .75, clientY: box.y + box.height * .25 };
  await area.dispatchEvent('dragenter', drop); await area.dispatchEvent('dragover', drop); await area.dispatchEvent('drop', drop);
  await page.evaluate(() => window.dispatchEvent(new Event('dragend'))); await transfer.dispose();
  const divider = page.locator('.pane-divider'); await expect(divider).toBeVisible();
  const dividerDrag = async ratio => {
    const edge = await divider.boundingBox(), bounds = await area.boundingBox();
    const vertical = await area.evaluate(element => element.classList.contains('split-down'));
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2); await page.mouse.down();
    await page.mouse.move(vertical ? edge.x + edge.width / 2 : bounds.x + bounds.width * ratio, vertical ? bounds.y + bounds.height * ratio : edge.y + edge.height / 2, { steps: 4 });
    await expect.poll(() => area.evaluate(element => Number.parseFloat(element.style.getPropertyValue('--split-main')))).toBeCloseTo(ratio, 2);
    await page.mouse.up();
    await expect(divider).not.toHaveClass(/is-dragging/);
    assert.ok(Math.abs(Number(await page.evaluate(() => localStorage.getItem('wo-split-ratio'))) - ratio) < .01);
  };
  await check('Shared divider preserves horizontal resizing and double-click swap', async () => {
    await dividerDrag(.6);
    const before = await page.locator('.workspace .main-pane').getByRole('textbox', { name: '网页地址' }).count();
    await divider.dblclick();
    assert.notEqual(await page.locator('.workspace .main-pane').getByRole('textbox', { name: '网页地址' }).count(), before);
    await divider.dblclick();
  });
  for (const side of ['left', 'right']) await check(`${side}: snapping follows the central divider and drag-away detaches`, async () => {
    await reset(side); const start = await press(side);
    const boundary = await divider.boundingBox(), target = boundary.x + boundary.width / 2;
    const edge = await dock(side).boundingBox();
    const currentEdge = side === 'left' ? edge.x + edge.width : edge.x;
    await page.mouse.move(start.x + target - currentEdge, start.y); await page.mouse.up();
    const storage = side === 'left' ? 'wo-sidebar-width-snap' : 'wo-right-sidebar-width-snap';
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storage), '1');
    const aligned = async () => {
      const d = await dock(side).boundingBox(), b = await divider.boundingBox();
      assert.ok(Math.abs((side === 'left' ? d.x + d.width : d.x) - (b.x + b.width / 2)) <= 1);
    };
    await aligned(); await divider.press('ArrowLeft'); await aligned();
    const again = await press(side); await page.mouse.move(again.x + (side === 'left' ? -60 : 60), again.y); await page.mouse.up();
    assert.equal(await page.evaluate(key => localStorage.getItem(key), storage), '0'); await clean(side);
    await toggle(side).click();
  });
  await check('Shared divider preserves vertical resizing and unmount cleanup', async () => {
    await webTab.click({ button: 'right' }); await page.getByRole('menuitem', { name: '改为上下分屏', exact: true }).click();
    await dividerDrag(.62);
    const edge = await divider.boundingBox();
    await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2); await page.mouse.down();
    await page.locator('.pane:not([hidden]) .pane-close').first().evaluate(element => element.click());
    await expect(divider).toHaveCount(0); await expect(page.locator('body')).not.toHaveClass(/wo-(row|col)-resizing/); await page.mouse.up();
  });
  await check('Native guest identity, draft and pointer interaction survive resizing', async () => {
    await page.mouse.up();
    for (const side of ['left', 'right']) if (await dock(side).evaluate(element => element.classList.contains('is-open'))) await toggle(side).click();
    const result = await app.evaluate(({ webContents }, id) => webContents.fromId(id).executeJavaScript('({ instance: window.resizeInstance, draft: document.querySelector("input").value })'), guest);
    assert.deepEqual(result, { instance, draft: 'unchanged draft' });
    assert.equal(await page.locator('.workspace webview').evaluate(element => getComputedStyle(element).pointerEvents), 'auto');
    if (output) await page.screenshot({ path: path.join(output, 'sidebar-resize-complete.png'), animations: 'disabled' });
    return result;
  });
  await background();
  if (output) await fs.writeFile(path.join(output, 'checks.json'), JSON.stringify({ checks, failures }, null, 2));
  assert.deepEqual(failures, []);
} finally {
  if (app) await app.close();
  await new Promise(resolve => server.close(resolve));
  await fs.rm(directory, { recursive: true, force: true });
}
