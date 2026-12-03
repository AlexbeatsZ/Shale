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
