import { test, expect } from './test';

for (const context of ['body', 'quote', 'callout']) {
  for (const longCaption of [false, true]) test(`column add control follows the table grid: ${context}, ${longCaption ? 'wrapped caption' : 'number only'}`, async ({ page }, info) => {
    await page.goto('/__render-test');
    await page.waitForFunction(() => !!window.renderHarness);
    const prefix = context === 'body' ? '' : '> ';
    const source = (context === 'callout' ? '> [!note] Table\n>\n' : '') + [
      ...(longCaption ? ['[|Measurements energy-balance ' + 'with a long title '.repeat(8) + ']'] : []),
      '| 因素 | 一般变化趋势 |',
      '| --- | --- |',
      '| 金属氧化态 | 同类体系中，氧化态升高通常使 $\\Delta$ 增大 |',
      '| 金属所处周期 | 同族，相似体系中通常 $3d < 4d < 5d$ |',
      '| 配位构型 | 可比较体系中通常 $\\Delta_t < \\Delta_o$ |',
    ].map(line => prefix + line).join('\n') + '\n\nend';
    await page.evaluate(source => window.renderHarness.reset(source), source);
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
    await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
    const frame = page.locator('[data-slot="0"] .cm-table-frame');
    const add = frame.locator(':scope > .cm-table-addcol');
    for (const [width, fontSize] of [[1480, 18], [820, 32], [1480, 18]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('[data-slot="0"]').evaluate((host, size) => host.style.setProperty('--font-text-size', `${size}px`), fontSize);
      await expect.poll(() => frame.evaluate(frame => {
        const table = frame.querySelector('table')!;
        const first = table.rows[0].getBoundingClientRect();
        const last = table.rows[table.rows.length - 1].getBoundingClientRect();
        const control = frame.querySelector('.cm-table-addcol')!.getBoundingClientRect();
        return Math.max(Math.abs(control.top - first.top), Math.abs(control.bottom - last.bottom));
      })).toBeLessThanOrEqual(1);
      await expect(add).toHaveCSS('width', '14px');
    }
    await frame.hover();
    await page.screenshot({ path: info.outputPath('table-controls.png') });
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
    await add.click();
    await expect(frame.locator('thead th')).toHaveCount(3);
    await page.evaluate(() => window.renderHarness.undo(0));
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  });
}
