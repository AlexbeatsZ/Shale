import { test, expect } from './test';
import type { Page } from '@playwright/test';

// Rules mirror the STEM personal snippet file: selection (visual) rules and the
// frac auto-expansion with tabstops.
const SNIPPETS = String.raw`[
{trigger: "dm", replacement: "\\[\n$0\n\\]", options: "tA"},
{trigger: "align", replacement: "\\begin{align}\n\n$0\n\n\\end{align}", options: "mA"},
{trigger: "& ", replacement: "\\\\\n\n", options: "mA"},
{trigger: /(?<![A-Za-z\\])dd/, replacement: "\\dd", options: "mA"},
{trigger: "ff", replacement: "\\frac{$0}{$1}$2", options: "m", description: "分式"},
{trigger: "mk", replacement: "\\($0\\)", options: "tA"},
{trigger: /(?<![A-Za-z\\])\\?frac/, replacement: "\\frac{$0}{$1}$2", options: "mA"},
{trigger: "(", replacement: "(\${VISUAL})", options: "mA"},
{trigger: "u", replacement: "\\underbrace{ \${VISUAL} }_{ $0 }", options: "mA"},
{trigger: "a", replacement: "\\begin{align}\${VISUAL}\\end{align}", options: "mA"},
{trigger: "t", replacement: "$\\text{\${VISUAL}}$", options: "tA"},
{trigger: "t", replacement: "\\text{\${VISUAL}}", options: "mA"},
]`;

async function editor(page: Page, source: string, texCompletionEnabled = true) {
  await page.route('**/api/writing', route => route.fulfill({ json: {
    version: 1, latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippets: SNIPPETS, snippetVariables: '{}',
      snippetsTrigger: 'Tab', taboutEnabled: true, texCompletionEnabled },
    linter: {}, hotkeys: {},
  } }));
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async source => {
    const { ensureWriting } = await import('/src/lib/writing/config.ts');
    await ensureWriting();
    window.renderHarness.reset(source);
  }, source);
  await page.evaluate(async () => {
    window.renderHarness.cursor(0, 0); window.renderHarness.focus(0);
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { nativeWritingExtensions } = await import('/src/lib/writing/extensions.ts');
    getActiveEditor()!.dispatch({ effects: StateEffect.appendConfig.of(nativeWritingExtensions()) });
  });
}
const source = (page: Page) => page.evaluate(() => window.renderHarness.source(0));

for (const [name, src, from, to, key, expected] of [
  ['dollar inline', '$x+1$', 1, 4, 'a', '$\\begin{align}x+1\\end{align}$'],
  ['paren inline', '\\(x+1\\)', 2, 5, 'u', '\\(\\underbrace{ x+1 }_{  }\\)'],
  ['bracket display', '\\[x+1\\]', 2, 5, '(', '\\[(x+1)\\]'],
  ['multiline display', '\\[\nx+1\n\\]', 3, 6, 'a', '\\[\n\\begin{align}x+1\\end{align}\n\\]'],
  ['text mode', 'abc', 0, 3, 't', '$\\text{abc}$'],
  ['backward selection', '$x+1$', 4, 1, 'a', '$\\begin{align}x+1\\end{align}$'],
] as const) {
  test(`selected text + ${key}: ${name}`, async ({ page }) => {
    await editor(page, src);
    await page.evaluate(([f, t]) => window.renderHarness.cursor(0, f, t), [from, to] as const);
    await page.keyboard.press(key);
    await expect.poll(() => source(page)).toBe(expected);
  });
}

test('frac expands to \\frac{}{} and Tab moves from numerator to denominator', async ({ page }) => {
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('frac');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{}{}\n$$');
  await page.keyboard.type('a');
  await page.keyboard.press('Tab');
  await page.keyboard.type('b');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{a}{b}\n$$');
  await page.keyboard.press('Tab');
  await page.keyboard.type('c');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{a}{b}c\n$$');
});

test('a typed backslash does not duplicate in \\frac and words ending in frac are untouched', async ({ page }) => {
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('\\frac');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{}{}\n$$');
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('xfrac');
  await expect.poll(() => source(page)).toBe('$$\nxfrac\n$$');
});

for (const vim of [false, true]) {
  test(`automatic snippet undo retains the complete trigger (Vim ${vim})`, async ({ page }) => {
    await editor(page, '$$\n\n$$');
    await page.evaluate(async enabled => {
      window.renderHarness.cursor(0, 3);
      if (enabled) {
        const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
        const { nativeVimStates } = await import('/src/lib/vimState.ts');
        nativeVimStates.set(getActiveEditor()!, { mode: 'insert', owner: 'fixture', group: 1 });
      }
    }, vim);
    await page.keyboard.type('dd');
    await expect.poll(() => source(page)).toBe('$$\n\\dd\n$$');
    await page.keyboard.press('Control+z');
    await expect.poll(() => source(page)).toBe('$$\ndd\n$$');
    await page.keyboard.press('Meta+Shift+z');
    await expect.poll(() => source(page)).toBe('$$\n\\dd\n$$');
  });
}


