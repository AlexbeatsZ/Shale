import { test, expect } from './test';
import type { Page } from '@playwright/test';

async function reset(page: Page, raw: string, at = 0) {
  await page.evaluate(raw => window.renderHarness.reset(raw), raw);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(raw);
  await page.evaluate(at => { window.renderHarness.cursor(0, at); window.renderHarness.focus(0); }, at);
}
async function command(page: Page, id: string) {
  return page.evaluate(async id => {
    const path = '/src/lib/nativeEditorCommands.ts';
    const { nativeEditorCommands } = await import(path);
    return nativeEditorCommands.find((command: { id: string }) => command.id === id)?.run();
  }, id);
}
const editor = (page: Page) => page.getByRole('dialog', { name: '编辑脚注' });
const input = (page: Page) => editor(page).getByRole('textbox', { name: '脚注正文' });

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
});

test('inserting writes in place, returns to the writing position and saves/reopens the real source', async ({ page }, info) => {
  const raw = '\ufeff正文继续\r\n\r\n末尾';
  await reset(page, raw, 2);
  const scroll = await page.locator('[data-slot="0"] .cm-scroller').evaluate(node => node.scrollTop);
  await command(page, 'editor:insert-footnote');
  await expect(input(page)).toBeFocused();
  expect(await page.evaluate(() => window.renderHarness.location(0)?.anchor)).toBe(6);
  expect(await page.locator('[data-slot="0"] .cm-scroller').evaluate(node => node.scrollTop)).toBe(scroll);
  await input(page).fill('第一段 **粗体**\n\n- 列表');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('\ufeff正文[^1]继续\r\n\r\n末尾\r\n\r\n[^1]: 第一段 **粗体**\r\n    \r\n    - 列表');
  await page.screenshot({ path: info.outputPath('inline-footnote-editor.png') });
  await page.keyboard.press('Escape'); await expect(editor(page)).toHaveCount(0);
  await page.keyboard.insertText('接着写');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toContain('正文[^1]接着写继续');
  await page.evaluate(() => window.renderHarness.save(0));
  const saved = await page.evaluate(() => window.renderHarness.writes.at(-1)!);
  await reset(page, saved);
  const reading = page.locator('[data-slot="1"]');
  await expect(reading.locator('.cm-footnote-body')).toContainText('第一段');
  await expect(reading.locator('.cm-footnote-body')).toContainText('列表');
  await reading.locator('.cm-footnote-reference').click();
  await expect(reading.locator('.cm-footnote-entry.cm-navigation-target')).toBeVisible();
  await reading.getByRole('link', { name: '返回第 1 处引用' }).click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.location(1)?.anchor)).toBe(2);
});

test('end insertion preserves a selected body instead of replacing it and uses one shared undo', async ({ page }) => {
  await reset(page, 'selected body', 0);
  await page.evaluate(() => window.renderHarness.cursor(0, 0, 13));
  await command(page, 'editor:insert-footnote'); await expect(input(page)).toBeFocused();
  await input(page).fill('note'); await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('selected body[^1]\n\n[^1]: note');
  await page.evaluate(() => window.renderHarness.undo(0));
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('selected body[^1]\n\n[^1]: ');
  await page.evaluate(() => window.renderHarness.undo(0));
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('selected body');
});

test('definition editing and undo/redo preserve nonnumeric IDs and callout continuation prefixes', async ({ page }) => {
  const raw = '正文[^名]\n\n> [!note] 容器\n> [^名]: first\n>     second\n\nafter';
  await reset(page, raw, 3);
  await command(page, 'editor:edit-footnote'); await expect(input(page)).toHaveValue('first\nsecond');
  await input(page).fill('changed\n\n- nested');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect(input(page)).toHaveValue('first\nsecond');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+Z' : 'Control+Shift+Z');
  await expect(input(page)).toHaveValue('changed\n\n- nested');
  await editor(page).getByRole('button', { name: '返回正文' }).click();
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(raw.replace('first\n>     second', 'changed\n>     \n>     - nested'));
});

