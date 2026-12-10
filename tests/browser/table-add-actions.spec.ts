import { expect, test } from './test';

const source = '[| Measurement]\n| Head | Other |\n| :--- | ---: |\n| value | untouched |\n\nTail';

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
});

for (const axis of ['row', 'column'] as const) test(`one pointer click adds a ${axis} while committing the current cell`, async ({ page }) => {
  const live = page.locator('[data-slot="0"]'), cell = live.locator('tbody td').first();
  await cell.click();
  const draft = cell.locator('.cm-content[contenteditable="true"]');
  await expect(draft).toBeFocused();
  await draft.press(process.platform === 'darwin' ? 'Meta+a' : 'Control+a');
  await page.keyboard.insertText('changed');
  // The local cell draft is deliberately not in the parent document yet.
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  const button = live.locator(axis === 'row' ? '.cm-table-addrow' : '.cm-table-addcol');
  await button.hover();
  expect(await button.evaluate(element => {
    const box = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  })).toBe(true);
  await button.click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('changed');
  await expect(live.locator(axis === 'row' ? '.cm-table tbody tr' : '.cm-table thead th')).toHaveCount(axis === 'row' ? 2 : 3);
  const updated = await page.evaluate(() => window.renderHarness.source(0));
  expect(updated).toContain('[| Measurement]');
  expect(updated).toContain('untouched');
  expect(updated).toContain('Tail');
  // The structural action is one undo step after the committed draft.
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('value', 'changed'));
});

test('repeated pointer activation and keyboard activation each add exactly one row', async ({ page }) => {
  const live = page.locator('[data-slot="0"]'), button = live.locator('.cm-table-addrow');
  for (let count = 2; count <= 4; count++) {
    await button.hover(); await button.click();
    await expect(live.locator('.cm-table tbody tr')).toHaveCount(count);
  }
  await button.focus();
  await button.press('Space');
  await expect(live.locator('.cm-table tbody tr')).toHaveCount(5);
  await button.focus();
  await button.press('Enter');
  await expect(live.locator('.cm-table tbody tr')).toHaveCount(6);
});
