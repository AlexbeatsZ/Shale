import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { saveClipboard, restoreClipboard, readClipboardText } from './support/electron-clipboard.mjs';

const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const directory = await fs.mkdtemp(path.join(base, 'shale-source-navigation-'));
const vault = path.join(directory, 'vault'), profile = path.join(directory, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true }); await fs.mkdir(profile);
const fixtures = {
  Math: 'Above abc\n$$\nx+1\n$$ ^eq-example\n\nBelow xyz',
  Mermaid: 'Above abc\n```mermaid\ngraph TD\nA-->B\n```\n\nBelow xyz',
  Html: 'Above abc\n<div>Rendered</div>\n\nBelow xyz',
  Ids: 'Above abc\n\nContent ^eq-example\n\nBelow xyz',
  Heading: 'Above abc\n\n## Heading words\n\nBelow xyz',
};
for (const [name, source] of Object.entries(fixtures)) await fs.writeFile(path.join(vault, name + '.md'), source);
await fs.writeFile(path.join(vault, '.shale/writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
const [executablePath] = process.argv.slice(2), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app, page, editor; const checks = [];
const check = async (name, run) => { const result = await run(); checks.push({ name, result }); console.log('PASS', name, JSON.stringify(result)); };
const launch = () => electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain',
  ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], cwd: directory, env, timeout: 120000 });