test('typing [^ suggests existing footnotes by body and reuses the same ID with keyboard selection', async ({ page }) => {
  const raw = 'first[^named]\n\n[^named]: quantum explanation\n\nnext ';
  await reset(page, raw, raw.length); await page.keyboard.insertText('[^quantum');
  await expect(page.locator('.suggestion-container .suggestion-title')).toContainText(['[^named]']);
  await page.keyboard.press('Enter');
  const source = await page.evaluate(() => window.renderHarness.source(0));
  expect(source).toBe(raw + '[^named]');
  expect(source.match(/\[\^named\]:/g)).toHaveLength(1);
  await expect(page.locator('[data-slot="1"] .cm-footnote-reference')).toHaveText(['1', '1']);
});

test('typing [^ offers new footnote and editing then returns after the inserted marker', async ({ page }) => {
  await reset(page, 'body ', 5); await page.keyboard.insertText('[^');
  await expect(page.locator('.suggestion-container')).toContainText('新建脚注');
  await page.keyboard.press('Enter'); await expect(input(page)).toBeFocused();
  await page.keyboard.insertText('new'); await page.keyboard.press('Escape');
  await page.keyboard.insertText('more');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('body [^1]more\n\n[^1]: new');
});

test('preview explicitly enters editing without moving the reading or editing view', async ({ page }) => {
  await reset(page, 'word[^a]\n\n[^a]: old\n\nend', 19);
  await page.locator('[data-slot="0"] .cm-footnote-reference').hover();
  const preview = page.getByRole('dialog', { name: '链接预览' });
  await preview.getByRole('button', { name: '编辑脚注' }).click();
  await expect(input(page)).toHaveValue('old'); await input(page).fill('new');
  await page.keyboard.press('Escape');
  await page.locator('[data-slot="1"] .cm-footnote-reference').hover();
  await expect(preview).toContainText('new');
  await preview.getByRole('button', { name: '编辑脚注' }).click();
  await expect(input(page)).toHaveValue('new');
  await input(page).fill('reading edit'); await page.keyboard.press('Escape');
  await expect(page.locator('[data-slot="1"] .cm-footnote-body')).toContainText('reading edit');
});

test('deleted definition never accepts a stale popup write and numbering refreshes after edits', async ({ page }) => {
  const raw = 'second[^b] first[^a] again[^b]\n\n[^a]: A\n\n[^b]: B\n\nend';
  await reset(page, raw, 8); await command(page, 'editor:edit-footnote');
  await expect(input(page)).toHaveValue('B');
  await page.evaluate(() => {
    const text = window.renderHarness.source(0), at = text.indexOf('[^b]:');
    window.renderHarness.edit(0, [{ from: at, to: at + 7, insert: '' }]);
  });
  await expect(input(page)).toBeDisabled(); await expect(editor(page)).toContainText('删除');
  await editor(page).getByRole('button', { name: '返回正文' }).click();
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 11, insert: '' }]));
  await expect(page.locator('[data-slot="1"] > div .cm-footnote-reference').filter({ hasText: '1' }).first()).toBeVisible();
});

test('ordered and repeated references return to exact current positions after text changes', async ({ page }) => {
  const raw = '[^other]: other\n\n[^note]: body\n\nfirst[^note] then[^other] again[^note]\n\nend';
  await reset(page, raw, raw.length);
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 0, insert: 'prefix\n\n' }]));
  const reading = page.locator('[data-slot="1"]');
  await expect(reading.locator(':scope .cm-footnote-reference')).toHaveText(['1', '2', '1']);
  await reading.locator('.cm-footnote-reference').nth(2).click();
  await reading.locator('.cm-footnote-returns').first().getByRole('link', { name: '返回第 2 处引用' }).click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.location(1)?.anchor)).toBe(8 + raw.lastIndexOf('[^note]'));
});

