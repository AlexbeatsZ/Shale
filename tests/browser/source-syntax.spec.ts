import { expect, test } from './test';
import type { Page } from '@playwright/test';

// Renderable syntax revealed by the caret uses the faint ^id colour; content stays normal.
const cases: [string, string, number, string[], string[]][] = [
  ['bold', 'a **bold** z', 5, ['**'], ['bold']],
  ['code', 'a `code` z', 4, ['`'], ['code']],
  ['wikilink alias', 'a [[Note|别名]] z', 4, ['[[Note|', ']]'], ['别名']],
  ['markdown link', 'a [text](http://x.y) z', 4, ['[', '](http://x.y)'], ['text']],
  ['footnote', 'a[^1] z', 3, ['[^', ']'], []],
  ['html', 'a <u>u</u> z', 4, ['<', '>', '</'], []],
  ['task', '- [ ] task', 3, ['- '], ['task']],
  ['list', '- item', 0, ['-'], ['item']],
  ['escape', 'a \\* z', 3, ['\\'], []],
  ['callout', '> [!tip] 标题', 4, ['>', '[!tip] '], [' ', '标题']],
];

async function colours(page: Page, source: string, caret: number) {
  await page.evaluate(s => window.renderHarness.reset(s), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(p => window.renderHarness.cursor(0, p), caret);
  return page.evaluate(() => {
    const content = document.querySelector('[data-slot="0"] .cm-content')!;
    const line = [...content.querySelectorAll('.cm-line')].find(l => /\S/.test(l.textContent!) && !/^(intro|end|> ?body)$/.test(l.textContent!.trim()))!;
    const faint = getComputedStyle(content.querySelector('.cm-line')!).getPropertyValue('--text-faint').trim();
    const probe = document.createElement('span'); probe.style.color = faint; content.append(probe);
    const faintRgb = getComputedStyle(probe).color; probe.remove();
    const parts: [string, boolean][] = [];
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if (n.textContent!.trim() || n.parentElement!.matches('.cm-quote-space')) parts.push([n.textContent!, getComputedStyle(n.parentElement!).color === faintRgb]);
    return parts;
  });
}

test('revealed renderable syntax uses the ^id colour', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  for (const [label, line, caret, faint, normal] of cases) {
    const source = 'intro\n\n' + line + (label === 'callout' ? '\n> body' : '') + '\n\nend';
    const parts = await colours(page, source, 7 + caret);
    for (const text of faint) expect(parts.some(([t, f]) => t === text && f), `${label}: ${text} faint in ${JSON.stringify(parts)}`).toBe(true);
    for (const text of normal) expect(parts.some(([t, f]) => t === text && !f), `${label}: ${text} normal in ${JSON.stringify(parts)}`).toBe(true);
  }
  // Rendered (caret away): the syntax is hidden again.
  const parts = await colours(page, 'intro\n\na **bold** z\n\nend', 0);
  expect(parts.map(([t]) => t).join('')).not.toContain('**');
});

