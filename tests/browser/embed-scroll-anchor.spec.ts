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
