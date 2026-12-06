import { test, expect } from './test';
import { installFramePresentation } from '../../packages/markdown-core/src/framePresentation';

test('formatting leaves one empty final line and the final table can be followed by prose', async ({ page }) => {
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  const formatted = await page.evaluate(async () => {
    const { formatText, compileFormattingSettings } = await import('/src/lib/writing/format.ts');
    const settings = compileFormattingSettings({});
    const text = formatText('| Head |\n|---|\n| row |\n\n\n\n', 'fixture.md', {}, settings);
    window.renderHarness.reset(text);
    return text;
  });
  expect(formatted).toBe('| Head |\n|---|\n| row |\n\n');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(formatted);
  await page.evaluate(() => { window.renderHarness.cursor(0, window.renderHarness.source(0).length); window.renderHarness.focus(0); });
  await page.keyboard.type('Below');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(formatted + 'Below');
  await expect(page.locator('[data-slot="0"] tbody tr')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '在表格后继续编辑' })).toHaveCount(0);
});

for (const enabled of [true, false]) test(`TeX delimiter replacement follows the setting (${enabled}) and is undoable`, async ({ page }) => {
  await page.route('**/api/writing', route => route.fulfill({ json: { version: 1,
    latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippets: '[]', snippetVariables: '{}', pairedMathDelimiters: enabled },
    linter: {}, hotkeys: {} } }));
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { ensureWriting } = await import('/src/lib/writing/config.ts'); await ensureWriting();
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { nativeWritingExtensions } = await import('/src/lib/writing/extensions.ts');
    window.renderHarness.reset('\\(x+1\\)');
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('\\(x+1\\)');
  await page.evaluate(async () => {
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { nativeWritingExtensions } = await import('/src/lib/writing/extensions.ts');
    const view = window.renderHarness.view(0)!; view.dispatch({ effects: StateEffect.appendConfig.of(nativeWritingExtensions()) });
    window.renderHarness.cursor(0, 1, 2); window.renderHarness.focus(0);
  });
  await page.keyboard.type('[');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(enabled ? '\\[x+1\\]' : '\\[(]x+1\\)');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('\\(x+1\\)');
});

test('HTML height and custom-element fonts follow document presets while a full-width ID stays horizontal', async ({ page }) => {
  await page.route('**/sample.html?*', route => {
    const token = new URL(route.request().url()).searchParams.get('resizeToken');
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><d-text style="font-size:9px">Body</d-text><p>${'Long paragraph '.repeat(100)}</p><script>(${installFramePresentation.toString()})(${JSON.stringify(token)});</script></body></html>` });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  const htmlSource = '![[/sample.html|#height=300]] ^html-full-width-example\n\nend';
  await page.evaluate(source => window.renderHarness.reset(source), htmlSource);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(htmlSource);
  await page.evaluate(async () => {
    const { StateEffect, Prec } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { renderContext, contextOf } = await import('/src/lib/renderContext.ts');
    const view = window.renderHarness.view(0)!;
    view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(renderContext.of({ ...contextOf(view), allowHtmlExecution: true, allowScriptExecution: true }))) });
    window.renderHarness.cursor(0, view.state.doc.length);
  });
  const wrap = page.locator('[data-slot="0"] .cm-html-attachment');
  await expect(wrap.locator('.cm-html-content')).toHaveCSS('height', '300px');
  const font = await page.locator('[data-slot="0"] .cm-content').evaluate(node => getComputedStyle(node).fontSize);
  await expect(wrap.frameLocator('iframe').locator('d-text')).toHaveCSS('font-size', font);
  const id = page.locator('[data-slot="0"] .cm-blockid');
  await expect(id).toHaveText('^html-full-width-example');
  const bounds = await id.boundingBox(); expect(bounds!.width).toBeGreaterThan(100); expect(bounds!.height).toBeLessThan(40);
  await expect(wrap.locator('.cm-image-resize')).toHaveCount(8);
  const handle = wrap.locator('.cm-image-resize-bottom'), box = await handle.boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.move(box!.x + box!.width / 3, box!.y + box!.height / 2); await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 3, box!.y + 65, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Shift');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).not.toContain('#height=300');
  await expect(wrap.frameLocator('iframe').locator('d-text')).toHaveCSS('font-size', font);
});

test('macOS guest repair waits for editable focus after window focus and preserves the selection', async ({ page }) => {
  await page.goto('/__render-test');
  await page.evaluate(async () => {
    const { installImeRefresh } = await import('/@fs/Users/meta/Developer/Shale/desktop/src/webViewerImeRefresh.ts');
    document.body.innerHTML = '<input id="field" value="selection"><input id="other">';
    (window as any).repairFocuses = 0;
    document.querySelector('#field')!.addEventListener('focus', () => (window as any).repairFocuses++);
    installImeRefresh('darwin', true);
    window.dispatchEvent(new Event('focus'));
  });
  await page.locator('#field').evaluate((field: HTMLInputElement) => { field.focus(); field.setSelectionRange(2, 5); });
  await expect.poll(() => page.evaluate(() => (window as any).repairFocuses)).toBe(2);
  await expect(page.locator('#field')).toBeFocused();
  expect(await page.locator('#field').evaluate((field: HTMLInputElement) => [field.selectionStart, field.selectionEnd])).toEqual([2, 5]);
});
