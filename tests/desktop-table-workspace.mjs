import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { makePdfFixture } from './browser/fixtures/pdf.ts';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const directory = await fs.mkdtemp(path.join(base, 'shale-table-workspace-'));
const vault = path.join(directory, 'vault'), profile = path.join(directory, 'profile');
await fs.mkdir(vault); await fs.mkdir(profile);
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const source = 'Before\n\n| A | B | C |\n| --- | --- | --- |\n| one | two | three |\n| four | five | six |\n\nAfter';
await fs.writeFile(path.join(vault, 'Table.md'), source);
await fs.writeFile(path.join(vault, 'Side.md'), 'Side document');
await fs.writeFile(path.join(vault, 'Replacement.md'), 'Another document');
await fs.writeFile(path.join(vault, 'First.pdf'), makePdfFixture({ pages: 2 }));
await fs.writeFile(path.join(vault, 'Second.pdf'), makePdfFixture({ pages: 3 }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
let app;
try {
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: [
    '--user-data-dir=' + profile, '--use-mock-keychain',
  ], env, cwd: directory, timeout: 120000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await page.bringToFront();
  const tab = file => page.locator('.tab-bar [data-tab-path="' + file + '"]');
  const groupFor = file => page.locator('.tab-bar .tab-split-group').filter({ has: page.locator('[data-tab-path="' + file + '"]') });
  const openSide = file => page.evaluate(file => window.app.workspace.getLeaf('split').openFile(window.app.vault.getAbstractFileByPath(file)), file);
  await page.keyboard.press(primary + '+o');
  await page.locator('.palette-input').fill('Table');
  await page.keyboard.press('Enter');
  const cell = page.locator('.main-pane .cm-table tbody td');
  await expect(cell.locator('.cm-table-cell-content')).toHaveText(['one', 'two', 'three', 'four', 'five', 'six']);
  const first = await cell.first().locator('.cm-table-cell-content').boundingBox();
  const end = await cell.nth(4).locator('.cm-table-cell-content').boundingBox();
  await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.main-pane .cm-cell-selected .cm-table-cell-content')).toHaveText(['one', 'two', 'four', 'five']);
  await cell.nth(4).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: '清空选中的单元格' })).toBeVisible();
  await page.keyboard.press('Escape');
  await cell.first().click();
  const draft = cell.first().locator('[contenteditable="true"]');
  await expect(draft).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await draft.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '删除列' }).click();
  await expect(cell.locator('.cm-table-cell-content')).toHaveText(['two', 'three', 'five', 'six']);
  const inside = await page.locator('.main-pane .cm-table-frame').evaluate(frame => {
    const table = frame.querySelector('table').getBoundingClientRect();
    return [...frame.querySelectorAll('.cm-row-handle,.cm-table-addcol,.cm-table-addrow,.cm-table-after')].every(control => {
      const bounds = control.getBoundingClientRect();
      return bounds.left >= table.left - 1 && bounds.right <= table.right + 1;
    });
  });
  expect(inside).toBe(true);
  await cell.nth(2).click({ button: 'right' });
  await page.getByRole('menuitem', { name: '删除行' }).click();
  await expect(cell.locator('.cm-table-cell-content')).toHaveText(['two', 'three']);
  await page.locator('.main-pane .cm-editor > .cm-scroller > .cm-content').first().focus();
  await page.keyboard.press(primary + '+z');
  await expect(cell.locator('.cm-table-cell-content')).toHaveText(['two', 'three', 'five', 'six']);

  const vim = enabled => page.evaluate(async enabled => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault },
      body: JSON.stringify({ ui: { vimEnabled: enabled, vimInputMethod: false } }) });
    if (!response.ok) throw new Error(await response.text());
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
  }, enabled);
  await vim(true);
  const editor = page.locator('.main-pane .cm-editor[data-vim-mode]');
  await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
  await cell.first().click();
  await expect(draft).toBeFocused();
  await expect(cell.first().locator('.cm-editor[data-vim-mode]')).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.keyboard.press('Escape');
  await expect(cell.first().locator('.cm-table-cell-content')).toHaveText('two!');
  await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
  await expect(editor.locator(':scope > .cm-scroller > .cm-content')).toBeFocused();
  await vim(false);

  await tab('Table.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '向右分屏' }).click();
  await expect(page.locator('.split-pane .workspace-launcher')).toBeVisible();
  await openSide('Side.md');
  await expect(page.locator('.split-pane [data-document-id="Side.md"]')).toBeVisible();
  await page.getByRole('button', { name: '新建中央标签页' }).click();
  const home = page.locator('.tab-bar .tab.active[data-tab-path^="home://"]');
  await home.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '向下分屏' }).click();
  await expect(page.locator('.split-pane .workspace-launcher')).toBeVisible();
  await openSide('Replacement.md');
  const groups = page.locator('.tab-bar .tab-split-group');
  await expect(groups).toHaveCount(2);
  await expect(groupFor('Replacement.md')).toHaveClass(/is-down/);
  await tab('Side.md').click();
  await expect(page.locator('.split-pane [data-document-id="Side.md"]')).toBeVisible();
  await expect(groupFor('Replacement.md')).toHaveClass(/is-parked/);
  await expect.poll(() => page.evaluate(async () => {
    const response = await fetch('/api/uistate/');
    const state = await response.json();
    return state.parkedSplits?.some(group => group.side === 'Replacement.md') ?? false;
  })).toBe(true);
  await page.reload();
  await expect(groups).toHaveCount(2, { timeout: 30000 });
  await tab('Replacement.md').click();
  await expect(page.locator('.split-pane [data-document-id="Replacement.md"]')).toBeVisible();
  await expect(groupFor('Side.md')).toHaveClass(/is-parked/);
  await page.getByRole('button', { name: '新建中央标签页' }).click();
  await page.keyboard.press(primary + '+o');
  await page.locator('.palette-input').fill('First.pdf');
  await page.keyboard.press('Enter');
  await expect(page.locator('.main-pane [data-pdf-path="First.pdf"] canvas').first()).toBeVisible();
  await openSide('Second.pdf');
  await expect(page.locator('.split-pane [data-pdf-path="Second.pdf"] canvas').first()).toBeVisible();
  await expect(page.locator('.main-pane [data-pdf-path="First.pdf"] canvas').first()).toBeVisible();
  await expect(groups).toHaveCount(3);
  console.log('PASS packaged table range, structural menu, draft, undo, Vim cell Escape, split groups across reload and two visible PDF readers');
} finally {
  await app?.close();
  await fs.rm(directory, { recursive: true, force: true });
}
