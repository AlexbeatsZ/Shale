import type { Page } from '@playwright/test';
import { test, expect } from './test';

const formula = String.raw`\[\boxed{ x= \sum_{i=1}^{n} a_i }\]`;
const raw = ['# Title', '', 'Before', '\\[y=2\\]', '---', formula, '', 'After', ''].join('\n');
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';

// Chromium must actually compose and let CodeMirror measure the resulting DOM.
// A synthetic compositionstart or ordinary typing alone missed this failure.
async function afterMeasure(page: Page) {
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

for (const [vim, pending] of [[false, false], [true, false], [true, true]]) {
  test(`IME input immediately before a display formula survives undo and redo (Vim ${vim}, pending ${pending})`, async ({ page }) => {
    await page.route('**/api/settings/**', route => route.fulfill({ json: { ui: { vimEnabled: vim, vimInputMethod: false } } }));
    await page.route('**/api/writing', route => route.fulfill({ json: { version: 1,
      latex: { snippets: '[]', snippetVariables: '{}', mathPreviewEnabled: true, mathPreviewLivePreviewDisplay: true },
      linter: {}, hotkeys: {} } }));
    await page.goto('/__render-test');
    await page.waitForFunction(() => !!window.renderHarness);
    await page.evaluate(async raw => {
      const { ensureVimSettings } = await import('/src/lib/vimSettings.ts');
      await ensureVimSettings();
      window.renderHarness.reset(raw);
    }, raw);
    const view = page.locator('[data-slot="0"] .cm-editor').first();
    await expect(view).toBeVisible();
    if (vim) await expect(view).toHaveAttribute('data-vim-mode', 'normal');
    await page.evaluate(pos => {
      window.renderHarness.cursor(0, pos); window.renderHarness.focus(0);
    }, raw.indexOf(formula));
    if (vim) await page.keyboard.press('i');
    const dev = await page.context().newCDPSession(page);
    const source = () => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString());
    const edited = raw.replace(formula, 'f' + formula);
    await dev.send('Input.imeSetComposition', { text: 'f', selectionStart: 1, selectionEnd: 1 });
    await expect.poll(source).toBe(edited);
    await afterMeasure(page);
    if (!pending) await dev.send('Input.insertText', { text: 'f' });
    await expect.poll(source).toBe(edited);
    await page.keyboard.press(primary + '+z');
    await expect.poll(source).toBe(raw);
    if (!pending) {
      await page.keyboard.press(primary + '+Shift+Z');
      await expect.poll(source).toBe(edited);
    }
    await expect(view).toBeVisible();
    await expect(page.locator('[data-slot="1"] .cm-editor').first()).toBeVisible();
  });
}

for (const side of ['before', 'after'] as const) {
  test(`changing IME candidates ${side} a formula keeps source intact`, async ({ page }) => {
    await page.goto('/__render-test');
    await page.waitForFunction(() => !!window.renderHarness);
    const pos = raw.indexOf(formula) + (side === 'after' ? formula.length : 0);
    await page.evaluate(raw => window.renderHarness.reset(raw), raw);
    const source = () => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString());
    await expect.poll(source).toBe(raw);
    await page.evaluate(pos => { window.renderHarness.cursor(0, pos); window.renderHarness.focus(0); }, pos);
    const dev = await page.context().newCDPSession(page);
    for (const text of ['f', 'fa', 'fan']) {
      await dev.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      await expect.poll(source).toBe(raw.slice(0, pos) + text + raw.slice(pos));
      await afterMeasure(page);
    }
    await dev.send('Input.insertText', { text: '泛' });
    await expect.poll(source).toBe(raw.slice(0, pos) + '泛' + raw.slice(pos));
    await page.keyboard.press(primary + '+z');
    await expect.poll(source).toBe(raw);
  });
}
