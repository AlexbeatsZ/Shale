import { test, expect } from './test';
import type { Page } from '@playwright/test';

const source = (page: Page) => page.evaluate(() => window.renderHarness.source(0));
async function reset(page: Page, raw: string, at: number, to = at) {
  await page.evaluate(({ raw, at, to }) => {
    window.renderHarness.reset(raw);
  }, { raw, at, to });
  await expect.poll(() => source(page)).toBe(raw);
  await page.evaluate(({at, to}) => { window.renderHarness.cursor(0, at, to); window.renderHarness.focus(0); }, {at, to});
}

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
});

for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}'], ['（', '）'], ['【', '】'], ['「', '」'], ['『', '』'], ['《', '》'], ['〈', '〉'], ['〔', '〕'], ['［', '］'], ['｛', '｝']]) {
  test(`prose pairs ${open}${close}, skips its closer and deletes the empty pair`, async ({ page }) => {
    await reset(page, '正文 ', 3);
    await page.keyboard.insertText(open);
    await expect.poll(() => source(page)).toBe('正文 ' + open + close);
    expect(await page.evaluate(() => window.renderHarness.location(0)?.anchor)).toBe(4);
    await page.keyboard.insertText('内容'); await page.keyboard.insertText(close);
    await expect.poll(() => source(page)).toBe('正文 ' + open + '内容' + close);
    expect(await page.evaluate(() => window.renderHarness.location(0)?.anchor)).toBe(7);
    await reset(page, '', 0); await page.keyboard.insertText(open);
    await page.keyboard.press('Backspace'); await expect.poll(() => source(page)).toBe('');
  });
}

for (const [name, raw, at] of [['dollar', '$x$', 2], ['paren', '\\(x\\)', 3], ['display', '$$\nx\n$$', 4]] as const) {
  test(`formula ${name} pairs nested brackets before its delimiter`, async ({ page }) => {
    await reset(page, raw, at);
    await page.keyboard.type('({[');
    await expect.poll(() => source(page)).toBe(raw.slice(0, at) + '({[]})' + raw.slice(at));
    await page.keyboard.type('a]})');
    await expect.poll(() => source(page)).toBe(raw.slice(0, at) + '({[a]})' + raw.slice(at));
  });
}

test('a selection wraps in a single undo step and save/reopen keeps exact source', async ({ page }) => {
  await reset(page, '前文 selected 后文', 3, 11);
  await page.keyboard.type('(');
  await expect.poll(() => source(page)).toBe('前文 (selected) 后文');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => source(page)).toBe('前文 selected 后文');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z');
  await expect.poll(() => source(page)).toBe('前文 (selected) 后文');
  await page.evaluate(() => window.renderHarness.save(0));
  const saved = await page.evaluate(() => window.renderHarness.writes.at(-1)!);
  expect(saved).toBe('前文 (selected) 后文'); await reset(page, saved, saved.length);
});

test('escaped brackets, pasted text and composition text retain their original input', async ({ page }) => {
  for (const raw of ['\\', '\\text\\']) {
    await reset(page, raw, raw.length); await page.keyboard.type('(');
    await expect.poll(() => source(page)).toBe(raw + '(');
  }
  await reset(page, '', 0); await page.keyboard.insertText('(pasted)');
  await expect.poll(() => source(page)).toBe('(pasted)');
  await page.locator('[data-slot="0"] .cm-content').dispatchEvent('compositionstart');
  await page.keyboard.insertText('（中文）');
  await page.locator('[data-slot="0"] .cm-content').dispatchEvent('compositionend', { data: '（中文）' });
  await expect.poll(() => source(page)).toContain('（中文）');
});

