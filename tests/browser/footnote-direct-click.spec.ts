import { test, expect } from './test';
import type { Page } from '@playwright/test';

const source = (page: Page) => page.evaluate(() => window.renderHarness.source(0));
const editor = (page: Page) => page.getByRole('dialog', { name: '编辑脚注' });
const input = (page: Page) => editor(page).getByRole('textbox', { name: '脚注正文' });
async function reset(page: Page, raw: string) {
  await page.evaluate(raw => window.renderHarness.reset(raw), raw);
  await expect.poll(() => source(page)).toBe(raw);
  await page.evaluate(() => { window.renderHarness.cursor(0, 0); window.renderHarness.focus(0); });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
});

test('manually typing [^1] then clicking creates its definition and edits/saves/reopens it', async ({ page }) => {
  await reset(page, '补充');
  await page.evaluate(() => window.renderHarness.cursor(0, 2));
  await page.keyboard.type('[^1]'); await page.keyboard.press('Escape');
  await page.keyboard.type(' 继续正文');
  const before = await source(page);
  expect(before).toBe('补充[^1] 继续正文');
  await page.evaluate(() => window.renderHarness.cursor(0, 0));
  await page.locator('[data-slot="0"] .cm-footnote-reference').click();
  await expect(input(page)).toBeFocused(); await expect(input(page)).toHaveValue('');
  await expect(page.getByRole('dialog', { name: '链接预览' })).toHaveCount(0);
  await input(page).fill('这条脚注的正文\n\n第二段');
  await page.keyboard.press('Escape'); await expect(editor(page)).toHaveCount(0);
  await page.evaluate(() => window.renderHarness.save(0));
  const saved = await page.evaluate(() => window.renderHarness.writes.at(-1)!);
  expect(saved).toBe(before + '\n\n[^1]: 这条脚注的正文\n    \n    第二段');
  await reset(page, saved);
  await page.locator('[data-slot="0"] .cm-footnote-reference').click();
  await expect(input(page)).toHaveValue('这条脚注的正文\n\n第二段');
});

test('existing and repeated references open the same definition without navigating or duplicating it', async ({ page }) => {
  const raw = 'first[^名] again[^名]\n\n[^名]: old\n\nend';
  await reset(page, raw);
  const before = await page.evaluate(() => window.renderHarness.location(0)?.anchor);
  await page.locator('[data-slot="0"] .cm-footnote-reference').nth(1).click();
  await expect(input(page)).toHaveValue('old'); await input(page).fill('new');
  await page.keyboard.press('Escape');
  expect(await source(page)).toBe(raw.replace(': old', ': new'));
  expect(await page.evaluate(() => window.renderHarness.location(0)?.anchor)).toBe(before);
  await page.locator('[data-slot="0"] .cm-footnote-reference').first().click();
  await expect(input(page)).toHaveValue('new');
});

test('missing definition has an edit entry on hover and creates the original nonnumeric ID', async ({ page }) => {
  await reset(page, 'word[^named] tail');
  await page.locator('[data-slot="0"] .cm-footnote-reference').hover();
  await page.getByRole('dialog', { name: '链接预览' }).getByRole('button', { name: '编辑脚注' }).click();
  await expect(input(page)).toBeEnabled(); await input(page).fill('created');
  await page.keyboard.press('Escape');
  expect(await source(page)).toBe('word[^named] tail\n\n[^named]: created');
});

test('duplicate definitions stay disabled instead of appending or overwriting either definition', async ({ page }) => {
  const raw = 'word[^n] tail\n\n[^n]: first\n\n[^n]: second';
  await reset(page, raw); await page.locator('[data-slot="0"] .cm-footnote-reference').click();
  await expect(editor(page)).toBeVisible(); await expect(input(page)).toBeDisabled();
  expect(await source(page)).toBe(raw);
});

test('reading navigation and return links keep their positions; modified live click still opens a tab', async ({ page }) => {
  await reset(page, 'word[^n] tail\n\n[^n]: note\n\nend');
  await page.locator('[data-slot="1"] .cm-footnote-reference').click();
  await expect(page.locator('[data-slot="1"] .cm-footnote-entry.cm-navigation-target')).toBeVisible();
  await page.locator('[data-slot="1"]').getByRole('link', { name: '返回第 1 处引用' }).click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.location(1)?.anchor)).toBe(4);
  await page.locator('[data-slot="0"] .cm-footnote-reference').click({ modifiers: ['Control'] });
  await expect(editor(page)).toHaveCount(0);
});

test('a missing definition can be undone independently and an open code fence rejects an unsafe append', async ({ page }) => {
  const raw = 'word[^n] tail';
  await reset(page, raw); await page.locator('[data-slot="0"] .cm-footnote-reference').click();
  await expect(input(page)).toBeEnabled(); await input(page).fill('created'); await page.keyboard.press('Escape');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => source(page)).toBe(raw + '\n\n[^n]: ');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => source(page)).toBe(raw);
  const fenced = 'word[^n]\n\n```js\nunfinished';
  await reset(page, fenced); await page.locator('[data-slot="0"] .cm-footnote-reference').click();
  await expect(editor(page)).toContainText('未闭合');
  expect(await source(page)).toBe(fenced);
});
