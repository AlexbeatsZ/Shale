import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { saveClipboard, restoreClipboard, readClipboardText } from './support/electron-clipboard.mjs';

const [executablePath] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the signed application executable');
const temporary = path.join(os.tmpdir(), '.agents'); await fs.mkdir(temporary, { recursive: true });
const directory = await fs.mkdtemp(path.join(temporary, 'shale-feedback-'));
const vault = path.join(directory, 'vault'), profile = path.join(directory, 'profile');
const output = process.env.SHALE_FEEDBACK_OUTPUT;
await fs.mkdir(vault); await fs.mkdir(profile); if (output) await fs.mkdir(output, { recursive: true });
const source = '---\ntitle: 公式定位\n---\n\n# 公式定位\n\n' + '正文段落。\n\n'.repeat(100) + '$$\\boxed{x=42}$$\n\nend\n';
await fs.writeFile(path.join(vault, '公式定位.md'), source);
for (const name of ['A', 'B', 'C']) await fs.writeFile(path.join(vault, name + '.md'), '# ' + name + '\n\n正文。');
await fs.mkdir(path.join(vault, '连续文档'));
await fs.writeFile(path.join(vault, '连续文档', '.virtual-document.json'), JSON.stringify({ title: '连续文档', streams: [{ title: '正文', pattern: '\\.md$' }] }));
for (let index = 1; index <= 8; index++) await fs.writeFile(path.join(vault, '连续文档', `Chapter ${index}.md`), `# Chapter ${index}\n\n` + '章节正文。\n\n'.repeat(80) + `$$\\boxed{x=${index}}$$\n\nend`);

