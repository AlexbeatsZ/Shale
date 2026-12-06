import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { saveClipboard, restoreClipboard, readClipboardText } from './support/electron-clipboard.mjs';

const [executablePath] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the signed application executable');
const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const scratch = await fs.mkdtemp(path.join(base, 'shale-editor-interactions-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(vault); await fs.mkdir(profile); await fs.mkdir(path.join(vault, '.shale'));
const output = process.env.SHALE_INTERACTIONS_OUTPUT || scratch; await fs.mkdir(output, { recursive: true });
const html = '<!doctype html><html><head><meta charset="utf-8"></head><body style="color:black;background:black;font-size:9px"><h1>标题</h1><p>'
  + '正文内容 '.repeat(20) + '</p><button onclick="this.textContent=\'changed\'">change</button></body></html>';
const sources = {
  'TableTail.md': '| Head |\n| --- |\n| row |',
  'Resize.md': '![[pixel.svg|#width=300#height=180]]\n\n![[diagram.html|#width=300#height=180]]\n\nend',
  'pixel.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="red"/></svg>',
  'Bold.md': '**a**\n\nend',
  'Table.md': '# Chapter\n\n[|]\n| 类型 | 判断依据 | 实例 |\n| --- | --- | --- |\n| 总电子数等电子 | 原子数,总电子数相同 | CO,N₂ |\n\nend',
  'Formula.md': 'start\n\n$x+1$\n\n$$y$$ ^eq-protected\n\nend',
  'Html.md': '# Chapter\n\n![[diagram.html|First#width=300]] ![[diagram.html|Second#width=280]]\n\nend',
  'Fence.md': '# Chapter\n\n```html\n' + html + '\n```\n\nend',
  'Variables.md': '# Chapter\n\n## Child\n\n$$\\boxed{x}$$\n\n' + Array.from({ length: 15 }, (_, index) => `# Part ${index}\n\n## Child ${index}\n\n$$\\boxed{x_${index}}$$\n\n`).join(''),
  'Delete.md': 'Delete fixture',
  'Widget.md': 'start\n\n```js-widget\nconst button=document.createElement("button");button.textContent="0";button.onclick=()=>button.textContent=String(Number(button.textContent)+1);container.append(button);setHtmlExport(()=>({html:' + JSON.stringify(html) + ',filename:"exported.html"}));\n```\n\nend',
  'Undo.md': 'sentinel', 'diagram.html': html,
};
for (const [name, source] of Object.entries(sources)) await fs.writeFile(path.join(vault, name), source);
await fs.writeFile(path.join(vault, '.shale', 'writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
let app, page, editor; const checks = [], errors = [];
const check = async (name, work) => { const result = await work(); checks.push({ name, result }); console.log('PASS', name, JSON.stringify(result)); };
const open = async name => {
  await page.locator('.tab-add').focus(); await page.keyboard.press(primary + '+o');
  await page.locator('.palette-input').fill(name);
  await page.getByRole('option', { name: `${name} ${name}.md`, exact: true }).click();
  editor = page.locator(`.workspace .main-pane [data-document-id="${name}.md"]`).first();
  await expect(editor.locator('.cm-content').first()).toBeVisible();
  await editor.locator('.cm-content').first().evaluate(element => {
    const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  });
};
const raw = () => editor.locator('.cm-content').first().evaluate(element => element.cmTile.root.view.state.doc.toString());
const command = async title => { await page.keyboard.press(primary + '+p'); await page.locator('.palette-input').fill(title); await page.keyboard.press('Enter'); };
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain',
    ...(process.platform === 'darwin' || process.env.SHALE_TEST_BACKGROUND === '1' ? ['--shale-test-background'] : [])], cwd: scratch, env, timeout: 120000 });
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1350, height: 900 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 }); await saveClipboard(app);
  const setTheme = async theme => page.evaluate(async theme => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui: { theme, vimEnabled: false } }) });
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
  }, theme);
  await setTheme('shale-dark');
  await open('Bold');
  await check('Visual bold end Enter preserves closing markup and Undo restores the source', async () => {
    const box = await editor.locator('.cm-strong').boundingBox(); assert.ok(box);
    await page.mouse.click(box.x + box.width + 2, box.y + box.height / 2); await page.keyboard.press('Enter');
    await expect.poll(raw).toBe('**a**\n\n\nend'); await page.keyboard.press(primary + '+z'); await expect.poll(raw).toBe(sources['Bold.md']);
    return { exactSource: true };
  });
  await open('TableTail');
  await check('Formatting leaves exactly one final empty line and typing stays outside the table', async () => {
    await editor.locator('.cm-content').first().focus(); await command('格式化当前文档');
    await expect.poll(raw).toBe(sources['TableTail.md'] + '\n\n');
    await editor.locator('.cm-content').first().evaluate(element => { const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.length } }); view.focus(); });
    await page.keyboard.type('Below');
    await expect.poll(raw).toBe(sources['TableTail.md'] + '\n\nBelow');
    await expect(editor.locator('tbody tr')).toHaveCount(1); await expect(editor.locator('.cm-table-after')).toHaveCount(0);
    return { exactFinalEmptyLine: true, proseOutsideTable: true, continuationButtons: 0 };
  });
  await open('Table');
  await check('Table controls share its caption and add-column stays on the right', async () => {
    const wrap = editor.locator('.cm-table-wrap'); await wrap.hover();
    const result = await wrap.evaluate(wrap => {
      const rect = selector => { const r = wrap.querySelector(selector).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      return { caption: rect('caption'), controls: rect('.cm-block-controls'), table: rect('table'), column: rect('.cm-table-addcol') };
    });
    assert.ok(result.controls.top >= result.caption.top - 1 && result.controls.bottom <= result.caption.bottom + 2);
    assert.ok(Math.abs(result.controls.right - result.table.right) < 2);
    assert.ok(result.column.left >= result.table.right);
    await page.screenshot({ path: path.join(output, 'table-dark.png') });
    await setTheme('shale-light'); await page.screenshot({ path: path.join(output, 'table-light.png') }); await setTheme('shale-dark');
    return result;
  });
  await open('Formula');
  await check('Formula command replaces inline buttons and keeps shared Undo', async () => {
    await expect(editor.locator('.math-inline button')).toHaveCount(0);
    await editor.locator('.cm-content').first().evaluate(element => {
      const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf('x+1') } }); view.focus();
    });
    await command('切换光标所在公式的行内／独立行形式');
    await expect.poll(raw).toContain('$$x+1$$'); await editor.locator('.cm-content').first().focus(); await page.keyboard.press(primary + '+z');
    await expect.poll(raw).toBe(sources['Formula.md']);
    await expect(editor.getByRole('button', { name: '切换为行内公式' })).toHaveCount(0);
    return { switchedAndUndone: true, inlineButtons: 0 };
  });
  await open('Html');
  const attachments = editor.locator('.cm-html-attachment'), frame = editor.frameLocator('.cm-html-attachment:first-of-type iframe');
  await check('HTML has independent captions, body/heading presets and side-by-side layout', async () => {
    await expect(attachments).toHaveCount(2); await expect(attachments.first().locator('.cm-image-caption')).toHaveText('HTML 1-1 First');
    const result = await attachments.evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { top: r.top, left: r.left, right: r.right }; }));
    assert.ok(Math.abs(result[0].top - result[1].top) < 2 && result[1].left >= result[0].right);
    await expect(frame.getByRole('button', { name: 'change', exact: true })).toBeVisible();
    const appearance = await frame.locator('body').evaluate(body => ({ background: getComputedStyle(body).backgroundColor, font: getComputedStyle(body).fontSize, heading: getComputedStyle(body.querySelector('h1')).fontSize, color: getComputedStyle(body).color }));
    assert.equal(appearance.background, 'rgba(0, 0, 0, 0)'); assert.notEqual(appearance.color, 'rgb(0, 0, 0)'); assert.ok(parseFloat(appearance.heading) > parseFloat(appearance.font));
    await page.screenshot({ path: path.join(output, 'html-side-by-side.png') }); return { ...appearance, boxes: result };
  });
  await check('HTML width reflows without reloading, and reference creation retains interactive state', async () => {
    await frame.getByRole('button', { name: 'change', exact: true }).click();
    const first = attachments.first(); await first.hover(); const handle = first.locator('.cm-image-resize-right'); const box = await handle.boundingBox(); assert.ok(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x - 70, box.y + box.height / 2, { steps: 5 }); await page.mouse.up();
    await expect.poll(raw).not.toContain('First#width=300'); await expect(frame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
    await attachments.nth(1).hover(); await attachments.nth(1).getByRole('button', { name: '复制隐式引用' }).click();
    await expect.poll(() => readClipboardText(app)).toMatch(/^\[\[\^html-/); await expect(frame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
    return { source: await raw(), retainedState: true };
  });
  await open('Fence');
  await check('HTML code preview uses the same presentation under production CSP', async () => {
    await editor.getByRole('button', { name: 'Render HTML', exact: true }).click();
    const preview = editor.locator('.cm-html-preview.is-rendered'), htmlFrame = preview.frameLocator('iframe');
    await expect(htmlFrame.getByRole('button', { name: 'change', exact: true })).toBeVisible();
    // The static document can paint before the sandbox runtime has installed
    // its presentation and handlers. Wait for that observable readiness.
    await expect(htmlFrame.locator('body')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect.poll(() => htmlFrame.locator('body').evaluate(() => [...document.fonts].some(font => font.family.toLowerCase().includes('noto serif sc') && font.status === 'loaded'))).toBe(true);
    await expect.poll(async () => Math.abs(await preview.locator('iframe').evaluate(frame => frame.getBoundingClientRect().height) - await htmlFrame.locator('body').evaluate(body => Math.ceil(body.getBoundingClientRect().height)))).toBeLessThan(2);
    await htmlFrame.getByRole('button', { name: 'change', exact: true }).click(); await expect(htmlFrame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
    const appearance = await htmlFrame.locator('body').evaluate(body => ({ background: getComputedStyle(body).backgroundColor, font: getComputedStyle(body).fontSize }));
    assert.equal(appearance.background, 'rgba(0, 0, 0, 0)'); await expect(preview.locator('.cm-html-caption')).toHaveText('HTML 1-1');
    await expect(preview.locator(':scope > .cm-block-controls button')).toHaveCount(4); return appearance;
  });
  await open('Widget');
  await check('Widget export joins the existing control group and remains undoable', async () => {
    const widget = editor.locator('.native-js-code-block'), chart = widget.frameLocator('iframe');
    await chart.getByRole('button', { name: '0', exact: true }).click(); await expect(chart.getByRole('button', { name: '1', exact: true })).toBeVisible();
    await expect(widget.locator(':scope > .cm-block-controls')).toHaveCount(1); await expect(widget.locator(':scope > .cm-block-controls button')).toHaveCount(4);
    await widget.hover(); await widget.locator('[data-action="convert-html"]').click(); await expect(editor.locator('.html-attachment-frame')).toHaveCount(1);
    await expect.poll(raw).toMatch(/!\[\[.*exported\.html\]\]/); await editor.locator('.cm-content').first().focus(); await page.keyboard.press(primary + '+z');
    await expect.poll(raw).toBe(sources['Widget.md']); await expect(editor.locator('.interactive-js-frame')).toHaveCount(1); return { sameGroup: true, undo: true };
  });
  await open('Variables'); await page.getByRole('button', { name: '变量表', exact: true }).click();
  await check('Sidebar folds and scroll survive hide/show and switching panels', async () => {
    const groups = page.locator('.boxed-equation-group'); await expect(groups).toHaveCount(16); await groups.first().locator('summary').click();
    await expect(groups.first()).not.toHaveAttribute('open');
    await page.locator('.boxed-equation-list').evaluate(element => { element.scrollTop = 100; element.dispatchEvent(new Event('scroll')); });
    await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click(); await page.waitForTimeout(220);
    await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click(); await expect(groups.first()).not.toHaveAttribute('open');
    await expect.poll(() => page.locator('.boxed-equation-list').evaluate(element => element.scrollTop)).toBe(100);
    await page.getByRole('button', { name: '大纲', exact: true }).click(); await page.getByRole('button', { name: '变量表', exact: true }).click(); await expect(groups.first()).not.toHaveAttribute('open');
    return { folded: true, scroll: 100 };
  });
  await open('Undo');
  await check('Long repeated Undo restores exact sources without a white renderer', async () => {
    const edits = Array.from({ length: 30 }, (_, i) => 'sentinel ' + i + '\n\n' + '# Chapter\n\n**text**\n\n$$x+1$$\n\n'.repeat(i));
    for (const source of edits) await editor.locator('.cm-content').first().evaluate((element, source) => {
      const view = element.cmTile.root.view; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: source }, selection: { anchor: source.length }, userEvent: 'input.fixture' });
    }, source);
    await editor.locator('.cm-content').first().focus();
    for (const source of [...edits].reverse().slice(1).concat('sentinel')) { await page.keyboard.press(primary + '+z'); await expect.poll(raw).toBe(source); }
    await expect(editor.locator('.cm-editor').first()).toBeVisible(); return { undoSteps: edits.length, reproducedWhiteScreen: false };
  });
  await open('Resize');
  await check('Image and HTML expose every edge and corner, with ratio and Shift geometry saved in history', async () => {
    const results = [];
    for (const html of [false, true]) for (const direction of ['left', 'right', 'top', 'bottom', 'top-left', 'top-right', 'bottom-left', 'bottom-right']) {
      const wrap = editor.locator(html ? '.cm-html-attachment' : '.cm-image-wrap:not(.cm-html-attachment)');
      const media = wrap.locator(html ? ':scope > .cm-html-content' : ':scope > img');
      await expect.poll(() => media.evaluate(node => Math.round(node.getBoundingClientRect().height))).toBe(180);
      await wrap.hover(); const handle = wrap.locator('.cm-image-resize-' + direction); const box = await handle.boundingBox(); assert.ok(box);
      const before = await raw(), w = await media.evaluate(node => node.getBoundingClientRect().width);
      const x = box.x + box.width / 3, y = box.y + box.height / 3;
      const vertical = direction.includes('top') || direction.includes('bottom'), horizontal = direction.includes('left') || direction.includes('right');
      const shift = direction.includes('-'); if (shift) await page.keyboard.down('Shift');
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + (horizontal ? direction.includes('left') ? -40 : 40 : 0), y + (vertical ? direction.includes('top') ? -20 : 20 : 0), { steps: 4 });
      await page.mouse.up(); if (shift) await page.keyboard.up('Shift');
      await expect.poll(raw).not.toBe(before);
      const size = await media.evaluate(node => ({ width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height }));
      if (!shift) assert.ok(Math.abs(size.width / size.height - w / 180) < .025);
      results.push({ html, direction, shift, size });
      await editor.locator('.cm-content').first().focus(); await page.keyboard.press(primary + '+z'); await expect.poll(raw).toBe(before);
    }
    return results;
  });
  await open('Delete');
  await check('Delete current note command uses the existing confirmation and trash', async () => {
    await editor.locator('.cm-content').first().focus(); await command('删除当前笔记');
    await expect(page.getByRole('dialog')).toContainText('Delete.md');
    await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
    await expect.poll(async () => { try { await fs.stat(path.join(vault, 'Delete.md')); return true; } catch { return false; } }).toBe(false);
    return { deletedOnlyFixture: true };
  });
  assert.deepEqual(errors, []); await fs.writeFile(path.join(output, 'checks.json'), JSON.stringify({ checks, errors, scratch }, null, 2));
} finally {
  if (app) { await restoreClipboard(app).catch(() => {}); await app.close().catch(() => {}); }
  if (output !== scratch) await fs.rm(scratch, { recursive: true, force: true });
}
