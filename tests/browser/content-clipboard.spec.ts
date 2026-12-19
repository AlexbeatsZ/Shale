import type { Page } from '@playwright/test';
import { test, expect } from './test';

const source = '# Title ^heading-original\n\n[[^heading-original|Alias]]\n\n```md\n[[^heading-original]]\n```\n\n';

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(source => window.renderHarness.reset(source, false), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => { window.renderHarness.mode(0, 'source'); window.renderHarness.mode(1, 'source'); });
  await expect(page.locator('[data-slot="1"] .cm-content[contenteditable="true"]')).toBeVisible();
});

async function clear(page: Page, slot: number) {
  await page.evaluate(slot => {
    window.renderHarness.edit(slot, [{ from: 0, to: window.renderHarness.source(slot).length, insert: '' }]);
    window.renderHarness.cursor(slot, 0);
  }, slot);
}

async function capture(page: Page, slot: number, mode: 'copy' | 'cut') {
  return page.evaluate(({ slot, mode }) => {
    window.renderHarness.cursor(slot, 0, window.renderHarness.source(slot).length);
    const data = new DataTransfer();
    const event = new ClipboardEvent(mode, { clipboardData: data, bubbles: true, cancelable: true });
    document.querySelector(`[data-slot="${slot}"] .cm-content`)!.dispatchEvent(event);
    return { prevented: event.defaultPrevented, data: Object.fromEntries([...data.types].map(type => [type, data.getData(type)])) };
  }, { slot, mode });
}

async function paste(page: Page, slot: number, content: Record<string, string>) {
  return page.evaluate(({ slot, content }) => {
    window.renderHarness.cursor(slot, window.renderHarness.source(slot).length);
    const data = new DataTransfer();
    for (const [type, value] of Object.entries(content)) data.setData(type, value);
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    document.querySelector(`[data-slot="${slot}"] .cm-content`)!.dispatchEvent(event);
    return { prevented: event.defaultPrevented, source: window.renderHarness.source(slot) };
  }, { slot, content });
}

for (const mode of ['copy', 'cut'] as const) test(mode + ' writes plain Markdown only and preserves IDs on repeated paste', async ({ page }) => {
  await clear(page, 1);
  const clipboard = await capture(page, 0, mode);
  expect(clipboard.data).toEqual({ 'text/plain': source });
  expect((await paste(page, 1, clipboard.data)).source).toBe(source);
  expect((await paste(page, 1, clipboard.data)).source).toBe(source.repeat(2));
});

test('native read-only mutations are blocked and image paste is owned by the shared attachment handler', async ({ page }) => {
  await page.evaluate(() => window.renderHarness.mode(1, 'reading'));
  await expect(page.locator('[data-slot="1"] .cm-content[contenteditable="true"]')).toHaveCount(0);
  const cut = await capture(page, 1, 'cut');
  expect(cut.prevented).toBe(true);
  expect(await page.evaluate(() => window.renderHarness.source(1))).toBe(source);
  const copied = await capture(page, 0, 'copy');
  expect((await paste(page, 1, copied.data)).source).toBe(source);
  const image = await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add(new File(['fixture'], 'image.png', { type: 'image/png' }));
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    const slot = document.querySelector('[data-slot="0"]')!;
    let reached = false, files = 0;
    slot.addEventListener('paste', event => {
      reached = true;
      files = (event as ClipboardEvent).clipboardData!.files.length;
      event.preventDefault();
    }, { once: true });
    slot.querySelector('.cm-content')!.dispatchEvent(event);
    return { reached, files, prevented: event.defaultPrevented, source: window.renderHarness.source(0) };
  });
  expect(image.reached).toBe(false);
  expect(image.files).toBe(0);
  expect(image.prevented).toBe(true);
  expect(image.source).toBe(source);
});

test('trusted copy survives an external plain paste and round trips in Shale', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await clear(page, 1);
  await page.evaluate(() => { window.renderHarness.cursor(0, 0, window.renderHarness.source(0).length); window.renderHarness.focus(0); });
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.read())[0].types)).toEqual(['text/plain']);
  await page.evaluate(() => document.body.appendChild(document.createElement('textarea')).focus());
  await page.keyboard.press('ControlOrMeta+v');
  expect(await page.evaluate(() => (document.activeElement as HTMLTextAreaElement).value)).toBe(source);
  await page.evaluate(() => window.renderHarness.focus(1));
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(1))).toBe(source);
});