await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const checks = [], failures = [];
let app;
const check = async (name, run) => {
  try { const result = await run(); checks.push({ name, result }); console.log('PASS', name, JSON.stringify(result)); }
  catch (error) { failures.push({ name, error: String(error) }); console.error('FAIL', name, String(error)); }
};
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], cwd: directory, env, timeout: 120000 });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await saveClipboard(app);
  const settings = async ui => page.evaluate(async ui => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui }) });
    if (!response.ok) throw new Error(await response.text());
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
  }, ui);
  await settings({ theme: 'shale-dark', vimEnabled: true, vimInputMethod: false });
  const openFiles = async () => {
    await page.locator('.tab-add').focus();
    await page.keyboard.press((process.platform === 'darwin' ? 'Meta' : 'Control') + '+o');
  };
  await openFiles(); await page.locator('.palette-input').fill('公式定位');
  await page.getByRole('option', { name: /公式定位/ }).click();
  const editor = page.locator('.workspace .main-pane .cm-editor').first();
  await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
  await editor.locator('.cm-content').focus(); await page.keyboard.press('i');
  await expect(editor.locator('.cm-vim-panel')).toContainText('INSERT');
  if (!await page.locator('.dock-left').evaluate(element => element.classList.contains('is-open')))
    await page.getByRole('button', { name: '折叠/展开左侧边栏', exact: true }).click();
  await expect(page.locator('.dock-left')).toHaveClass(/is-open/);
  await check('Vim panel stays behind the floating sidebar', async () => {
    const result = await editor.locator('.cm-vim-panel').evaluate(panel => {
      const sidebar = document.querySelector('.dock-left'), rect = sidebar.getBoundingClientRect(), bar = panel.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, bar.y + bar.height / 2);
      return { sidebarOpen: sidebar.classList.contains('is-open'), sidebarOwnsHit: !!hit?.closest('.dock-left'), isolation: getComputedStyle(panel.closest('.cm-editor')).isolation };
    });
    assert.equal(result.sidebarOpen, true); assert.equal(result.sidebarOwnsHit, true);
    if (output) await page.screenshot({ path: path.join(output, 'vim-sidebar-layer.png'), animations: 'disabled' });
    return result;
  });
  await page.getByRole('button', { name: '折叠/展开左侧边栏', exact: true }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '变量表', exact: true }).click();
  const row = page.locator('.boxed-equation-entry').first(); await expect(row).toBeVisible();
  await check('Variable actions use the existing symbols', async () => {
    assert.equal(await row.locator('.boxed-equation-actions button').allTextContents().then(values => values.join('')), '');
    await expect(row.locator('.boxed-equation-actions svg')).toHaveCount(3);
  });
  for (const [label, mode] of [['实时预览', 'live'], ['阅读视图', 'reading'], ['源码模式', 'source']]) {
    await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
    await page.getByRole('button', { name: /— 切换视图/ }).click();
    await page.getByRole('menuitemcheckbox', { name: label, exact: true }).click();
    await editor.evaluate(element => { const view = element.querySelector('.cm-content').cmTile.root.view; view.scrollDOM.scrollTop = 0; });
    await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
    await row.getByRole('button', { name: '跳转', exact: true }).click();
    await check('Formula navigation in ' + mode, async () => {
      await expect.poll(() => editor.evaluate(element => {
        const view = element.querySelector('.cm-content').cmTile.root.view, from = view.state.doc.toString().indexOf('$$\\boxed'), rect = view.coordsAtPos(from), viewport = view.scrollDOM.getBoundingClientRect();
        return !!rect && rect.top >= viewport.top && rect.bottom <= viewport.bottom;
      }), { timeout: 8000 }).toBe(true);
      return editor.evaluate(element => { const view = element.querySelector('.cm-content').cmTile.root.view; return { selection: view.state.selection.main.from, scroll: view.scrollDOM.scrollTop }; });
    });
  }
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  await page.getByRole('button', { name: /— 切换视图/ }).click();
  await page.getByRole('menuitemcheckbox', { name: '实时预览', exact: true }).click();
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  await editor.evaluate(element => { const view = element.querySelector('.cm-content').cmTile.root.view; view.dispatch({ changes: { from: view.state.doc.toString().indexOf('# 公式定位'), insert: '修订后的正文。\n\n' }, userEvent: 'input.type' }); view.scrollDOM.scrollTop = 0; });
  await row.getByRole('button', { name: '跳转', exact: true }).click();
  await check('Formula navigation after a real editor change', async () => {
    assert.ok(!(await page.locator('.toast').allTextContents()).some(text => text.includes('来源文档已改变')));
    await expect.poll(() => editor.locator('.cm-scroller').evaluate(element => element.scrollTop)).toBeGreaterThan(500);
  });
  await row.getByRole('button', { name: '显式引用', exact: true }).click();
  await expect.poll(() => readClipboardText(app)).toMatch(/^!\[\[\^eq-/);
  for (const theme of ['dark', 'light', 'dark']) {
    await settings({ theme: 'shale-' + theme });
    await row.getByRole('button', { name: '隐式引用', exact: true }).click();
    const toast = page.locator('.toast').last(); await expect(toast).toBeVisible();
    await check('Operation feedback follows ' + theme + ' theme', async () => {
      const colors = await toast.evaluate(element => {
        const style = getComputedStyle(element); return { background: style.backgroundColor, text: style.color };
      });
      const rgb = colors.background.match(/\d+/g).map(Number);
      assert.equal(rgb.every(value => value < 128), theme === 'dark');
      assert.notEqual(colors.text, colors.background);
      if (output) await page.screenshot({ path: path.join(output, `feedback-${theme}.png`), animations: 'disabled' });
      return colors;
    });
  }
  // Exercise the same attachment path that reports image insertion feedback.
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  await editor.locator('.cm-content').focus();
  if (await editor.getAttribute('data-vim-mode') === 'normal') await page.keyboard.press('i');
  await editor.locator('.cm-content').evaluate(element => {
    const data = new DataTransfer();
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII='), char => char.charCodeAt(0));
    data.items.add(new File([bytes], 'feedback.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await check('Actual image insertion feedback is dark', async () => {
    const toast = page.locator('.toast'); await expect(toast).toContainText('已插入');
    const background = await toast.evaluate(element => getComputedStyle(element).backgroundColor);
    assert.ok(background.match(/\d+/g).map(Number).every(value => value < 128));
    if (output) await page.screenshot({ path: path.join(output, 'image-insertion-dark.png'), animations: 'disabled' });
    return { background };
  });
  await page.keyboard.press('Escape');
  await openFiles(); await page.locator('.palette-input').fill('连续文档');
  await page.getByRole('option', { name: /连续文档/ }).click();
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  const last = page.locator('.boxed-equation-entry').last(); await expect(page.locator('.boxed-equation-entry')).toHaveCount(8);
  await check('Continuous document navigates to an unmounted chapter', async () => {
    await last.getByRole('button', { name: '跳转', exact: true }).click();
    const target = page.locator('[data-virtual-source="连续文档/Chapter 8.md"] .cm-editor');
    await expect(target).toBeVisible();
    await expect.poll(() => target.evaluate(element => {
      const view = element.querySelector('.cm-content').cmTile.root.view;
      const rect = view.coordsAtPos(view.state.doc.toString().indexOf('$$\\boxed'));
      const viewport = element.closest('.virtual-document-scroll').getBoundingClientRect();
      return !!rect && rect.top >= viewport.top && rect.bottom <= viewport.bottom;
    }), { timeout: 10000 }).toBe(true);
    if (output) await page.screenshot({ path: path.join(output, 'continuous-formula-target.png'), animations: 'disabled' });
  });
  // Check the final native tab geometry and actual mouse drop consumers.
  for (const name of ['A', 'B', 'C']) {
    await openFiles(); await page.locator('.palette-input').fill(name);
    await page.getByRole('option', { name: `${name} ${name}.md`, exact: true }).click();
  }
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  const gap = () => page.locator('.tab-bar').evaluate(bar => {
    const units = [...bar.querySelector('.tab-scroll').children].filter(element => element.hasAttribute('data-tab-unit'));
    const last = units.at(-1).getBoundingClientRect(), plus = bar.querySelector('.tab-add').getBoundingClientRect();
    return { horizontal: plus.left - last.right, vertical: (plus.top + plus.bottom - last.top - last.bottom) / 2 };
  });
  await check('Native plus stays adjacent and centered', async () => {
    const result = await gap(); assert.equal(result.horizontal, 2); assert.ok(Math.abs(result.vertical) <= 1); return result;
  });
  await check('Native mouse drop at the end reorders and clears the gap', async () => {
    const source = await page.locator('.tab[data-tab-path="A.md"]').boundingBox();
    const over = await page.locator('.tab[data-tab-path="B.md"]').boundingBox();
    await page.mouse.move(source.x + 30, source.y + source.height / 2); await page.mouse.down();
    await page.mouse.move(over.x + 30, over.y + over.height / 2, { steps: 10 });
    await expect(page.locator('.tab-drop-end')).toHaveCount(1);
    const end = await page.locator('.tab-drop-end').boundingBox(); assert.ok(end.height > 0);
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 }); await page.mouse.up();
    await expect(page.locator('.tab-scroll > [data-tab-unit]').last()).toHaveAttribute('data-tab-path', 'A.md');
    await expect(page.locator('.tab-drop-end')).toHaveCount(0); assert.equal((await gap()).horizontal, 2);
  });
  await check('Native pane drop retains its source and clears drag state', async () => {
    const source = await page.locator('.tab[data-tab-path="A.md"]').boundingBox();
    const target = await page.locator('.workspace .editor-area').boundingBox();
    await page.mouse.move(source.x + 30, source.y + source.height / 2); await page.mouse.down();
    await page.mouse.move(target.x + target.width * .65, target.y + target.height * .4, { steps: 12 }); await page.mouse.up();
    await expect(page.locator('.split-pane [data-document-id="A.md"]')).toBeVisible();
    await expect(page.locator('.tab-drop-end')).toHaveCount(0); await expect(page.locator('.tab-scroll')).not.toHaveClass(/is-dragging/);
    assert.equal((await gap()).horizontal, 2);
    if (output) await page.screenshot({ path: path.join(output, 'tab-drag-complete.png'), animations: 'disabled' });
  });
  if (output) await fs.writeFile(path.join(output, 'checks.json'), JSON.stringify({ checks, failures }, null, 2));
  assert.deepEqual(failures, []);
} finally {
  if (app) { await restoreClipboard(app); await app.close(); }
  await fs.rm(directory, { recursive: true, force: true });
}