test('invalid inline input survives source updates and another open request until explicit recovery', async ({ page }) => {
  const raw = 'before ^[body] after';
  await reset(page, raw, 9); await command(page, 'editor:edit-footnote');
  await expect(input(page)).toHaveValue('body');
  await input(page).fill('body] uncommitted');
  await expect(editor(page)).toContainText('边界');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(raw);
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 20, to: 20, insert: ' changed' }]));
  await expect(input(page)).toHaveValue('body] uncommitted');
  await expect(input(page)).toHaveAttribute('readonly', '');
  await page.evaluate(async () => {
    const path = '/src/lib/footnoteEditor.ts'; const { editFootnoteAtCursor } = await import(path);
    editFootnoteAtCursor(window.renderHarness.view(0)!);
  });
  await expect(input(page)).toHaveValue('body] uncommitted');
  await page.keyboard.press('Escape'); await expect(editor(page)).toBeVisible();
  await editor(page).getByRole('button', { name: '定位定义' }).click();
  await expect(input(page)).toHaveValue('body] uncommitted');
  await editor(page).getByRole('button', { name: '放弃输入并恢复原文' }).click();
  await expect(input(page)).toHaveValue('body'); await expect(input(page)).not.toHaveAttribute('readonly', '');
  await page.keyboard.press('Escape'); await expect(editor(page)).toHaveCount(0);
});

test('external source changes during composition preserve uncommitted text for copying and recovery', async ({ page }) => {
  const raw = 'word[^n]\n\n[^n]: original\n\nend';
  await reset(page, raw, 5); await command(page, 'editor:edit-footnote'); await expect(input(page)).toHaveValue('original');
  await input(page).dispatchEvent('compositionstart');
  await input(page).fill('未完成输入');
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 0, insert: 'prefix ' }]));
  await input(page).dispatchEvent('compositionend');
  await expect(input(page)).toHaveValue('未完成输入'); await expect(editor(page)).toContainText('输入已保留');
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 0, insert: 'more ' }]));
  await expect(input(page)).toHaveValue('未完成输入');
  await editor(page).getByRole('button', { name: '放弃输入并恢复原文' }).click();
  await expect(input(page)).toHaveValue('original'); await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('more prefix ' + raw);
});

test('footnote completion does not offer suggestions inside literal, math or comment source', async ({ page }) => {
  for (const source of ['`[^x`', '$[^x$', '%%[^x%%', '\\[^x', '[[^x']) {
    await reset(page, source, source.indexOf('x') + 1);
    await expect(page.locator('.suggestion-container .suggestion-title')).toHaveCount(0);
  }
});

test.describe('touch footnote insertion', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 430, height: 800 } });
  test('touch selection creates and edits without moving the body caret', async ({ page }) => {
    await reset(page, 'body ', 5); await page.keyboard.insertText('[^');
    await page.locator('.suggestion-container .suggestion-item').filter({ hasText: '新建脚注' }).tap();
    await expect(input(page)).toBeFocused(); await input(page).fill('touch note');
    await editor(page).getByRole('button', { name: '返回正文' }).tap();
    await page.keyboard.insertText('continued');
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('body [^1]continued\n\n[^1]: touch note');
  });
});


test('removing the definition during composition preserves the IME text after later source updates', async ({ page }) => {
  const raw = 'word[^n]\n\n[^n]: original\n\nend';
  await reset(page, raw, 5); await command(page, 'editor:edit-footnote'); await expect(input(page)).toHaveValue('original');
  await input(page).dispatchEvent('compositionstart'); await input(page).fill('还在输入');
  await page.evaluate(() => {
    const source = window.renderHarness.source(0), at = source.indexOf('[^n]:');
    window.renderHarness.edit(0, [{ from: at, to: at + '[^n]: original'.length, insert: '' }]);
  });
  await input(page).dispatchEvent('compositionend');
  await expect(input(page)).toHaveValue('还在输入'); await expect(editor(page)).toContainText('输入已保留');
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 0, insert: 'prefix ' }]));
  await expect(input(page)).toHaveValue('还在输入');
  await editor(page).getByRole('button', { name: '放弃输入并恢复原文' }).click();
  await expect(input(page)).toBeDisabled(); await editor(page).getByRole('button', { name: '返回正文' }).click();
});
