import { test, expect } from './test';
import type { Page } from '@playwright/test';
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
async function reset(page: Page, source: string) {
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(source);
}

test.beforeEach(async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
});

test('changing a link boundary renders existing TeX without deleting its opener', async ({ page }) => {
  const source = '[a](file\\(x\\).md)\n\nEnd';
  await reset(page, source);
  await expect(page.locator('[data-slot="1"] .math-inline')).toHaveCount(0);
  await page.evaluate(() => { window.renderHarness.cursor(0, 0, 1); window.renderHarness.focus(0); });
  await page.keyboard.press('Backspace');
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="0"] .math-inline')).toHaveCount(1);
  await expect(page.locator('[data-slot="1"] .math-inline')).toHaveCount(1);
  await expect(page.locator('[data-slot="1"] mjx-container')).toHaveAttribute('aria-label', 'x');
  await page.keyboard.press(`${primary}+z`);
  await expect(page.locator('[data-slot="1"] .math-inline')).toHaveCount(0);
});

test('splitting a comment marker restores its formula on the next edit and Undo hides it again', async ({ page }) => {
  await reset(page, '%% \\(x\\) %%\n\nEnd');
  await expect(page.locator('[data-slot="1"] .math-inline')).toHaveCount(0);
  await page.evaluate(() => { window.renderHarness.cursor(0, 1); window.renderHarness.focus(0); });
  await page.keyboard.insertText(' ');
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="0"] .math-inline')).toHaveCount(1);
  await expect(page.locator('[data-slot="1"] .math-inline')).toHaveCount(1);
  await page.keyboard.press(`${primary}+z`);
  await expect(page.locator('[data-slot="1"] .math-inline')).toHaveCount(0);
});

test('typing a TeX closer, editing an empty pair and pasting refresh formulas without retyping openers', async ({ page }) => {
  for (const initial of ['Before \\(x\\', 'Before \\(\\)']) {
    await reset(page, initial + '\n\nEnd');
    await page.evaluate(initial => {
      window.renderHarness.cursor(0, initial.endsWith(')') ? initial.length - 2 : initial.length);
      window.renderHarness.focus(0);
    }, initial);
    await page.keyboard.insertText(initial.endsWith(')') ? 'x' : ')');
    await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
    await expect(page.locator('[data-slot="0"] .math-inline mjx-container')).toHaveAttribute('aria-label', 'x');
    await expect(page.locator('[data-slot="1"] .math-inline mjx-container')).toHaveAttribute('aria-label', 'x');
    await page.evaluate(() => window.renderHarness.save(0));
    const raw = await page.evaluate(() => window.renderHarness.source(0));
    await reset(page, raw);
    await expect(page.locator('[data-slot="1"] .math-inline mjx-container')).toHaveAttribute('aria-label', 'x');
  }
  await reset(page, 'Before \n\nEnd');
  await page.evaluate(async () => {
    window.renderHarness.cursor(0, 7); window.renderHarness.focus(0);
    await navigator.clipboard.writeText(String.raw`\(y+1\)`);
  });
  await page.keyboard.press(`${primary}+v`);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="1"] .math-inline mjx-container')).toHaveAttribute('aria-label', 'y+1');
});

test('completed heading, emphasis, link and code syntax rerender on the same incremental path', async ({ page }) => {
  for (const entry of [
    { before: '#Title', at: 1, insert: ' ', selector: '.HyperMD-header-1' },
    { before: '**bold*', at: 7, insert: '*', selector: '.cm-strong' },
    { before: '[label](file', at: 12, insert: ')', selector: '.cm-md-link' },
    { before: '`code', at: 5, insert: '`', selector: '.cm-inline-code' },
  ]) {
    await reset(page, entry.before + '\n\nEnd');
    await page.evaluate(entry => {
      window.renderHarness.cursor(0, entry.at); window.renderHarness.focus(0);
    }, entry);
    await page.keyboard.insertText(entry.insert);
    await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
    await expect(page.locator('[data-slot="1"] ' + entry.selector)).toHaveCount(1);
  }
});

for (const mode of ['live', 'reading'] as const) test(`drag-copy from the start of a rendered first heading includes its marker: ${mode}`, async ({ page }) => {
  const source = '# First heading\n\nLast paragraph';
  await reset(page, source);
  await page.evaluate(({ source, mode }) => {
    window.renderHarness.mode(0, mode);
    window.renderHarness.cursor(0, source.length);
  }, { source, mode });
  const content = page.locator('[data-slot="0"] .cm-content');
  await expect(content).toContainText('Last paragraph');
  const points = await content.evaluate(root => {
    const locate = (text: string, end = false) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const at = node.textContent?.indexOf(text) ?? -1; if (at < 0) continue;
        const range = document.createRange(), offset = at + (end ? text.length - 1 : 0);
        range.setStart(node, offset); range.setEnd(node, offset + 1);
        const box = range.getBoundingClientRect();
        return { x: end ? box.right - .1 : box.left + .1, y: box.top + box.height / 2 };
      }
      throw new Error('Missing ' + text);
    };
    return { start: locate('First heading'), end: locate('Last paragraph', true) };
  });
  await page.mouse.move(points.start.x, points.start.y); await page.mouse.down();
  await page.mouse.move(points.end.x, points.end.y, { steps: 12 }); await page.mouse.up();
  await page.keyboard.press(`${primary}+c`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source);
  if (mode === 'live') {
    await page.keyboard.press(`${primary}+x`);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('');
    await page.keyboard.press(`${primary}+z`);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  }
});

test('partial heading text and explicit source selections keep their exact clipboard boundaries', async ({ page }) => {
  const source = '####### First heading\n\nLast paragraph';
  await reset(page, source);
  await page.evaluate(() => { window.renderHarness.cursor(0, 8, 13); window.renderHarness.focus(0); });
  await page.keyboard.press(`${primary}+c`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('First');
  await page.evaluate(() => window.renderHarness.mode(0, 'source'));
  await page.evaluate(length => { window.renderHarness.cursor(0, 8, length); window.renderHarness.focus(0); }, source.length);
  await page.keyboard.press(`${primary}+c`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source.slice(8));
  await page.evaluate(() => window.renderHarness.mode(0, 'live'));
  await page.evaluate(length => { window.renderHarness.cursor(0, 8, length); window.renderHarness.focus(0); }, source.length);
  await page.keyboard.press(`${primary}+c`);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(source);
});

test('the inline copy button stays outside the formula and does not intercept source editing', async ({ page }) => {
  await reset(page, 'Before $x$ after\n\nEnd');
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  const formula = page.locator('[data-slot="0"] .math-inline');
  await formula.hover();
  const copy = formula.getByRole('button', { name: '复制公式 TeX' });
  const glyphs = await formula.locator('svg').boundingBox(), button = await copy.boundingBox();
  expect(glyphs).not.toBeNull(); expect(button).not.toBeNull();
  expect(button!.y + button!.height).toBeLessThanOrEqual(glyphs!.y + 1);
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('x');
  await formula.click();
  await expect(page.locator('[data-slot="0"] .cm-math')).toContainText('$x$');
});
