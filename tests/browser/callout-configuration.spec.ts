import { expect, test } from './test';
import { parseCalloutConfiguration } from '../../packages/markdown-core/src/calloutConfiguration';

const source = '> [!proof]+ 关于能量守恒的证明\n> 自定义标题保留原文，类型标签始终可见。\n> $$\n> E = mc^2\n> $$\n\n> [!tip]\n> 没有自定义标题时，只显示类型标签。\n\n> [!note]+ 外层笔记\n> 普通正文与内层类型独立。\n> > [!proof]+ 内层证明\n> > $a^2+b^2=c^2$\n\nEnd';
const types = (slot = 0) => `[data-slot="${slot}"] .cm-callout-type`;

test.describe('external configuration validation', () => {
test.use({ expectedErrors: ['400 (Bad Request)'] });
test('external configuration notifications update existing editors and preserve source, CSS and last-valid state', async ({ page }) => {
  const documentSource = source + '\n\n> [!my-result] 自定义类型\n> body';
  let content = '{"types":{}}', bad = false;
  await page.route('**/api/callouts', route => bad
    ? route.fulfill({ status: 400, json: { error: 'Callout 配置第 1 行：测试格式错误' } })
    : route.fulfill({ json: { source: { path: 'callouts.jsonc', content, exists: true, vault: 'browser-fixture', revision: content }, configuration: parseCalloutConfiguration(content) } }));
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async text => {
    const h = window.renderHarness; h.reset(text);
    const { initializeCalloutConfiguration } = await import('/src/lib/calloutConfiguration.ts');
    (window as unknown as { stopCalloutConfig: () => void }).stopCalloutConfig = initializeCalloutConfiguration(() => {});
  }, documentSource);
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(documentSource);
  await page.evaluate(length => window.renderHarness.cursor(0, length), documentSource.length);
  await expect(page.locator(types())).toHaveText(['Proof 0-1', 'Tip 0-1', 'Note 0-1', 'Proof 0-2', 'My result 0-1']);
  await page.addStyleTag({ content: '.callout[data-callout="tip"] { --callout-color: 1, 2, 3; --callout-icon: lucide-anchor; }' });
  content = '// no rebuild\n' + JSON.stringify({ types: {
    proof: { label: 'Proof · 证明', color: '#8040c0', icon: 'lucide-book-open' }, note: { label: 'Observation' },
    'my-result': { label: 'Result', color: 'var(--callout-proof)', icon: '<svg viewBox="0 0 24 24" onload="alert(1)"><circle class="custom-result-dot" cx="12" cy="12" r="4"/></svg>' },
  } });
  const notify = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('vault-configuration-changed', { detail: { path: '.shale/callouts.jsonc', event: 'change' } })));
  await notify();
  for (const slot of [0, 1]) {
    await expect(page.locator(types(slot))).toHaveText(['Proof · 证明 0-1', 'Tip 0-1', 'Observation 0-1', 'Proof · 证明 0-2', 'Result 0-1']);
    await expect(page.locator(`[data-slot="${slot}"] .md-callout[data-callout="proof"] > .md-callout-title`).first()).toHaveCSS('color', 'rgb(128, 64, 192)');
    await expect(page.locator(`[data-slot="${slot}"] .md-callout[data-callout="tip"] > .md-callout-title`)).toHaveCSS('color', 'rgb(1, 2, 3)');
    await expect(page.locator(`[data-slot="${slot}"] .md-callout[data-callout="proof"] > .md-callout-title svg[data-lucide="book-open"]`)).toHaveCount(2);
    await expect(page.locator(`[data-slot="${slot}"] .md-callout-title`).first()).toContainText('关于能量守恒的证明');
    const custom = page.locator(`[data-slot="${slot}"] .md-callout[data-callout="my-result"] > .md-callout-title`);
    await expect(custom).toHaveCSS('color', 'rgb(34, 197, 94)');
    await expect(custom.locator('svg .custom-result-dot')).toHaveCount(1);
    expect(await custom.locator('.cm-callout-icon svg').getAttribute('onload')).toBeNull();
  }
  bad = true; await notify();
  await expect.poll(() => page.evaluate(async () => (await import('/src/lib/calloutConfiguration.ts')).calloutConfigurationSnapshot().error)).toContain('测试格式错误');
  await expect(page.locator(types()).first()).toHaveText('Proof · 证明 0-1');
  bad = false; content = '{"types":{}}'; await notify();
  await expect(page.locator(types()).first()).toHaveText('Proof 0-1');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(documentSource);
  await page.evaluate(() => window.renderHarness.save(0));
  // Presentation updates never dirty the note or create a save payload.
  expect(await page.evaluate(() => window.renderHarness.writes)).toEqual([]);
  content = '{"types":{"proof":{"label":"Another label"}}}'; await notify();
  await expect(page.locator(types()).first()).toHaveText('Another label 0-1');
  await page.evaluate(() => window.dispatchEvent(new Event('vault-changed')));
  await expect(page.locator(types()).first()).toHaveText('Proof 0-1');
  await page.evaluate(() => (window as unknown as { stopCalloutConfig: () => void }).stopCalloutConfig());
});
});

test('real callout layout preview in light and dark themes', async ({ page }, info) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.setViewportSize({ width: 1480, height: 1100 });
  await page.evaluate(text => window.renderHarness.reset(text), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(source);
  await page.evaluate(length => window.renderHarness.cursor(0, length), source.length);
  await page.addStyleTag({ content: '[data-slot] { height: 1050px !important; }' });
  await page.evaluate(() => document.fonts.ready);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.querySelector('.theme-light, .theme-dark')!.className = 'theme-' + theme; }, theme);
    await expect(page.locator('[data-slot="0"] mjx-container[jax="SVG"]')).toHaveCount(2);
    await expect(page.locator(types())).toHaveText(['Proof 0-1', 'Tip 0-1', 'Note 0-1', 'Proof 0-2']);
    await expect(page.locator('[data-slot="0"] .cm-line').filter({ hasText: /^End$/ })).toBeInViewport();
    await page.locator('[data-slot="0"]').screenshot({ path: info.outputPath('callout-preview-' + theme + '.png') });
  }
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});
