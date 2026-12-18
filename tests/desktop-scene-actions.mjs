import { makePdfFixture } from './browser/fixtures/pdf.ts';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-scenes-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const layout = path.join(profile, 'server-data', 'uistate.json');
const mac = process.platform === 'darwin', mod = mac ? 'Meta' : 'Control';
const server = createServer((_, res) => res.end('<html><meta charset="utf-8"><p id="excerpt">Web <strong>answer</strong> <a href="/ref">ref</a> <span data-math-source="x^2">x²</span></p></html>'));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = 'http://127.0.0.1:' + server.address().port + '/';
const rich = ['## **重点** 和 [网址](https://example.org) 以及 ==高亮==', '', '- 列表一', '- 列表二', '',
  '公式 \\(x^2\\) 和 `x`。', '', '```js', 'const a = 1', '```'].join('\n');
const source = ['---','shale-page: agent','agent-format: 2','agent-id: ' + crypto.randomUUID(),'---','',
  '**我** ^msg-u-' + crypto.randomUUID().replaceAll('-', ''),'','测试','','**助手** ^msg-a-' + crypto.randomUUID().replaceAll('-', ''),
  '', '第一段文字和第二段文字。', '', '公式 $K$。', '', '> [!note] 例子', '> 这是一条标注', '', '[[A]]', '', rich, ''].join('\n');