test('TeX visual snippets retain priority over common pairing and their tabstops still work', async ({ page }) => {
  await page.route('**/api/writing', route => route.fulfill({ json: { version: 1, linter: {}, hotkeys: {},
    latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippetVariables: '{}',
      snippets: String.raw`[{trigger: "(", replacement: "(\${VISUAL})", options: "mA"}, {trigger: "ff", replacement: "\\frac{$0}{$1}$2", options: "m"}]` } } }));
  await reset(page, '$x+1$', 1, 4);
  await page.evaluate(async () => {
    const { ensureWriting } = await import('/src/lib/writing/config.ts'); await ensureWriting();
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { nativeWritingExtensions } = await import('/src/lib/writing/extensions.ts');
    window.renderHarness.view(0)!.dispatch({ effects: StateEffect.appendConfig.of(nativeWritingExtensions()) });
  });
  await page.keyboard.type('('); await expect.poll(() => source(page)).toBe('$(x+1)$');
  await reset(page, '$x$', 2);
  await page.evaluate(async () => {
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { nativeWritingExtensions } = await import('/src/lib/writing/extensions.ts');
    window.renderHarness.view(0)!.dispatch({ effects: StateEffect.appendConfig.of(nativeWritingExtensions()) });
  });
  await page.keyboard.type('ff'); await page.keyboard.press('Tab');
  await page.keyboard.type('a'); await page.keyboard.press('Tab'); await page.keyboard.type('b');
  await expect.poll(() => source(page)).toBe('$x\\frac{a}{b}$');
});

test('Vim Normal retains bracket motions and Insert pairs prose without duplicating closers', async ({ page }) => {
  await page.route('**/api/settings/**', route => route.fulfill({ json: { ui: { vimEnabled: true, vimInputMethod: false } } }));
  await page.reload(); await page.waitForFunction(() => !!window.renderHarness);
  await reset(page, 'word ', 5);
  const view = page.locator('[data-slot="0"] .cm-editor');
  await expect(view).toHaveAttribute('data-vim-mode', 'normal');
  await page.keyboard.type('('); expect(await source(page)).toBe('word ');
  await page.keyboard.press('i'); await expect(view).toHaveAttribute('data-vim-mode', 'insert');
  await page.evaluate(() => window.renderHarness.cursor(0, 5));
  await page.keyboard.type('(x)'); await expect.poll(() => source(page)).toBe('word (x)');
});

test('selection wraps with == on = and $ on $, keeping literal input outside prose selections', async ({ page }) => {
  // Prose selection + `=` wraps with `==...==` in one undo step and keeps inner selection.
  await reset(page, '前文 重点 后文', 3, 5);
  await page.keyboard.type('=');
  await expect.poll(() => source(page)).toBe('前文 ==重点== 后文');
  expect(await page.evaluate(() => window.renderHarness.location(0))).toMatchObject({ anchor: 5, head: 7 });
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => source(page)).toBe('前文 重点 后文');

  // Prose selection + `$` wraps with `$...$` in one undo step and keeps inner selection.
  await reset(page, '公式 x+1 结束', 3, 6);
  await page.keyboard.type('$');
  await expect.poll(() => source(page)).toBe('公式 $x+1$ 结束');
  expect(await page.evaluate(() => window.renderHarness.location(0))).toMatchObject({ anchor: 4, head: 7 });
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => source(page)).toBe('公式 x+1 结束');

  // Empty caret keeps literal `=` and `$`.
  await reset(page, 'a ', 2);
  await page.keyboard.type('=');
  await expect.poll(() => source(page)).toBe('a =');

  // Selecting an entire formula wraps cleanly with `==...==` or `$$...$$`.
  await reset(page, '见 $x^2$ 处', 2, 7);
  await page.keyboard.type('=');
  await expect.poll(() => source(page)).toBe('见 ==$x^2$== 处');

  await reset(page, '见 $x^2$ 处', 2, 7);
  await page.keyboard.type('$');
  await expect.poll(() => source(page)).toBe('见 $$x^2$$ 处');

  // Formula bodies wrap. Fenced code remains literal.
  await reset(page, '$a + b$', 3, 4);
  await page.keyboard.type('=');
  await expect.poll(() => source(page)).toBe('$a ==+== b$');

  await reset(page, '```js\nlet a + 1\n```', 12, 13);
  await page.keyboard.type('=');
  await expect.poll(() => source(page)).toBe('```js\nlet a = 1\n```');
});

