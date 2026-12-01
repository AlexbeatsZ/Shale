import { expect, test } from './test';
import type { Page } from '@playwright/test';

/** PRD 1.88: Tab by source context, and the Vault indented-code switch. */
async function reset(page: Page, source: string, caret: number) {
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(caret => { window.renderHarness.cursor(0, caret); window.renderHarness.focus(0); }, caret);
}
const source = (page: Page) => page.evaluate(() => window.renderHarness.source(0));
const selection = (page: Page) => page.evaluate(() => {
  const view = window.renderHarness.view(0)!, { from, to } = view.state.selection.main;
  return { from, to, text: view.state.sliceDoc(from, to) };
});
const focusInEditor = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[data-slot="0"] .cm-editor'));

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
});
test.afterEach(async ({ page }) => { await page.evaluate(() => window.renderHarness.markdownSyntax({ indentedCode: true })); });

test('markdown tab: paragraph, heading and first list item stay unchanged and keep focus', async ({ page }) => {
  for (const [text, caret] of [['para\n\nhello world', 6], ['## heading', 5], ['- first\n- second', 3]] as const) {
    await reset(page, text, caret);
    await page.keyboard.press('Tab');
    expect(await source(page)).toBe(text);
    expect(await focusInEditor(page)).toBe(true);
  }
  await reset(page, 'hello world', 5);
  await page.keyboard.press('Tab');
  expect(await source(page)).toBe('hello     world');
});

test('markdown tab: list items need a previous sibling; Shift+Tab lifts nested items', async ({ page }) => {
  await reset(page, '- a\n- b\n    - c\n- d', 7);
  await page.keyboard.press('Tab');
  expect(await source(page)).toBe('- a\n    - b\n        - c\n- d');
  await page.keyboard.press('Shift+Tab');
  expect(await source(page)).toBe('- a\n- b\n    - c\n- d');
  await page.keyboard.press('Shift+Tab');
  expect(await source(page)).toBe('- a\n- b\n    - c\n- d');
  expect(await focusInEditor(page)).toBe(true);
  expect(await page.evaluate(() => window.renderHarness.source(1))).toBe('- a\n- b\n    - c\n- d');
});

test('markdown tab: table source moves between cells and appends a row', async ({ page }, info) => {
  const table = '| h1 | h2 |\n| --- | --- |\n| c1 | c2 |';
  await reset(page, table, table.indexOf('h1'));
  await page.evaluate(() => window.renderHarness.mode(0, 'source'));
  await page.evaluate(caret => { window.renderHarness.cursor(0, caret); window.renderHarness.focus(0); }, table.indexOf('h1'));
  await page.keyboard.press('Tab');
  expect((await selection(page)).text).toBe('h2');
  await page.keyboard.press('Tab');
  expect((await selection(page)).text).toBe('c1');
  await page.keyboard.press('Shift+Tab');
  expect((await selection(page)).text).toBe('h2');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  expect(await source(page)).toBe(table + '\n|   |   |');
  await page.keyboard.insertText('new');
  await expect.poll(() => source(page)).toBe(table + '\n| new  |   |');
  expect(await focusInEditor(page)).toBe(true);
  await page.screenshot({ path: info.outputPath('table-tab-source.png') });
});

test('markdown tab: live table cells move with Tab and append a row', async ({ page }, info) => {
  const table = 'Intro\n\n| h1 | h2 |\n| --- | --- |\n| c1 | c2 |\n\nTail';
  await reset(page, table, table.length);
  const cells = page.locator('[data-slot="0"] table.cm-table');
  const active = () => page.evaluate(() => {
    const cell = document.activeElement?.closest<HTMLTableCellElement>('[data-slot="0"] table.cm-table th, [data-slot="0"] table.cm-table td');
    return cell ? [(cell.parentElement as HTMLTableRowElement).rowIndex, cell.cellIndex] : null;
  });
  await cells.locator('th').first().click();
  await expect.poll(active).toEqual([0, 0]);
  await page.keyboard.press('Tab');
  await expect.poll(active).toEqual([0, 1]);
  await page.keyboard.press('Tab');
  await expect.poll(active).toEqual([1, 0]);
  await page.keyboard.press('Shift+Tab');
  await expect.poll(active).toEqual([0, 1]);
  await page.keyboard.press('Tab');
  await expect.poll(active).toEqual([1, 0]);
  await page.keyboard.press('Tab');
  await expect.poll(active).toEqual([1, 1]);
  await page.keyboard.press('Tab');
  await expect.poll(active).toEqual([2, 0]);
  await page.keyboard.insertText('added');
  await page.keyboard.press('Tab');
  await expect.poll(active).toEqual([2, 1]);
  await expect.poll(() => source(page)).toMatch(/\| c1 \| c2 \|\n\| *added *\| *\|\n\nTail$/);
  await page.screenshot({ path: info.outputPath('table-tab-live.png') });
});

test('markdown syntax: disabling indented code renders indented text as a paragraph', async ({ page }, info) => {
  const text = 'para\n\n    indented text\n\nTail';
  await reset(page, text, text.length);
  await expect(page.locator('[data-slot="1"] .HyperMD-codeblock')).toHaveCount(1);
  expect(await page.evaluate(() => window.renderHarness.markdownSyntax({ indentedCode: false }))).toBe(true);
  await page.evaluate(text => window.renderHarness.reset(text + '\n'), text);
  await expect.poll(() => source(page)).toBe(text + '\n');
  for (const slot of [0, 1]) await expect(page.locator(`[data-slot="${slot}"] .HyperMD-codeblock`)).toHaveCount(0);
  await expect(page.locator('[data-slot="1"]').getByText('indented text')).toBeVisible();
  await page.screenshot({ path: info.outputPath('indented-code-off.png') });
  // Fenced code is unaffected.
  await page.evaluate(() => window.renderHarness.reset('```\nfenced\n```\n'));
  await expect(page.locator('[data-slot="0"] .HyperMD-codeblock').first()).toBeVisible();
});
