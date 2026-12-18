import { makePdfFixture } from './fixtures/pdf';
import { test, expect } from './test';
import { makeVisualPdf } from './fixtures/agentVisual';

test('Agent reads Vault PDF text and sees bitmap-only pages from local files without opening a tab', async ({ page }) => {
  const pdf = makeVisualPdf(makePdfFixture);
  await page.route('**/api/files/content?**', route => {
    expect(new URL(route.request().url()).searchParams.get('path')).toBe('paper.pdf');
    return route.fulfill({ contentType: 'application/pdf', headers: { 'Accept-Ranges': 'bytes' },
      body: route.request().method() === 'HEAD' ? Buffer.alloc(0) : pdf });
  });
  await page.addInitScript(() => {
    (window as any).shaleDesktop = { agent: { onPdf: (run: unknown) => { (window as any).runVisual = run; } } };
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  const result = await page.evaluate(async bytes => {
    const run = (window as any).runVisual;
    const info = await run({ name: 'shale_get_pdf_metadata', input: { path: 'paper.pdf' } });
    const search = await run({ name: 'shale_search_pdf_text', input: { path: 'paper.pdf', query: 'needle' } });
    const read = await run({ name: 'shale_read_pdf_pages', input: { path: 'document.pdf', pages: [1, 2] },
      data: new Uint8Array(bytes) });
    const rendered = await run({ name: 'shale_render_pdf_pages', input: { path: 'document.pdf', pages: [2], width: 612 },
      data: new Uint8Array(bytes) });
    const image = new Image();
    image.src = 'data:image/jpeg;base64,' + rendered.images[0].data;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width; canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return { count: info.page_count, matches: search.matches.map((match: any) => match.page),
      pages: read.pages.map((entry: any) => entry.text), width: image.width,
      pixel: Array.from(ctx.getImageData(200, 440, 1, 1).data) };
  }, Array.from(pdf));
  expect(result.count).toEqual(2);
  expect(result.matches).toEqual([1]);
  expect(result.pages).toEqual(['needle alpha', '']);
  expect(result.width).toBe(612);
  expect(result.pixel[0]).toBeGreaterThan(240);
  expect(result.pixel[1]).toBeLessThan(10);
  expect(result.pixel[2]).toBeLessThan(10);
});
