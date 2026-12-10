import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const [executablePath] = process.argv.slice(2);
// Windows requires a visible native compositor for screenshots and physical focus.
const background = process.platform === 'darwin';
if (!executablePath) throw new Error('Pass the signed application executable');
const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const directory = await fs.mkdtemp(path.join(base, 'shale-material-native-'));
const profile = path.join(directory, 'profile'), vault = path.join(directory, '预览工作区');
await fs.mkdir(profile); await fs.mkdir(vault);
await fs.writeFile(path.join(vault, '研究笔记.md'), '# 研究笔记\n\n从波函数出发，理解分子的结构与性质。\n\n## 变分原理\n\n记录观察、整理证据。');
const tableSource = '[| Measurement]\n| Head | Other |\n| :--- | ---: |\n| value | untouched |\n\nTail';
await fs.writeFile(path.join(vault, 'Table.md'), tableSource);
await fs.writeFile(path.join(vault, 'Styles.md'), '- item\n\nTail');
await fs.mkdir(path.join(vault, '.shale'));
await fs.writeFile(path.join(vault, '.shale', 'writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const output = process.env.SHALE_MATERIAL_OUTPUT;
if (output) await fs.mkdir(output, { recursive: true });
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(background ? ['--shale-test-background'] : [])], cwd: directory, env, timeout: 120000 });
  const page = await app.firstWindow();
  if (!background) await page.bringToFront();
  const launcher = page.locator('.workspace-launcher');
  await expect(launcher).toBeVisible({ timeout: 60000 });
  await expect(launcher).not.toContainText(/让想法|在这里生长|记下灵感|从一页新的笔记开始/);
  const launchActions = launcher.locator('.launch-actions > button');
  await expect(launchActions).toHaveCount(4);
  const setTheme = async theme => {
    await page.evaluate(theme => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { theme: `shale-${theme}` } } })), theme);
    await expect(page.locator('body')).toHaveClass(new RegExp(`theme-${theme}`));
  };
  for (const theme of ['dark', 'light']) {
    await setTheme(theme);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const actions = await launchActions.evaluateAll(buttons => buttons.map(button => {
        const { x, right, width, height } = button.getBoundingClientRect();
        const style = getComputedStyle(button);
        return { x, right, width, height, color: style.backgroundColor, radius: style.borderRadius };
      }));
      const first = actions[0];
      assert.ok(actions.every(action => action.x >= 0 && action.right <= width && action.height >= (width < 768 ? 48 : 44)));
      for (const action of actions) {
        assert.equal(action.height, first.height);
        assert.equal(action.color, first.color);
        assert.equal(action.radius, first.radius);
        assert.ok(Math.abs(action.width - first.width) < 1);
      }
      if (output && width !== 320) await page.screenshot({ path: path.join(output, `native-home-${theme}-${width}.png`), animations: 'disabled', clip: await launcher.boundingBox() ?? undefined });
    }
  }
  await page.setViewportSize({ width: 1280, height: 860 });
  const native = await page.evaluate(() => window.shaleDesktop.themeColors());
  assert.match(native.seed ?? '', /^#[\da-f]{6}$/i);
  assert.equal(native.label, '系统强调色');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const settings = page.locator('.settings-modal');
  await expect(settings).toHaveCSS('border-radius', '28px');
  await settings.getByRole('searchbox', { name: '搜索设置' }).fill('附件的默认位置');
  await settings.locator('.settings-search-result').filter({ hasText: '附件的默认位置' }).click();
  await expect(settings.locator('[data-setting-name="附件的默认位置"]')).toBeVisible();
  await settings.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click();
  await expect(settings.getByRole('combobox', { name: '基础颜色', exact: true }).locator('option')).toHaveText(['浅色', '深色', '跟随系统']);
  await settings.getByRole('combobox', { name: '颜色来源', exact: true }).selectOption('system');
  await expect(settings).toContainText('系统强调色');
  await expect(page.locator('#shale-dynamic-theme')).toHaveCount(1);
  const before = await settings.locator('.settings-content').evaluate(el => getComputedStyle(el).backgroundColor);
  // Presets belong to the custom source (progressive disclosure).
  await settings.getByRole('combobox', { name: '颜色来源', exact: true }).selectOption('custom');
  await settings.getByRole('button', { name: '使用主题色 #7855a4', exact: true }).click();
  await expect.poll(() => settings.locator('.settings-content').evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(before);
  await page.evaluate(() => document.fonts.ready);
  if (output) await page.screenshot({ path: path.join(output, 'native-custom-theme.png'), animations: 'disabled' });
  await settings.getByRole('combobox', { name: '颜色来源', exact: true }).selectOption('default');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(settings).toHaveClass(/settings-mobile/);
  await settings.getByRole('button', { name: '返回设置分类' }).click();
  await settings.getByRole('button', { name: '界面', exact: true }).click();
  await expect(settings.locator('.settings-nav')).toBeHidden();
  await expect(settings.getByRole('checkbox', { name: '显示左侧栏', exact: true })).toBeVisible();
  if (output) await page.screenshot({ path: path.join(output, 'native-phone-interface.png'), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(settings.locator('.settings-nav')).toBeVisible();
  await page.keyboard.press('Escape'); await expect(settings).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 860 });
  const currentLauncher = page.locator('.workspace .workspace-launcher:visible');
  const newTab = page.getByRole('button', { name: '新建中央标签页', exact: true });
  await currentLauncher.getByRole('button', { name: '打开关系图谱', exact: true }).click();
  await expect(page.getByRole('tab', { name: /关系图谱/ })).toHaveAttribute('aria-selected', 'true');
  await newTab.click();
  await currentLauncher.getByRole('button', { name: '打开网页浏览器', exact: true }).click();
  await expect(page.locator('.workspace .main-pane').getByRole('textbox', { name: '网页地址' })).toBeVisible();
  await newTab.click();
  await currentLauncher.getByRole('button', { name: /打开文件/ }).click();
  await page.locator('.palette-input').fill('研究笔记');
  await page.getByRole('option', { name: /研究笔记/ }).click();
  await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('波函数');
  await newTab.click();
  await currentLauncher.getByRole('button', { name: /新建笔记/ }).click();
  await expect.poll(() => fs.stat(path.join(vault, 'Untitled.md')).then(stat => stat.isFile(), () => false)).toBe(true);
  const command = async title => {
    await page.keyboard.press(primary + '+p');
    await page.locator('.palette-input').fill(title);
    await page.keyboard.press('Enter');
    await expect(page.locator('.palette-backdrop:not([aria-hidden="true"])')).toHaveCount(0);
  };
  const openFile = async filename => {
    await page.locator('.tab-add').focus(); await page.keyboard.press(primary + '+o');
    await page.locator('.palette-input').fill(filename.replace(/\.md$/i, ''));
    await page.getByRole('option').filter({ hasText: filename }).click();
    const document = page.locator(`.workspace .main-pane [data-document-id="${filename}"]`).first();
    await expect(document.locator('.cm-content').first()).toBeVisible(); return document;
  };
  await setTheme('dark');
  await command('重建搜索索引');
  const toast = page.locator('.toast:not([aria-hidden="true"])');
  await expect(toast).toHaveText('搜索索引已重建');
  const inverse = await toast.evaluate(element => {
    const actual = getComputedStyle(element), reference = document.createElement('span');
    reference.style.cssText = 'background:var(--md-sys-color-inverse-surface);color:var(--md-sys-color-inverse-on-surface)';
    element.append(reference); const expected = getComputedStyle(reference);
    const value = { background: actual.backgroundColor, color: actual.color, expectedBackground: expected.backgroundColor, expectedColor: expected.color };
    reference.remove(); return value;
  });
  assert.equal(inverse.background, inverse.expectedBackground); assert.equal(inverse.color, inverse.expectedColor);
  console.log('PASS packaged settings row search, follow-system option and inverse snackbar', JSON.stringify(inverse));
  const tableDocument = await openFile('Table.md');
  for (const [axis, expectedRows, expectedColumns] of [['row', 2, 2], ['column', 2, 3]]) {
    const cell = tableDocument.locator('tbody td').first(); await cell.click();
    const draft = cell.locator('.cm-content[contenteditable="true"]'); await expect(draft).toBeFocused();
    await draft.press(primary + '+a'); await page.keyboard.insertText('changed-' + axis);
    const add = tableDocument.locator(axis === 'row' ? '.cm-table-addrow' : '.cm-table-addcol'); await add.hover(); await add.click();
    await expect(tableDocument.locator('.cm-table tbody tr')).toHaveCount(expectedRows);
    await expect(tableDocument.locator('.cm-table thead th')).toHaveCount(expectedColumns);
    await expect(tableDocument.locator('tbody td').first()).toContainText('changed-' + axis);
    await page.keyboard.press(primary + '+s');
    await expect.poll(() => fs.readFile(path.join(vault, 'Table.md'), 'utf8')).toContain('changed-' + axis);
  }
  const savedTable = await fs.readFile(path.join(vault, 'Table.md'), 'utf8');
  assert.ok(savedTable.includes('[| Measurement]') && savedTable.includes('untouched') && savedTable.includes('Tail'));
  console.log('PASS packaged one-click table row and column with an active draft and disk save');
  const styles = await openFile('Styles.md');
  const focusLine = async () => { await styles.locator('.cm-content').first().focus(); await page.keyboard.press(primary + '+Home'); };
  for (const [title, expected] of [['设为 2 级标题', '## item\n\nTail'], ['切换有序列表', '1. item\n\nTail'], ['切换无序列表', '- item\n\nTail']]) {
    await focusLine(); await command(title); await page.keyboard.press(primary + '+s');
    await expect.poll(() => fs.readFile(path.join(vault, 'Styles.md'), 'utf8')).toBe(expected);
  }
  console.log('PASS packaged heading/list commands replace the current style through the real palette and disk save');
  if (output) await page.screenshot({ path: path.join(output, 'native-editor-actions.png'), animations: 'disabled' });
  assert.deepEqual(await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; return { visible: window.isVisible(), focused: window.isFocused() }; }), { visible: !background, focused: !background });
  await Promise.all([app.waitForEvent('close', { timeout: 25000 }), app.evaluate(({ app }) => { setImmediate(() => app.quit()); })]);
  app = undefined;
  console.log('Packaged Material: launcher actions, system accent, dynamic theme, phone settings, inverse snackbar, table edits, heading/list commands, native window visibility and normal quit passed');
} finally {
  if (app) await app.close();
  await fs.rm(directory, { recursive: true, force: true });
}
