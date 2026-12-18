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

test('view_document extracts a PDF image and clips a region with reusable citations', async ({ page }) => {
  const pdf = makeVisualPdf(makePdfFixture);
  await page.route('**/api/files/content?**', route => route.fulfill({ contentType: 'application/pdf',
    body: route.request().method() === 'HEAD' ? Buffer.alloc(0) : pdf }));
  await page.addInitScript(() => {
    (window as any).shaleDesktop = { agent: { onPdf: (run: unknown) => { (window as any).runVisual = run; } } };
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  const result = await page.evaluate(async () => {
    const run = (window as any).runVisual;
    const input = { path: 'paper.pdf', pages: [2], width: 400 };
    const list = await run({ name: 'shale_list_pdf_images', input });
    const data = [];
    for (const args of [{ object: 'image-1' }, { rect: [.25,.45,.25,.2] }]) {
      const output = await run({ name: 'shale_render_pdf_pages', input: { ...input, ...args } });
      const image = new Image();
      image.src = 'data:image/jpeg;base64,' + output.images[0].data;
      await image.decode();
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.drawImage(image, 0, 0, 10, 10);
      data.push({ ref: output.pages[0].reference, pixel: [...ctx.getImageData(5,5,1,1).data], width: image.width });
    }
    return { list: list.objects, data };
  });
  expect(result.list).toEqual([{ object: 'image-1', reference: '![[paper.pdf#page=2&object=image-1]]' }]);
  expect(result.data.map(d => d.ref)).toEqual([result.list[0].reference, '![[paper.pdf#page=2&rect=0.25,0.45,0.25,0.2]]']);
  for (const { width, pixel } of result.data) {
    expect(width).toBe(400);
    expect(pixel[0]).toBeGreaterThan(240);
    expect(pixel[1]).toBeLessThan(10);
  }
});

test('PDF image XObjects render independently of the page background and placement', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  const pixels = await page.evaluate(async bytes => {
    const load = (path: string) => import(path);
    const { PdfResource } = await load('/src/lib/pdf/resource.ts');
    const { drawReference } = await load('/src/lib/pdf/projection.ts');
    const resource = new PdfResource('image.pdf', 'browser-fixture', '', new Uint8Array(bytes));
    try {
      const canvas = document.createElement('canvas');
      await drawReference(resource, { page: 1, object: 'image-1' }, canvas, 200, new AbortController().signal);
      const ctx = canvas.getContext('2d')!;
      return [canvas.width, canvas.height, ctx.getImageData(5, 50, 1, 1).data[0], ctx.getImageData(195, 50, 1, 1).data[2]];
    } finally { await resource.destroy(); }
  }, Array.from(makePdfFixture({ pages: 1, imagePage: 1 })));
  expect(pixels).toEqual([200, 100, 255, 255]);
});
