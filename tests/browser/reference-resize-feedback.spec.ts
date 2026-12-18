import { test, expect } from './test';
import { installFramePresentation } from '../../packages/markdown-core/src/framePresentation';

for (const scope of ['~', 'target.md', '']) test(`number prefix 6-1 includes later numbers with and without identities: ${scope || 'global'}`, async ({ page }) => {
  const formulas = Array.from({ length: 6 }, (_, n) => '# Chapter ' + (n + 1)).join('\n\n') + '\n\n'
    + Array.from({ length: 13 }, (_, n) => '$$x=' + (n + 1) + '$$' + (n === 10 ? ' ^eq-eleven' : '')).join('\n\n');
  await page.route('**/api/content-targets?**', route => route.fulfill({ json: {
    targets: [{ id: 'eq-eleven', kind: 'equation', label: 'Eq. (6-11)', path: 'target.md' }],
    equations: [1, 10, 12, 13].map(n => ({ from: formulas.indexOf('$$x=' + n + '$$'), tex: 'x=' + n, number: '6-' + n, heading: 'Chapter 6', path: 'target.md' })),
  } }));
  await page.route('**/api/resolve?**', route => route.fulfill({ json: { status: 'resolved', path: 'target.md', targetOccurrences: [{ path: 'target.md', valid: true }] } }));
  await page.route('**/api/files/content?**', route => route.fulfill({ json: { path: 'target.md', content: formulas, revision: 'fixture', vault: 'browser-fixture', encoding: 'utf8' } }));
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  const source = (scope === '~' ? formulas : '') + '\n\nend\n\n';
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => { window.renderHarness.cursor(0, window.renderHarness.source(0).length); window.renderHarness.focus(0); });
  await page.keyboard.type('[[' + scope + '^6-1');
  await expect(page.locator('.suggestion-title')).toHaveCount(5);
  for (const number of [1, 10, 11, 12, 13]) await expect(page.locator('.suggestion-title').filter({ hasText: '(6-' + number + ')' })).toHaveCount(1);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source + '[[' + scope + '^6-1]]');
  await page.locator('.suggestion-title').filter({ hasText: '(6-11)' }).click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source + '[[^eq-eleven]]');
});

test('HTML resize changes the visible card boundary during drag, commits, and undoes', async ({ page }) => {
  const html = `<!doctype html><html><head><style>.card{border:1px solid #aaa;border-radius:18px;padding:12px;display:flex;flex-direction:column;gap:12px}.card svg{width:100%;height:auto;flex-shrink:0}</style></head><body><main id="interactive-root"><div class="card"><svg viewBox="0 0 340 250"><circle cx="170" cy="125" r="90" fill="#789"/></svg><label>Angle <input type="range" min="0" max="180" value="55"></label><p>${'Visible content '.repeat(30)}</p><button onclick="this.textContent='Changed'">Change</button></div></main></body></html>`;
  await page.route('**/card.html?*', route => {
    const token = new URL(route.request().url()).searchParams.get('resizeToken');
    return route.fulfill({ contentType: 'text/html', body: html.replace('</body>', () => `<script>(${installFramePresentation.toString()})(${JSON.stringify(token)});</script></body>`) });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  const source = '![[/card.html|#width=360#height=300]]\n\nend';
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(async () => {
    const { StateEffect, Prec } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { renderContext, contextOf } = await import('/src/lib/renderContext.ts');
    const view = window.renderHarness.view(0)!;
    view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(renderContext.of({ ...contextOf(view), allowHtmlExecution: true, allowScriptExecution: true }))) });
    window.renderHarness.cursor(0, view.state.doc.length);
  });
  const wrap = page.locator('[data-slot="0"] .cm-html-attachment'), frame = wrap.frameLocator('iframe'), card = frame.locator('.card');
  await expect(card).toHaveCSS('height', '300px');
  const before = await card.boundingBox();
  const handle = await wrap.locator('.cm-image-resize-bottom').boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + 4); await page.mouse.down();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + 84, { steps: 5 });
  await expect.poll(async () => (await card.boundingBox())!.height).toBeGreaterThan(before!.height + 70);
  await page.mouse.up(); await page.keyboard.up('Shift');
  await expect(card).toHaveCSS('height', '380px');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('#height=380');
  await frame.getByRole('button', { name: 'Change' }).click(); await expect(frame.getByRole('button', { name: 'Changed' })).toBeVisible();
  await page.evaluate(() => window.renderHarness.focus(0));
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(card).toHaveCSS('height', '300px');
});
