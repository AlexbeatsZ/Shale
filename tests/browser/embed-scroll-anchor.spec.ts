import { test, expect } from './test';

// A same-note formula embed re-renders on every edit (its equation revision follows the note
// version). While MathJax finished, the fresh fragment was one line shorter; with the embed
// above the visible top, CodeMirror's scroll anchor then pushed the page down a line per key.
test('typing below a same-note formula embed does not scroll the page', async ({ page }) => {
  const filler = (count: number, tag: string) => Array.from({ length: count }, (_, i) => `${tag} paragraph ${i} with enough words to wrap a little.`).join('\n\n');
  const source = `$$\\boxed{\\eta=-\\frac{RT}{\\alpha zF}\\ln\\frac{|i|}{i_0}}$$ ^eq-one\n\n${filler(30, 'Lead')}\n\n![[^eq-one]]\n\n${filler(12, 'Near')}\n\nEdit here\n\n${filler(60, 'Tail')}`;
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.addStyleTag({ content: '[data-slot]{flex-shrink:0;width:720px!important}' });
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await page.evaluate(() => window.renderHarness.mode(0, 'live'));
  const slot = page.locator('[data-slot="0"]');
  const embed = slot.locator('.cm-note-embed');
  const at = source.indexOf('Edit here') + 'Edit here'.length;
  await page.evaluate(at => window.renderHarness.cursor(0, at), at);
  // Bring the embed into CodeMirror's viewport, let it render, then park it just above the visible top.
  await slot.locator('.cm-content').first().evaluate((content, pos) => {
    const view = (content as unknown as { cmTile: { view: import('@codemirror/view').EditorView } }).cmTile.view;
    view.scrollDOM.scrollTop = view.lineBlockAt(pos).top; view.requestMeasure();
  }, source.indexOf('![[^eq-one]]'));
  await expect(embed.locator('mjx-container')).toHaveCount(1);
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await slot.locator('.cm-scroller').first().evaluate(scroller => {
    const embed = scroller.querySelector<HTMLElement>('.cm-note-embed')!;
    scroller.scrollTop += embed.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + 120;
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(embed).toHaveCount(1);
  const content = slot.locator('.cm-content').first();
  await content.focus();
  const scrollTop = () => slot.locator('.cm-scroller').first().evaluate(scroller => scroller.scrollTop);
  const before = await scrollTop();
  for (const key of 'abcdefgh') {
    await page.keyboard.type(key);
    await page.waitForTimeout(60);
  }
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => window.renderHarness.source(0))).toContain('Edit hereabcdefgh');
  expect(Math.abs(await scrollTop() - before)).toBeLessThanOrEqual(2);
  await expect(embed.locator('mjx-container')).toHaveCount(1);
});

test('a page reference keeps its reader and shows the final line after scrolling', async ({page}) => {
  await page.goto('/__render-test');
  await page.waitForFunction(()=>!!window.renderHarness);
  await page.evaluate(()=>{
    window.renderHarness.notes({'page.md':'开头\n\n'+'正文\n\n'.repeat(60)+'引用最后一行'});
    window.renderHarness.reset('intro\n\n![[page]]\n\n'+'ordinary line\n\n'.repeat(260));
  });
  const slot=page.locator('[data-slot="0"]');
  const child=slot.locator('.cm-note-embed .cm-editor').first();
  await expect(child).toBeVisible();
  const initial=await child.elementHandle();
  await page.evaluate(()=>window.renderHarness.scroll(0,12000));
  await expect.poll(()=>page.evaluate(()=>window.renderHarness.view(0)!.viewport.from)).toBeGreaterThan(0);
  expect(await initial!.evaluate(node=>node.isConnected)).toBe(true);
  await page.evaluate(()=>window.renderHarness.scroll(0,0));
  await child.evaluate(el=>el.scrollIntoView({block:'end'}));
  await expect(child.getByText('引用最后一行')).toBeInViewport();
  await expect(child.locator('.cm-content').first()).toHaveCSS('font-family',await slot.locator('.cm-content').first().evaluate(el=>getComputedStyle(el).fontFamily));
});

test('scrolling back up keeps referenced diagrams mounted', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(() => {
    window.renderHarness.notes({ 'diagrams.md': [
      '~~~svg', '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260"><text x="10" y="40">S1</text></svg>',
      '~~~', '^svg-ladder', '', '~~~mermaid', 'flowchart LR', 'A-->B', '~~~', '^mermaid-steps',
    ].join('\n') });
    window.renderHarness.reset('intro\n\n![[^svg-ladder]]\n\n![[^mermaid-steps]]\n\n' + 'ordinary line\n\n'.repeat(260));
  });
  const slot = page.locator('[data-slot="0"]');
  const frame = slot.locator('.cm-note-embed iframe[title="SVG"]');
  const graph = slot.locator('.cm-note-embed .cm-mermaid > div > svg');
  await expect(frame).toBeVisible();
  await expect(graph).toBeVisible();
  const initial = await Promise.all([frame.elementHandle(), graph.elementHandle()]);
  for (const top of [8000, 0, 6200, 0]) {
    await page.evaluate(top => window.renderHarness.scroll(0, top), top);
    await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)!.viewport.from > 0)).toBe(top > 0);
    for (const handle of initial) expect(await handle!.evaluate(el => el.isConnected)).toBe(true);
  }
  await expect(frame).toBeInViewport();
});

test('inserting a diagram and moving across its source retains the loaded drawing', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(() => {
    const h = window.renderHarness;
    h.notes({ 'sketch.md': '~~~svg\n<svg viewBox="0 0 400 200"><text x="5" y="40">$x$</text></svg>\n~~~\n^svg-new' });
    h.reset('start\n\n\n\nend');
  });
  await page.waitForFunction(() => window.renderHarness.view(0)?.state.doc.length === 12);
  await page.evaluate(() => {
    const h = window.renderHarness;
    h.cursor(0, 7);
    h.edit(0, [{ from: 7, to: 7, insert: '![[^svg-new]]' }]);
  });
  const frame = page.locator('[data-slot="0"] .cm-note-embed iframe[title="SVG"]');
  await expect(frame).toHaveCSS('opacity', '1');
  const handle = (await frame.elementHandle())!;
  const height = await handle.evaluate(el => el.clientHeight);
  expect(height).toBeGreaterThan(50);
  for (const pos of [0, 11, 0]) {
    await page.evaluate(pos => window.renderHarness.cursor(0, pos), pos);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await handle.evaluate(el => el.isConnected && el.clientHeight)).toBe(height);
  }
});