const web = 'webviewer://' + crypto.randomUUID();
let app, page;
async function launch(first) {
  await fs.writeFile(layout, JSON.stringify({ tabs: [first, { path: 'B.md' }, { path: 'A.md' }],
    activePath: first.path, splitPath: 'B.md', leftOpen: false, rightOpen: false }));
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + profile, '--use-mock-keychain',
    ...(mac ? ['--shale-test-background'] : [])], env: { ...process.env, HOME: root, USERPROFILE: root } });
  page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  page.on('pageerror', err => { console.error(err); errors.push(String(err)); });
  await page.setViewportSize({ width: 1350, height: 960 });
  const target = page.locator('.split-pane .cm-content').first();
  await expect(target).toBeVisible({ timeout: 45000 });
  return target;
}
const errors = [];
const read = box => box.evaluate(el => {
  const v = el.cmTile.root.view, { anchor, head } = v.state.selection.main;
  return [v.state.doc.toString(), anchor, head, v.hasFocus];
});
const select = (box, anchor, head) => box.evaluate((el, selection) => {
  const v = el.cmTile.root.view;
  v.focus(); v.dispatch({ selection });
}, { anchor, head });
const menu = () => page.locator('.context-menu[role=menu]:not([aria-hidden])');
const label = '插入到另一页光标处';
try {
  await fs.mkdir(path.join(vault, '.shale'), { recursive: true });
  await fs.mkdir(path.dirname(layout), { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  await fs.writeFile(path.join(vault, 'Chat.md'), source);
  await fs.writeFile(path.join(vault, 'A.md'), '笔记原文');
  await fs.writeFile(path.join(vault, 'B2.md'), '左页原文');
  await fs.writeFile(path.join(vault, 'B.md'), '甲乙丙');
  await fs.writeFile(path.join(vault, '.shale', 'hotkeys.jsonc'), JSON.stringify({ version: 1, bindings: {
    'pointer:formula:tex': [{ key: 'F7', modifiers: [] }], 'pointer:callout:copy': [{ key: 'F8', modifiers: [] }],
  } }));
  let target = await launch({path:'Chat.md'});
  const reply = page.locator('.agent-message.assistant');
  await expect(reply.locator('.math-inline mjx-container').first()).toBeAttached({ timeout: 20000 });
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.lastCopy = text; }; });
  await select(target, 3, 1);
  const line = reply.locator('.cm-line').filter({hasText:'第一段文字'}).first();
  const choose = async () => {
    const point = await line.evaluate(el => {
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      const range = document.createRange();
      range.setStart(node, 0); range.setEnd(node, 5);
      const rect = range.getBoundingClientRect();
      return { x: rect.x + 1, end: rect.right - 1, y: rect.y + rect.height / 2 };
    });
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.end, point.y, { steps: 12 });
    await page.mouse.up();
    return { x: point.x + 8, y: point.y };
  };
  await line.click();
  await choose();
  const selected = () => page.evaluate(() => document.getSelection().toString());
  assert.equal(await selected(), '第一段文字');
  await page.keyboard.press(mod + '+Alt+j');
  await expect.poll(() => read(target)).toEqual(['甲第一段文字乙丙',6,6,false]);
  assert.equal(await selected(), '第一段文字');
  await line.click();
  const point = await choose();
  await page.mouse.click(point.x, point.y, {button:'right'});
  await menu().getByText(label,{exact:true}).click();
  await expect.poll(() => read(target)).toEqual(['甲第一段文字第一段文字乙丙',11,11,false]);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect.poll(selected).toBe('第一段文字');
  assert.equal(await page.evaluate(() => window.lastCopy), undefined);
  await target.focus();
  await page.keyboard.press(mod + '+z');
  await expect.poll(async () => (await read(target))[0]).toBe('甲第一段文字乙丙');
  console.log('PASS AI answer keyboard and menu, no clipboard, retained selection, target selection intact, undo');
  const mark = async (start, end, reverse = false) => reply.locator('.cm-content').first().evaluate((el, { start, end, reverse }) => {
    const text = word => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) if (walk.currentNode.nodeValue === word) return walk.currentNode;
      throw new Error('missing ' + word);
    };
    const a = text(start), b = text(end);
    const selection = document.getSelection();
    if (reverse) selection.setBaseAndExtent(b, b.length, a, 0);
    else selection.setBaseAndExtent(a, 0, b, b.length);
  }, { start, end, reverse });
  await line.click();
  await mark('重点', '1', true);
  await page.keyboard.press(mod + '+Alt+j');
  const inserted = '甲第一段文字' + rich;
  await expect.poll(async () => (await read(target))[0]).toBe(inserted + '乙丙');
  assert.equal(await page.evaluate(() => getSelection().anchorNode.nodeValue), '1');
  await mark('网址', '网址');
  await reply.locator('a.cm-md-link').first().evaluate(el =>
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, button:2 })));
  await menu().getByText(label,{exact:true}).click();
  await expect.poll(async () => (await read(target))[0]).toBe(inserted + '[网址](https://example.org)乙丙');
  assert.equal(await page.evaluate(() => window.lastCopy), undefined);
  await line.click();
  await reply.locator('.math-inline').last().evaluate(el => {
    const range = document.createRange();
    range.selectNode(el);
    document.getSelection().removeAllRanges();
    document.getSelection().addRange(range);
  });
  await page.keyboard.press(mod + '+Alt+j');
  const throughMath = inserted + '[网址](https://example.org)\\(x^2\\)';
  await expect.poll(async () => (await read(target))[0]).toBe(throughMath + '乙丙');
  await line.click();
  await page.evaluate(() => {
    const start = document.querySelector('.agent-message.user .cm-line').firstChild;
    const end = document.querySelector('.agent-message.assistant .cm-line').firstChild;
    document.getSelection().setBaseAndExtent(start, 0, end, 5);
  });
  await page.keyboard.press(mod + '+Alt+j');
  await expect.poll(async () => (await read(target))[0]).toBe(throughMath + '测试\n\n第一段文字乙丙');
  await line.click();
  console.log('PASS reversed multi-block answer, link-only context menu, original TeX delimiters and cross-message selection');
  await reply.locator('.math-inline').first().hover();
  await page.keyboard.press('F7');
  assert.equal(await page.evaluate(() => window.lastCopy), 'K');
  await reply.getByText('这是一条标注', {exact:false}).last().hover();
  await page.keyboard.press('F8');
  assert.match(await page.evaluate(() => window.lastCopy), /\[!note\]/);
  const link = reply.locator('a[data-link-hotkeys]').first();
  await link.click({button:'right'});
  await expect(menu().getByText('在新侧栏标签页打开')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press(mod + '+p');
  await page.locator('.palette-input').fill('快捷键设置');
  await page.keyboard.press('Enter');
  await page.getByLabel('使用场景', {exact:true}).selectOption('splitLink');
  await page.getByRole('group',{name:/新侧栏标签页打开/}).getByText('安排右键菜单').click();
  await expect(page.getByLabel('菜单布局')).toHaveValue('split');
  await page.getByRole('button',{name:'隐藏在新侧栏标签页打开'}).click();
  await expect(page.getByRole('button',{name:'显示在新侧栏标签页打开'})).toBeEnabled();
  await page.getByRole('button',{name:'上移复制链接'}).click();
  await expect(page.getByRole('button',{name:'上移复制链接'})).toBeEnabled();
  await page.getByLabel('菜单选区').selectOption('text');
  await expect(page.getByRole('button',{name:'隐藏在新侧栏标签页打开'})).toBeVisible();
  if (process.env.SHALE_SCENE_SCREENSHOT) await page.screenshot({path:process.env.SHALE_SCENE_SCREENSHOT, animations:'disabled'});
  await page.getByRole('group', {name:'复制链接',exact:true}).getByText('快捷键',{exact:true}).click();
  const cell = page.locator('[data-hotkey-platform="' + (mac ? 'mac' : 'windows') + '"]');
  await cell.getByRole('button',{name:/添加快捷键/}).click();
  await page.keyboard.press('F6');
  await expect(cell.locator('kbd')).toHaveText('F6');
  await page.getByRole('button', {name:'关闭设置', exact:true}).click();
  await expect(page.locator('.settings-backdrop')).toHaveCount(0);
  await line.click();
  await choose();
  await link.hover();
  await page.keyboard.press('F6');
  await expect.poll(() => page.evaluate(() => window.lastCopy)).toBe('A');
  await line.click();
  await page.evaluate(() => {window.lastCopy = ''});
  await link.hover();
  await page.keyboard.press('F6');
  assert.equal(await page.evaluate(() => window.lastCopy),'');
  await link.click({button:'right'});
  await expect(menu().getByText('复制链接')).toBeVisible();
  await expect(menu().getByText('在新侧栏标签页打开')).toHaveCount(0);
  const items = await menu().locator('.ctx-label').allTextContents();
  assert.ok(items.indexOf('复制链接') < items.indexOf('在分栏打开'));
  await page.keyboard.press('Escape');
  console.log('PASS hover formula and callout, menu filtering, shared context, order and visibility');
  await app.close(); app = undefined;
  assert.equal(await fs.readFile(path.join(vault,'Chat.md'),'utf8'), source);
  await fs.writeFile(path.join(vault, 'B.md'), '甲乙丙');
  target = await launch({path:web, title:'Web', webUrl:url});
  await select(target, 1, 1);
  const guest = page.locator('webview').first();
  await expect.poll(() => guest.evaluate(view => view.getURL())).toBe(url);
  await guest.click({position:{x:100,y:100}});
  await expect.poll(() => page.evaluate(() => document.activeElement.tagName)).toBe('WEBVIEW');
  const id = await guest.evaluate(view => view.getWebContentsId());
  const guestText = () => guest.evaluate(view => view.executeJavaScript('getSelection().toString()'));
  await guest.evaluate(view => view.executeJavaScript('getSelection().selectAllChildren(document.querySelector("p"))'));
  await expect.poll(guestText).toBe('Web answer ref x²');
  const webSource = 'Web **answer** [ref](' + url + 'ref) $x^2$';
  const guestKey = () => app.evaluate(({webContents}, id) => {
    const guest = webContents.fromId(id), modifiers = [process.platform === 'darwin' ? 'meta' : 'control','alt'];
    for (const type of ['keyDown','keyUp']) guest.sendInputEvent({type, keyCode:'J', modifiers});
  }, id);
  await guestKey();
  await expect.poll(() => read(target)).toEqual(['甲' + webSource + '乙丙',1+webSource.length,1+webSource.length,false]);
  assert.equal(await guestText(),'Web answer ref x²');
  await app.evaluate(({webContents,Menu}, id) => {
    Menu.prototype.popup = function () { globalThis.lastMenu = this; };
    const guest = webContents.fromId(id);
    for (const type of ['mouseDown','mouseUp']) guest.sendInputEvent({type, button:'right', clickCount:1, x:20, y:14});
  }, id);
  await expect.poll(() => app.evaluate(() => globalThis.lastMenu?.items.map(i => i.label))).toContain(label);
  await app.evaluate(({}, label) => globalThis.lastMenu.items.find(i => i.label === label).click(), label);
  await expect.poll(() => read(target)).toEqual(['甲' + webSource.repeat(2) + '乙丙',1+2*webSource.length,1+2*webSource.length,false]);
  console.log('PASS guest trusted shortcut, native menu, consecutive insertion and selection retention');
  await app.close(); app = undefined;
  await fs.writeFile(path.join(vault, 'B.md'), '右边文本');
  target = await launch({path:'Chat.md'});
  await select(target, 0, 2);
  await page.keyboard.press(mod + '+Alt+j');
  await target.evaluate(el => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, button:2 })));
  await expect(menu().getByText('复制选中文字的范围引用')).toBeVisible();
  await expect(menu().getByText(label)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await app.close(); app = undefined;
  await fs.writeFile(path.join(vault, 'B.md'), '右边文本');
  target = await launch({path:'B2.md'});
  const left = page.locator('.main-pane .cm-content').first();
  await expect(left).toBeVisible();
  await select(left, 2, 2);
  await select(target, 4, 2);
  await page.keyboard.press(mod + '+Alt+j');
  await expect.poll(() => read(left)).toEqual(['左页文本原文',4,4,false]);
  assert.deepEqual(await read(target),['右边文本',4,2,true]);
  const show = () => target.evaluate(el => el.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, cancelable:true, button:2 })));
  await show();
  await expect(menu().getByText(label)).toBeVisible();
  await left.evaluate(el => el.cmTile.root.view.dispatch({selection:{anchor:0}}));
  await menu().getByText(label).click();
  assert.equal((await read(left))[0],'左页文本原文');
  await select(target, 2, 2);
  await show();
  await expect(menu().getByText('全选')).toBeVisible();
  await expect(menu().getByText(label)).toHaveCount(0);
  await expect(menu().getByText('复制选中文字的范围引用')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('[data-tab-path="A.md"]').click({button:'middle'});
  await expect(page.locator('[data-tab-path="A.md"]')).toHaveCount(0);
  console.log('PASS reverse split, editable selection, stale target, empty selection, blocked destination and tab middle click');
  await app.close(); app = undefined;
  await fs.writeFile(path.join(vault, 'Text.pdf'), makePdfFixture({pages:['Text layer']}));
  await fs.copyFile(path.resolve('tests/fixtures/presentation.pptx'), path.join(vault, 'Slides.pptx'));
  for (const name of ['Text.pdf', 'Slides.pptx']) {
    await fs.writeFile(path.join(vault, 'B.md'), '甲乙');
    target = await launch({path:name});
    const layer = page.locator('.main-pane .pdf-text-layer').first();
    await expect(layer).toBeAttached({timeout:20000});
    await select(target, 1, 1);
    const plain = await layer.evaluate(el => {
      el.closest('.pdf-pages').focus();
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const n = walk.currentNode;
        if (!n.nodeValue.trim()) continue;
        getSelection().setBaseAndExtent(n, 0, n, n.length);
        if (getSelection().toString().trim()) return getSelection().toString();
      }
    });
    assert.ok(plain);
    await page.keyboard.press(mod + '+Alt+j');
    await expect.poll(async () => (await read(target))[0]).toBe('甲' + plain + '乙');
    await layer.evaluate(el => el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2})));
    await menu().getByText(label,{exact:true}).click();
    await expect.poll(async () => (await read(target))[0]).toBe('甲' + plain.repeat(2) + '乙');
    await app.close(); app = undefined;
    console.log('PASS ' + name + ' text layer via hotkey and context menu');
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (page) console.log(await page.evaluate(() => [document.activeElement.className, document.getSelection()?.toString(),
    document.querySelector('.context-menu')?.innerText, document.querySelector('.split-pane')?.innerText]));
  throw e;
} finally {
  await app?.close();
  server.close();
  await fs.rm(root, { recursive: true, force: true });
}
