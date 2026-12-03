import { test, expect } from './test';
import type { Page } from '@playwright/test';

const properties = '---\naliases: []\ntags: []\ndate created: 2026 11 29 02:49\ndate modified: 2026 12 2 18:27\n---\n';
const body = '\n# Body\n\nfirst **bold** line\n\n```js-widget\ncontainer.textContent = "graph";\n```\n\nlast line';
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
async function mount(page: Page, source: string) {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => window.renderHarness.focus(0));
}
const selection = (page: Page) => page.evaluate(async () => {
  const { EditorView } = await import('/node_modules/.vite/deps/@codemirror_view.js');
  const view = EditorView.findFromDOM(document.querySelector('[data-slot="0"] .cm-editor')!)!;
  const range = view.state.selection.main;
  return { from: range.from, to: range.to, text: view.state.sliceDoc(range.from, range.to) };
});
for (const mode of ['live', 'source', 'reading'] as const) {
  test(`${mode}: repeated primary select-all selects only source body, including offscreen code`, async ({ page }) => {
    await mount(page, properties + body);
    await page.evaluate(mode => window.renderHarness.mode(0, mode), mode);
    await expect(page.locator('[data-slot="0"] [data-mode]').first()).toHaveAttribute('data-mode', mode);
    await page.evaluate(() => window.renderHarness.focus(0));
    for (let n = 0; n < 2; n++) {
      await page.keyboard.press(`${primary}+a`);
      expect(await selection(page)).toEqual({ from: properties.length, to: properties.length + body.length, text: body });
    }
    if (mode !== 'reading') {
      await page.keyboard.insertText('replacement');
      expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(properties + 'replacement');
      await page.keyboard.press(`${primary}+z`);
      expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(properties + body);
      await page.keyboard.press(`${primary}+Shift+Z`);
      expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(properties + 'replacement');
    }
  });
}

test('native select-all bridge updates CodeMirror synchronously before the following copy/cut', async ({ page }) => {
  await mount(page, properties + body);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(async () => {
    const { dispatchNativeEdit } = await import('/src/lib/nativeEditShortcuts.ts');
    (window as any).nativeEditCalls = [];
    (window as any).shaleDesktop = { platform: navigator.platform.includes('Mac') ? 'darwin' : 'win32',
      runEditAction: async (action: string) => { (window as any).nativeEditCalls.push(action); } };
    window.addEventListener('keydown', event => {
      if (event.key.toLowerCase() === 'a' && dispatchNativeEdit(event)) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
  });
  await page.keyboard.press(`${primary}+a`);
  await page.keyboard.press(`${primary}+c`);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(body);
  await page.keyboard.press(`${primary}+x`);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(properties);
  expect(await page.evaluate(() => (window as any).nativeEditCalls)).toEqual([]);
});

test('without properties all source is selected; properties-only notes have an empty body selection', async ({ page }) => {
  await mount(page, body);
  await page.keyboard.press(`${primary}+a`);
  expect((await selection(page)).text).toBe(body);
  await page.evaluate(source => { window.renderHarness.reset(source); window.renderHarness.focus(0); }, properties);
  await page.keyboard.press(`${primary}+a`);
  expect(await selection(page)).toEqual({ from: properties.length, to: properties.length, text: '' });
});

for (const mode of ['normal', 'insert', 'visual'] as const) {
  test(`Vim ${mode}: Command selects body and leaves metadata unchanged`, async ({ page }) => {
    test.skip(process.platform !== 'darwin', 'Mac Command is independent of Vim Control chords');
    await mount(page, properties + body);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { vimEnabled: true, vimInputMethod: false } } })));
    const editor = page.locator('[data-slot="0"] .cm-editor');
    await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
    await page.evaluate(position => { window.renderHarness.cursor(0, position); window.renderHarness.focus(0); }, properties.length + 3);
    if (mode === 'insert') await page.keyboard.press('i');
    if (mode === 'visual') await page.keyboard.press('v');
    await expect(editor).toHaveAttribute('data-vim-mode', mode);
    await page.keyboard.press('Meta+a');
    expect((await selection(page)).text).toBe(body);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(properties + body);
  });
}

test('desktop menu selects the body while ordinary fields retain native select-all', async ({ page }) => {
  await mount(page, properties + body);
  await page.evaluate(async () => {
    const { registerEditor } = await import('/src/lib/activeEditor.ts');
    const { EditorView } = await import('/node_modules/.vite/deps/@codemirror_view.js');
    const view = EditorView.findFromDOM(document.querySelector('[data-slot="0"] .cm-editor')!)!;
    registerEditor(view, { undo: () => false, redo: () => false }); view.focus();
    (window as any).shaleDesktop = { runAction: async (action: string) => { (window as any).menuAction = action; } };
    const { runDesktopAction } = await import('/src/lib/desktopActions.ts');
    await runDesktopAction('native:select-all');
  });
  expect((await selection(page)).text).toBe(body);
  await page.evaluate(async () => {
    const field = document.createElement('input'); field.id = 'property-value'; field.value = 'aliases value'; document.body.append(field); field.focus();
    const { runDesktopAction } = await import('/src/lib/desktopActions.ts');
    await runDesktopAction('native:select-all');
  });
  expect(await page.evaluate(() => (window as any).menuAction)).toBe('native:select-all');
  expect((await selection(page)).text).toBe(body);
});
