import { test, expect } from './test';

test('electrode table restores every formula and reaction without modifying the note in either view', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  const source = ['| 电极类型 | 电极组成 | 还原反应 |', '|---|---|---|',
    String.raw`| 金属-金属离子电极 | \(\ce{Zn^2+ | Zn}\) | \(\ce{Zn^2+ + 2e- -> Zn}\) |`,
    String.raw`| 氢电极 | \(\ce{H+ | H2 | Pt}\) | \(\ce{2H+ + 2e- -> H2}\) |`,
    String.raw`| 量子 | $\langle a|H|b\rangle$ | $P(A|B)$ |`, '', 'Tail'].join('\n');
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  for (const slot of [0, 1]) {
    const table = page.locator(`[data-slot="${slot}"] .cm-table`);
    await expect(table.locator('tbody tr')).toHaveCount(3);
    await expect(table.locator('tbody td')).toHaveCount(9);
    await expect(table.locator('tbody td mjx-container')).toHaveCount(6);
    await expect(table.locator('mjx-merror, [data-mml-node="merror"]')).toHaveCount(0);
    await expect(table.locator('tbody tr').first().locator('td').last().locator('mjx-container')).toHaveCount(1);
  }
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  expect(await page.evaluate(() => window.renderHarness.writes)).toEqual([]);
});