test('an explicit inline source closes at its outside edge in the same transaction', async ({ page }) => {
  const source = 'Before $x$ after';
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(source => window.renderHarness.reset(source), source);
  const live = page.locator('[data-slot="0"]');
  await expect(live.locator('.cm-math-body svg')).toBeVisible();
  await page.evaluate(async source => {
    const { toggleSourceRegion } = await import('/src/lib/sourceControls.ts');
    const view = window.renderHarness.view(0)!;
    const from = source.indexOf('$'), to = source.lastIndexOf('$') + 1;
    view.dispatch({ effects: toggleSourceRegion.of({ from, to }), selection: { anchor: to - 1 } });
    view.focus();
  }, source);
  await expect(live.locator('.cm-tex-delimiter')).toHaveCount(2);
  await page.keyboard.press('ArrowRight');
  await expect(live.locator('.cm-tex-delimiter')).toHaveCount(0);
  await expect(live.locator('.cm-math-body svg')).toBeVisible();
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('a newline begun after a source block returns to rendering', async ({ page }) => {
  const source = '| Head |\n| --- |\n| row |';
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(source => window.renderHarness.reset(source), source);
  const live = page.locator('[data-slot="0"]');
  await live.getByRole('button', { name: '编辑表格源码' }).click();
  await expect(live.locator('.cm-table')).toHaveCount(0);
  await page.evaluate(end => window.renderHarness.cursor(0, end), source.length);
  await page.keyboard.press('Enter');
  await expect(live.locator('.cm-table')).toHaveCount(1);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source + '\n');
});

test('AI-style \\( \\) and \\[ \\] render as math and reveal faint delimiters', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  const source = 'intro\n\n行内 \\(\\alpha^2\\) 公式\n\n\\[x+1\\]\n\n\\[\nE = mc^2\n\\]\n\n引用 \\[吕九\\]\n\nend';
  await page.evaluate(s => window.renderHarness.reset(s), source);
  await page.evaluate(length => window.renderHarness.cursor(0, length), source.length);
  const live = page.locator('[data-slot="0"]');
  await expect(live.locator('mjx-container[jax="SVG"]:not([display="true"])')).toHaveCount(1);
  await expect(live.locator('mjx-container[jax="SVG"][display="true"]')).toHaveCount(2);
  // Escaped literal brackets stay text (the backslashes are concealed as escapes).
  await expect(live.locator('.cm-line', { hasText: '引用 [吕九]' })).toHaveCount(1);
  const blockId = await page.evaluate(() => {
    const probe = document.createElement('span'); probe.className = 'cm-blockid';
    document.querySelector('[data-slot="0"] .cm-line')!.append(probe);
    const colour = getComputedStyle(probe).color; probe.remove(); return colour;
  });
  for (const [body, opener, closer] of [
    ['alpha', '\\(', '\\)'], ['x+1', '\\[', '\\]'], ['E =', '\\[', '\\]'],
  ]) {
    await page.evaluate(p => window.renderHarness.cursor(0, p), source.indexOf(body) + 1);
    const delimiters = live.locator('.cm-tex-delimiter');
    await expect(delimiters).toHaveText([opener, closer]);
    const colors = await delimiters.evaluateAll(elements => elements.flatMap(element => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const colors: [string, string][] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        colors.push([node.textContent!, getComputedStyle(node.parentElement!).color]);
      }
      return colors;
    }));
    for (const [text, color] of colors) expect(color, `${body}: ${text}`).toBe(blockId);
  }
});

test('typing a TeX command between backslashes restores math in both views', async ({ page }) => {
  const prefix = 'Before ';
  const source = prefix + String.raw`\(\\)` + ' after';
  const completed = prefix + String.raw`\(\sin\)` + ' after';
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(text => window.renderHarness.reset(text), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  const live = page.locator('[data-slot="0"]'), reading = page.locator('[data-slot="1"]');
  const liveMath = live.locator('.cm-math-body mjx-container'), readingMath = reading.locator('.cm-math-body mjx-container');
  await expect(readingMath).toHaveCount(0);
  await page.evaluate(pos => { window.renderHarness.cursor(0, pos); window.renderHarness.focus(0); }, prefix.length + 3);
  await page.keyboard.press('s');
  await expect(live.locator('.cm-tex-delimiter')).toHaveText(['\\(', '\\)']);
  await page.keyboard.press('i');
  await page.keyboard.press('n');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(completed);
  await expect(readingMath).toHaveAttribute('aria-label', String.raw`\sin`);
  await page.keyboard.press('End');
  await expect(liveMath).toHaveAttribute('aria-label', String.raw`\sin`);
  for (const editor of [live, reading]) await expect(editor.locator('[data-mjx-error], mjx-merror')).toHaveCount(0);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(readingMath).toHaveCount(0);
});
