import { test, expect } from './test';
import type { Page } from '@playwright/test';

const htmlComments = Array.from({ length: 32 }, (_, i) => `<!-- line ${i} -->`).join('\n');
const sampleSource = [
  'TOP start abc',
  '',
  '~~~html',
  '<div style="height:180px">A small diagram</div>',
  htmlComments,
  '~~~',
  '',
  'BOTTOM finish xyz',
  '',
  'Next paragraph',
].join('\n');

async function mountLiveHtml(page: Page, source: string) {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async (source) => {
    const { mountMarkdownFragment } = await import('/src/components/MarkdownFragment.tsx');
    const host = document.createElement('section');
    host.id = 'pointer-selection-fixture';
    host.className = 'theme-light';
    host.style.cssText = 'position:fixed;inset:0;overflow:auto;padding:24px;background:white;z-index:9999';
    document.body.prepend(host);
    mountMarkdownFragment(host, source, {
      id: 'pointer-selection.md',
      mode: 'live',
      context: {
        sourcePath: 'pointer-selection.md',
        allowScriptExecution: true,
        allowHtmlExecution: true,
        openLink() {},
        openMenu() {},
        rawUrl: (p: string) => p,
        files: () => [],
        tags: async () => [],
        properties: async () => [],
        propertyTypes: () => ({}),
        setPropertyType: async () => ({}),
        renderEmbed: async () => null,
      },
    });
  }, source);
  await expect(page.locator('#pointer-selection-fixture .cm-editor').first()).toBeVisible();
}

async function getFixtureView(page: Page) {
  return page.locator('#pointer-selection-fixture .cm-content').first();
}

test('Shift+click with 1px mouse move across rendered HTML keeps exact logical selection without layout jump', async ({ page }) => {
  await mountLiveHtml(page, sampleSource);
  const fixture = page.locator('#pointer-selection-fixture');
  await fixture.locator('.cm-html-render-btn').click();
  const frame = fixture.locator('.cm-html-preview.is-rendered iframe');
  await expect(frame).toHaveCount(1);
  await expect.poll(() => frame.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBeGreaterThanOrEqual(170);

  const content = await getFixtureView(page);
  const targetOffset = sampleSource.indexOf('BOTTOM finish xyz') + 4; // after "BOTT"
  const topAnchor = 2;
  const topHead = sampleSource.indexOf('\n');
  await content.evaluate((el, { anchor, head }) => {
    const view = (el as unknown as { cmTile: { view: import('@codemirror/view').EditorView } }).cmTile.view;
    view.focus();
    view.dispatch({ selection: { anchor, head } });
  }, { anchor: topAnchor, head: topHead });

  const before = await content.evaluate((el, pos) => {
    const view = (el as unknown as { cmTile: { view: import('@codemirror/view').EditorView } }).cmTile.view;
    const coords = view.coordsAtPos(pos)!;
    return { x: coords.left + 1, y: (coords.top + coords.bottom) / 2, bottomTop: coords.top };
  }, targetOffset);

  await page.keyboard.down('Shift');
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.evaluate(() => new Promise(r => requestAnimationFrame(r)));
  await page.mouse.move(before.x + 1, before.y);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(r)));
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  const after = await content.evaluate((el, pos) => {
    const view = (el as unknown as { cmTile: { view: import('@codemirror/view').EditorView } }).cmTile.view;
    const sel = view.state.selection.main;
    const coords = view.coordsAtPos(pos)!;
    return {
      anchor: sel.anchor,
      head: sel.head,
      selected: view.state.sliceDoc(sel.from, sel.to),
      doc: view.state.doc.toString(),
      bottomTop: coords.top,
      lineCount: view.dom.querySelectorAll('.cm-line').length,
    };
  }, targetOffset);

  expect(after.anchor).toBe(topAnchor);
  expect(after.head).toBe(targetOffset);
  expect(after.selected).toBe(sampleSource.slice(topAnchor, targetOffset));
  expect(after.doc).toBe(sampleSource);
  // Full-block coverage keeps the HTML block rendered without unfolding 32 source lines or pushing BOTTOM down.
  expect(Math.abs(after.bottomTop - before.bottomTop)).toBeLessThanOrEqual(4);
  expect(after.lineCount).toBeLessThan(15);
  await expect(frame).toHaveCount(1);
});

test('typing above a rendered HTML fence preserves the live iframe without reloading or collapsing', async ({ page }) => {
  await mountLiveHtml(page, sampleSource);
  const fixture = page.locator('#pointer-selection-fixture');
  await fixture.locator('.cm-html-render-btn').click();
  const frame = fixture.locator('.cm-html-preview.is-rendered iframe');
  await expect(frame).toHaveCount(1);
  await expect.poll(() => frame.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBeGreaterThanOrEqual(170);

  const handle = (await frame.elementHandle())!;
  const initialHeight = await handle.evaluate(el => Math.round(el.getBoundingClientRect().height));
  const content = await getFixtureView(page);

  await content.evaluate((el) => {
    const view = (el as unknown as { cmTile: { view: import('@codemirror/view').EditorView } }).cmTile.view;
    view.focus();
    view.dispatch({ selection: { anchor: 3 } });
  });
  await page.keyboard.type(' typing above');
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

  expect(await handle.evaluate(el => el.isConnected)).toBe(true);
  expect(await handle.evaluate(el => Math.round(el.getBoundingClientRect().height))).toBe(initialHeight);
});