test('boxed highlight renders one continuous border across bold, italic, code, math and adjacent highlights', async ({ page }) => {
  const raw = [
    '==纯文字== 与 ==A====B==',
    '==**全加粗**== 与 **==外加粗==**',
    '==前文 **加粗** 与 *斜体* 与 `code` 后文==',
    '==$x^2$== 与 ==公式 $x^2$ 结论==',
    '> [!note] Callout',
    '> 在灰底内 ==**加粗高亮** 与 $y=kx$==',
    '',
    'end',
  ].join('\n');
  await reset(page, raw, raw.length);
  await expect(page.locator('[data-slot="0"] [data-render-pending]')).toHaveCount(0, { timeout: 20000 });

  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => { document.querySelector('.theme-light,.theme-dark')!.className = 'theme-' + t; }, theme);
    const expectedBorder = theme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)';
    const boldWeight = theme === 'dark' ? '700' : '600';
    const lines = page.locator('[data-slot="0"] .cm-line');

    // Line 1: `==纯文字== 与 ==A====B==` -> 3 separate single-box highlights.
    const l1Starts = lines.nth(0).locator('.cm-highlight-start');
    const l1Ends = lines.nth(0).locator('.cm-highlight-end');
    await expect(l1Starts).toHaveCount(3);
    await expect(l1Ends).toHaveCount(3);
    await expect(l1Starts.first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(l1Starts.first()).toHaveCSS('border-top-color', expectedBorder);
    await expect(l1Starts.first()).toHaveCSS('border-left-width', '1px');
    await expect(l1Starts.first()).toHaveCSS('border-right-width', '1px');

    // Line 2: `==**全加粗**== 与 **==外加粗==**` -> both bold + complete 4-sided box.
    const l2Boxes = lines.nth(1).locator('.cm-highlight');
    await expect(l2Boxes).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await expect(l2Boxes.nth(i)).toHaveCSS('font-weight', boldWeight);
      await expect(l2Boxes.nth(i)).toHaveCSS('border-left-width', '1px');
      await expect(l2Boxes.nth(i)).toHaveCSS('border-right-width', '1px');
    }

    // Line 3: nested bold/italic/code -> ONE single outer <mark> box wrapping bold, italic, and code seamlessly.
    await expect(lines.nth(2).locator('.cm-highlight')).toHaveCount(1);
    await expect(lines.nth(2).locator('.cm-highlight-start')).toHaveCount(1);
    await expect(lines.nth(2).locator('.cm-highlight-end')).toHaveCount(1);
    await expect(lines.nth(2).locator('.cm-highlight .cm-strong')).toHaveCSS('font-weight', boldWeight);
    await expect(lines.nth(2).locator('.cm-highlight .cm-em')).toHaveCSS('font-style', 'italic');
    await expect(lines.nth(2).locator('.cm-highlight .cm-code')).toHaveCount(1);

    // Line 4: solo math box + mixed prose/math continuous box.
    await expect(lines.nth(3).locator('.cm-math-rendered.cm-highlight-solo')).toHaveCount(1);
    await expect(lines.nth(3).locator('.cm-highlight-start')).toHaveCount(2);
    await expect(lines.nth(3).locator('.cm-highlight-end')).toHaveCount(2);
    const mixedMath = lines.nth(3).locator('.cm-math-rendered.cm-highlight:not(.cm-highlight-solo)');
    await expect(mixedMath).toHaveCount(1);
    await expect(mixedMath).toHaveCSS('display', 'inline');
    await expect(mixedMath).toHaveCSS('border-top-width', '1px');
    await expect(mixedMath).toHaveCSS('border-left-width', '0px');

    await page.locator('[data-slot="0"]').screenshot({ path: test.info().outputPath(`boxed-highlight-${theme}.png`) });
  }
});

for (const raw of ['文字', '$a文字b$', '$$a文字b$$', '\\(a文字b\\)', '\\[a文字b\\]']) {
  test('selection wrapping and repeated dollars in ' + raw, async ({ page }) => {
    const at = raw.indexOf('文字');
    for (const [key, wrapped] of [['=', '==文字=='], ['(', '(文字)'], ['[', '[文字]'], ['$', '$文字$']]) {
      await reset(page, raw, at, at + 2);
      await page.keyboard.type(key);
      await expect.poll(() => source(page)).toBe(raw.replace('文字', () => wrapped));
    }
    expect(await page.evaluate(() => window.renderHarness.location(0))).toMatchObject({ anchor: at + 1, head: at + 3 });
    await page.keyboard.type('$');
    await expect.poll(() => source(page)).toBe(raw.replace('文字', () => '$$文字$$'));
    expect(await page.evaluate(() => window.renderHarness.location(0))).toMatchObject({ anchor: at + 2, head: at + 4 });
  });
}

test('ordinary code selection remains literal for dollars and open brackets', async ({ page }) => {
  for (const key of ['$', '(']) {
    await reset(page, '```js\nabc\n```', 6, 9);
    await page.keyboard.type(key);
    await expect.poll(() => source(page)).toBe('```js\n' + key + '\n```');
  }
});