test('command dropdown accepts by keyboard and undo restores the prefix', async ({ page }) => {
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('\\alph');
  const option = page.getByRole('option', { name: /alpha/ }).first();
  await expect(option).toBeVisible();
  await page.keyboard.press('Tab');
  await expect.poll(() => source(page)).toBe('$$\n\\alpha\n$$');
  await page.keyboard.press('Control+z');
  await expect.poll(() => source(page)).toBe('$$\n\\alph\n$$');
  await page.keyboard.press('Meta+Shift+z');
  await expect.poll(() => source(page)).toBe('$$\n\\alpha\n$$');
});

test('string snippets stay outside the command dropdown and Tab preserves placeholders and undo', async ({ page }) => {
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('f');
  await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  await page.keyboard.type('f');
  await page.keyboard.press('Tab');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{}{}\n$$');
  await page.keyboard.type('a'); await page.keyboard.press('Tab'); await page.keyboard.type('b');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{a}{b}\n$$');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect.poll(() => source(page)).toBe('$$\n\\frac{}{}\n$$');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect.poll(() => source(page)).toBe('$$\nff\n$$');
});

test('dropdown Escape preserves input, Ctrl+Space reopens, mouse accepts', async ({ page }) => {
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('\\alph');
  await expect(page.getByRole('option', { name: /alpha/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  await expect.poll(() => source(page)).toBe('$$\n\\alph\n$$');
  await page.keyboard.press('Control+Space');
  await page.getByRole('option', { name: /alpha/ }).first().click();
  await expect.poll(() => source(page)).toBe('$$\n\\alpha\n$$');
});

test('disabling dropdown retains automatic snippets', async ({ page }) => {
  await editor(page, '$$\n\n$$', false);
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('\\alph'); await page.keyboard.press('Control+Space');
  await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  await page.keyboard.type(' dd');
  await expect.poll(() => source(page)).toBe('$$\n\\alph \\dd\n$$');
});

for (const text of ['plain ', '$\\text{}$', '$\\ce{}$', '`x`']) {
  test(`dropdown stays out of non-math context: ${text}`, async ({ page }) => {
    await editor(page, text);
    await page.evaluate(pos => window.renderHarness.cursor(0, pos), text.includes('{}') ? text.indexOf('}') : text.length);
    await page.keyboard.type('\\alph'); await page.keyboard.press('Control+Space');
    await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
  });
}


test('completion hot reload closes an open list and re-enables without a remount', async ({ page }) => {
  await editor(page, '$$\n\n$$');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.type('\\alph');
  await expect(page.getByRole('option', { name: /alpha/ }).first()).toBeVisible();
  await page.route('**/api/writing', async route => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const patch = route.request().postDataJSON();
    const current = await page.evaluate(async () => (await import('/src/lib/writing/config.ts')).writingSettings());
    await route.fulfill({ json: { ...current, latex: { ...current.latex, ...patch.latex } } });
  });
  for (const enabled of [false, true]) {
    await page.evaluate(async value => {
      await (await import('/src/lib/writing/config.ts')).updateWriting({ latex: { texCompletionEnabled: value } });
    }, enabled);
    if (!enabled) await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(0);
    await page.keyboard.press('Control+Space');
    await expect(page.locator('.cm-tooltip-autocomplete')).toHaveCount(enabled ? 1 : 0);
  }
  await page.keyboard.press('Enter');
  await expect.poll(() => source(page)).toBe('$$\n\\alpha\n$$');
});


test('real Vim engine keeps automatic expansion separate and preserves Insert after closing the list', async ({ page }) => {
  await page.route('**/api/settings/**', route => route.fulfill({ json: { ui: { vimEnabled: true, vimInputMethod: false } } }));
  await editor(page, '$$\n\n$$');
  const view = page.locator('.cm-editor').first();
  await expect(view).toHaveAttribute('data-vim-mode', 'normal');
  await page.evaluate(() => window.renderHarness.cursor(0, 3));
  await page.keyboard.press('i');
  await page.keyboard.type('dd');
  await page.keyboard.press('Meta+z');
  await expect.poll(() => source(page)).toBe('$$\ndd\n$$');
  await page.keyboard.press('Meta+Shift+z');
  await expect.poll(() => source(page)).toBe('$$\n\\dd\n$$');
  await page.keyboard.type(' \\alph');
  await expect(page.getByRole('option', { name: /alpha/ }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(view).toHaveAttribute('data-vim-mode', 'insert');
  await page.keyboard.press('Escape');
  await expect(view).toHaveAttribute('data-vim-mode', 'normal');
});

test('nested quote keeps every display, align and row prefix', async ({ page }) => {
  await editor(page, '');
  await page.keyboard.type('> > ');
  await page.keyboard.type('dm');
  await expect.poll(() => source(page)).toBe('> > \\[\n> > \n> > \\]');
  await page.keyboard.type('align');
  await expect.poll(() => source(page)).toBe('> > \\[\n> > \\begin{align}\n> > \n> > \n> > \n> > \\end{align}\n> > \\]');
  await page.keyboard.type('x& y');
  await expect.poll(() => source(page)).toContain('> > x\\\\\n> > \n> > y');
});