const quit = async () => { await Promise.all([app.waitForEvent('close', { timeout: 25000 }), app.evaluate(({ app }) => { setImmediate(() => app.quit()); })]); app = undefined; };
const settings = ui => page.evaluate(async ui => {
  const identity = await (await fetch('/api/vault-identity')).json();
  const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui }) });
  if (!response.ok) throw new Error(await response.text());
  window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
}, ui);
const open = async name => {
  await page.locator('.tab-add').focus(); await page.keyboard.press(primary + '+o');
  await page.locator('.palette-input').fill(name);
  await page.getByRole('option', { name: `${name} ${name}.md`, exact: true }).click();
  editor = page.locator(`.workspace .main-pane [data-document-id="${name}.md"]`).first();
  await expect(editor.locator('.cm-content').first()).toBeVisible();
};
const cursor = async (from, to = from) => {
  await editor.locator('.cm-content').first().evaluate((element, { from, to }) => {
    const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true }); view.focus();
  }, { from, to });
};
const state = () => editor.locator('.cm-content').first().evaluate(element => {
  const view = element.cmTile.root.view, range = view.state.selection.main, line = view.state.doc.lineAt(range.head);
  return { line: line.number, head: range.head, source: view.state.doc.toString(), selected: view.state.sliceDoc(range.from, range.to), dom: window.getSelection()?.toString() };
});
try {
  app = await launch(); page = await app.firstWindow(); await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 }); await saveClipboard(app);
  await settings({ theme: 'shale-dark', vimEnabled: false, vimInputMethod: false });
  for (const [name, rendered] of [['Math', '.cm-math-rendered:not(.cm-math-edit-preview)'], ['Mermaid', '.cm-mermaid'], ['Html', '.cm-html-block']]) {
    await open(name); await cursor(3);
    await check(`${name} down/up and Shift enter source`, async () => {
      await page.keyboard.press('ArrowDown'); assert.equal((await state()).line, 2);
      await expect(editor.locator(rendered)).toHaveCount(0);
      const source = fixtures[name], below = source.indexOf('\n\nBelow') + 1;
      await cursor(below); await page.keyboard.press('ArrowUp');
      assert.equal((await state()).line, source.slice(0, below - 1).split('\n').length);
      await cursor(3); await page.keyboard.press('Shift+ArrowDown');
      const selected = await state(); assert.equal(selected.line, 2); assert.equal(selected.dom, selected.selected);
      assert.equal(selected.source, source); return { line: selected.line, selection: selected.selected };
    });
  }
  await open('Heading');
  await check('heading text selection and Shift retain the same hashes as a caret', async () => {
    const start = fixtures.Heading.indexOf('Heading');
    for (const [from, to] of [[start, start], [start, start + 7], [start + 7, start], [0, start + 7]]) {
      await cursor(from, to); await expect(editor.locator('.cm-formatting-header')).toHaveText('## ');
      const selected = fixtures.Heading.slice(Math.min(from, to), Math.max(from, to));
      assert.equal((await state()).selected, selected);
      if (from !== to) {
        // Cross-line DOM selection may include the H2 gutter label. The native
        // clipboard must still contain only the selected Markdown source.
        await page.keyboard.press(primary + '+c');
        await expect.poll(() => readClipboardText(app)).toBe(selected);
      }
    }
    await cursor(start + 1); await page.keyboard.press('Shift+ArrowRight');
    await expect(editor.locator('.cm-formatting-header')).toHaveText('## ');
    assert.equal((await state()).selected, 'e'); assert.equal((await state()).dom, 'e');
    assert.equal((await state()).source, fixtures.Heading);
    await page.screenshot({ path: path.join(directory, 'native-heading-selection.png') });
    return { selected: (await state()).selected, source: (await state()).source };
  });
  await open('Ids');
  await check('visible block ID supports partial native selection and system clipboard', async () => {
    await expect(editor.locator('.cm-blockid')).toHaveText('^eq-example');
    const from = fixtures.Ids.indexOf('^'); await cursor(from); await page.keyboard.press('Shift+ArrowRight');
    assert.equal((await state()).dom, '^'); await expect(editor.locator('.cm-blockid')).toHaveText('^eq-example');
    await cursor(from, from + '^eq-example'.length); await page.keyboard.press(primary + '+c');
    await expect.poll(() => readClipboardText(app)).toBe('^eq-example');
    return { selected: (await state()).selected, copied: await readClipboardText(app) };
  });
  await check('block ID edit, native undo and save preserve exact source', async () => {
    const from = fixtures.Ids.indexOf('example'); await cursor(from, from + 'example'.length);
    await page.keyboard.type('changed'); await page.keyboard.press(primary + '+s');
    await expect.poll(() => fs.readFile(path.join(vault, 'Ids.md'), 'utf8')).toBe(fixtures.Ids.replace('example', 'changed'));
    await page.keyboard.press(primary + '+z'); await page.keyboard.press(primary + '+s');
    await expect.poll(() => fs.readFile(path.join(vault, 'Ids.md'), 'utf8')).toBe(fixtures.Ids);
    return { source: (await state()).source };
  });
  await check('reading hides block IDs; live preview restores them', async () => {
    if (await page.locator('.dock-right').evaluate(element => element.classList.contains('is-open')))
      await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
    await page.getByRole('button', { name: /— 切换视图/ }).click();
    await page.getByRole('menuitemcheckbox', { name: '阅读视图', exact: true }).click();
    await expect(editor.locator('.cm-content').first()).not.toContainText('^eq-example');
    await page.getByRole('button', { name: /— 切换视图/ }).click();
    await page.getByRole('menuitemcheckbox', { name: '实时预览', exact: true }).click();
    await expect(editor.locator('.cm-blockid')).toHaveText('^eq-example'); return true;
  });
  await settings({ vimEnabled: true, vimInputMethod: false }); await open('Math');
  await expect(editor.locator('.cm-editor').first()).toHaveAttribute('data-vim-mode', 'normal');
  await check('Vim counted motions and Visual selection share source navigation', async () => {
    await cursor(3); await page.keyboard.type('2j'); assert.equal((await state()).line, 3);
    await cursor(3); await page.keyboard.type('gj'); assert.equal((await state()).line, 2);
    await cursor(3); await page.keyboard.press('v'); await page.keyboard.press('j');
    assert.ok((await state()).selected.length); await expect(editor.locator('.cm-tex-delimiter')).toHaveCount(2);
    await page.keyboard.press('Escape'); assert.equal((await state()).source, fixtures.Math); return true;
  });
  await settings({ vimEnabled: false }); await open('Ids'); await cursor(fixtures.Ids.indexOf('^'), fixtures.Ids.indexOf('^') + 3);
  await page.screenshot({ path: path.join(directory, 'native-source-selection.png') });
  await restoreClipboard(app); await quit();
  app = await launch(); page = await app.firstWindow();
  await expect(page.locator('.tab-add')).toBeVisible({ timeout: 60000 });
  await open('Ids');
  await check('restart reopens the saved source and visible ID', async () => {
    await expect(editor.locator('.cm-blockid')).toHaveText('^eq-example');
    assert.equal((await state()).source, fixtures.Ids); return true;
  });
  await page.evaluate(async () => window.app.workspace.getLeaf('split').openFile(window.app.vault.getAbstractFileByPath('Math.md')));
  for (const side of ['left', 'right']) if (await page.locator(`.dock-${side}`).evaluate(dock => dock.classList.contains('is-open')))
    await page.getByRole('button', { name: `折叠/展开${side === 'left' ? '左' : '右'}侧边栏`, exact: true }).click();
  for (const theme of ['shale-dark', 'shale-light']) {
    await settings({ theme });
    for (const [pane, file] of [['main', 'Ids.md'], ['split', 'Math.md']]) await check(`${theme}: only ${pane} concrete tab is highlighted`, async () => {
      await page.locator(`.workspace .${pane}-pane .cm-content:visible`).first().click();
      await page.mouse.move(1250, 850);
      await expect(page.locator('.tab.active')).toHaveCount(1);
      await expect(page.locator('.tab.active')).toHaveAttribute('data-tab-path', file);
      await expect(page.locator('.tab.active')).toHaveAttribute('aria-selected', 'true');
      const colors = await page.locator('.tab-split-group:not(.is-parked)').evaluate(group => ({
        shell: getComputedStyle(group).backgroundColor, shadow: getComputedStyle(group).boxShadow,
        active: getComputedStyle(group.querySelector('.tab.active')).backgroundColor,
        other: getComputedStyle(group.querySelector('.tab:not(.active)')).backgroundColor,
      }));
      assert.equal(colors.shell, 'rgba(0, 0, 0, 0)'); assert.equal(colors.shadow, 'none'); assert.notEqual(colors.active, colors.other);
      await page.locator('.tab-bar').screenshot({ path: path.join(directory, `${theme}-${pane}-focused.png`) });
      return colors;
    });
  }
  console.log('EVIDENCE', directory);
} finally {
  await fs.writeFile(path.join(directory, 'results.json'), JSON.stringify({ platform: process.platform, executablePath, checks }, null, 2));
  if (app) { await restoreClipboard(app).catch(() => {}); await quit().catch(() => {}); }
}
