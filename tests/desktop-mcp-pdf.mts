import assert from 'node:assert/strict';
import { makePdfFixture } from './browser/fixtures/pdf';
import { makeVisualPdf } from './browser/fixtures/agentVisual';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

assert(process.argv[2], 'Pass the packaged Shale executable');
const executable = path.resolve(process.argv[2]);
const parent = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(parent, { recursive: true });
const fixture = await fs.mkdtemp(path.join(parent, 'mcp-note-package-'));
console.log('Fixture:', fixture);
const profile = path.join(fixture, 'profile'), vault = path.join(fixture, 'vault');
await fs.mkdir(profile); await fs.mkdir(vault);
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
await fs.writeFile(path.join(vault, 'fixture.md'), '# Fixture\n\nOriginal note.\n');
await fs.writeFile(path.join(vault, 'Paper.pdf'), makePdfFixture({ pages: ['Page 1\nneedle alpha', 'Page 2\nneedle beta', '', Array.from({ length: 15 }, (_, i) => 'Long text line ' + i + ' word word word').join('\n')], pageSizes: [[612,792],[792,612]] }));
await fs.writeFile(path.join(vault, 'Image.pdf'), makeVisualPdf(makePdfFixture));
await fs.copyFile(new URL('./fixtures/presentation.pptx', import.meta.url), path.join(vault, 'Slides.PPTX'));
await fs.copyFile(new URL('./fixtures/presentation-legacy.ppt', import.meta.url), path.join(vault, 'Legacy.ppt'));
await fs.writeFile(path.join(vault, '.hidden.pdf'), makePdfFixture());
await fs.writeFile(path.join(vault, 'bad.pdf'), 'not a PDF');
if (process.platform !== 'win32') {
  await fs.writeFile(path.join(fixture, 'outside.pdf'), makePdfFixture());
  await fs.symlink(path.join(fixture, 'outside.pdf'), path.join(vault, 'escape.pdf'));
}
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath: executable, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], cwd: fixture, env, timeout: 120000 });
const clients = [], errors = [];
const output = path.resolve(process.env.MCP_NOTES_OUTPUT ?? fixture);
let stderr = '';
app.process().stderr?.on('data', chunk => { stderr = (stderr + chunk).slice(-6000); });
try {
  const page = await app.firstWindow();
  page.on('pageerror', error => errors.push(String(error)));
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.getByRole('button', { name: 'MCP', exact: true })).toBeVisible({ timeout: 30000 });
  const settings = await page.evaluate(async () => (await fetch('/api/settings')).json());
  assert.equal(path.resolve(settings.vault.path), path.resolve(vault));
  await fs.mkdir(output, { recursive: true });
  const host = await page.evaluate(() => window.shaleDesktop.mcp.inspect());
  const stdio = JSON.parse(host.clientConfig).mcpServers.shale;
  for (const transport of [new StreamableHTTPClientTransport(new URL('/mcp', page.url())),
    new StdioClientTransport({ ...stdio, env: { ...process.env, ...stdio.env, PATH: path.join(fixture, 'no-node-on-path') }, cwd: fixture, stderr: 'pipe' })]) {
    const client = new Client({ name: 'note-package-acceptance', version: '1' });
    clients.push(client); await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 12);
  }
  const call = async (client, name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert(!result.isError, JSON.stringify(result));
    return result.structuredContent ?? JSON.parse(result.content[0].text);
  };
  for (const client of clients) {
    const metadata = await call(client, 'shale_get_pdf_metadata', { path: 'Paper.pdf', page_count: 2 });
    assert.equal(metadata.page_count, 4);
    assert.equal(metadata.next_page, 3);
    assert.equal(metadata.pages[0].width_points, 612);
    assert.equal(metadata.pages[1].width_points, 792);
    assert.equal(metadata.outline[1].page, 2);
    const tail = await call(client, 'shale_get_pdf_metadata', { path: 'Paper.pdf', start_page: 3 });
    assert.equal(tail.next_page, null);
    const read = await call(client, 'shale_read_pdf_pages', { path: 'Paper.pdf', pages: [2, 1, 3] });
    assert.deepEqual(read.pages.map(p => p.page), [2, 1, 3]);
    assert.match(read.pages[0].text, /needle beta/);
    assert.equal(read.pages[2].text, '');
    const bounded = await call(client, 'shale_read_pdf_pages', { path: 'Paper.pdf', pages: [4], max_chars_per_page: 100 });
    assert.equal(bounded.pages[0].text.length, 100);
    assert.equal(bounded.pages[0].truncated, true);
    const search = await call(client, 'shale_search_pdf_text', { path: 'Paper.pdf', query: 'NEEDLE', page_count: 1 });
    assert.deepEqual(search.matches.map(p => p.page), [1]);
    assert.equal(search.next_page, 2);
    const searchTail = await call(client, 'shale_search_pdf_text', { path: 'Paper.pdf', query: 'needle', start_page: search.next_page });
    assert.deepEqual(searchTail.matches.map(p => p.page), [2]);
    assert.equal(searchTail.next_page, null);
    const sensitive = await call(client, 'shale_search_pdf_text', { path: 'Paper.pdf', query: 'NEEDLE', case_sensitive: true });
    assert.equal(sensitive.matches.length, 0);
    const render = await client.callTool({ name: 'shale_render_pdf_pages', arguments: { path: 'Paper.pdf', pages: [2, 1], width: 600 } });
    assert(!render.isError, JSON.stringify(render));
    assert.deepEqual(render.structuredContent.pages.map(p => p.page), [2, 1]);
    assert.equal(render.structuredContent.images, undefined);
    const images = render.content.filter(c => c.type === 'image');
    assert.equal(images.length, 2);
    const pixels = await page.evaluate(async data => {
      const image = new Image(); image.src = 'data:image/jpeg;base64,' + data; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image, 0, 0);
      const bytes = ctx.getImageData(0, 0, image.width, image.height).data;
      let dark = 0; for (let i = 0; i < bytes.length; i += 4) if (bytes[i] < 180) dark++;
      return { width: image.width, height: image.height, dark };
    }, images[0].data);
    assert.equal(pixels.width, 600); assert(pixels.height < 600); assert(pixels.dark > 100);
    for (const [index, image] of images.entries()) {
      assert.equal(image.mimeType, 'image/jpeg');
      const buffer = Buffer.from(image.data, 'base64');
      assert.equal(buffer.subarray(0, 2).toString('hex'), 'ffd8');
      await fs.writeFile(path.join(output, `pdf-${clients.indexOf(client)}-${index}.jpg`), buffer);
    }
    for (const args of [{ path: 'Paper.pdf', pages: [5] }, { path: '../outside.pdf', pages: [1] },
      { path: '.hidden.pdf', pages: [1] }, { path: 'fixture.md', pages: [1] },
      { path: 'Paper.pdf', pages: [0] }, { path: 'bad.pdf', pages: [1] },
      ...(process.platform === 'win32' ? [] : [{ path: 'escape.pdf', pages: [1] }])]) {
      const error = await client.callTool({ name: 'shale_read_pdf_pages', arguments: args });
      assert(error.isError, JSON.stringify(args));
    }
    for (const [name, count, keyword, slide] of [['Slides.PPTX', 7, '表格', 5], ['Legacy.ppt', 2, '实验性解析', 1]] as const) {
      const info = await call(client, 'shale_get_pdf_metadata', { path: name, page_count: 1 });
      assert.equal(info.page_count, count);
      assert.equal(info.text_source, 'slide-text-layer');
      assert.equal(info.info.format, 'presentation');
      assert(info.outline.length);
      const extracted = await call(client, 'shale_read_pdf_pages', { path: name, pages: [slide] });
      assert(extracted.pages[0].text.includes(keyword), JSON.stringify(extracted));
      assert.equal(extracted.pages[0].reference, '![[' + name + '#page=' + slide + ']]');
      const found = await call(client, 'shale_search_pdf_text', { path: name, query: keyword });
      assert(found.matches.some(item => item.page === slide));
      const picture = await client.callTool({ name: 'shale_render_pdf_pages', arguments: { path: name, pages: [slide], width: 600 } });
      assert(!picture.isError, JSON.stringify(picture.content[0])); assert(picture.content.some(c => c.type === 'image'));
      const crop = await client.callTool({ name: 'shale_render_pdf_pages', arguments: { path: name, pages: [slide], width: 320, rect: [0, 0, .5, .5] } });
      assert(!crop.isError, JSON.stringify(crop.content[0])); assert(crop.content.some(c => c.type === 'image'));
      assert.deepEqual(crop.structuredContent.pages[0].rect, [0,0,.5,.5]);
      assert((await client.callTool({ name: 'shale_list_pdf_images', arguments: { path: name, pages: [slide] } })).isError);
    }
    const objects = await call(client, 'shale_list_pdf_images', { path: 'Image.pdf', pages: [2] });
    assert.equal(objects.objects[0].object, 'image-1');
    const objectImage = await client.callTool({ name: 'shale_render_pdf_pages', arguments: { path: 'Image.pdf', pages: [2], object: 'image-1', width: 400 } });
    assert(!objectImage.isError, JSON.stringify(objectImage.content[0])); assert(objectImage.content.some(c => c.type === 'image'));
    for (const args of [{ path: 'Paper.pdf', pages: [1,2], rect: [0,0,.5,.5] }, { path: 'Paper.pdf', pages: [1], rect: [.8,0,.5,.5] },
      { path: 'Paper.pdf', pages: [1], rect: [0,0,.5,.5], object: 'image-1' }, { path: 'Slides.PPTX', pages: [1], object: 'image-1' }])
      assert((await client.callTool({ name: 'shale_render_pdf_pages', arguments: args })).isError);
    const afterFailure = await call(client, 'shale_read_pdf_pages', { path: 'Paper.pdf', pages: [1] });
    assert.match(afterFailure.pages[0].text, /needle alpha/);
  }
  assert.deepEqual(errors, []);
  assert.equal(await fs.readFile(path.join(vault, 'fixture.md'), 'utf8'), '# Fixture\n\nOriginal note.\n');
  const result = { executable, fixture, passed: true, tools: 12, transports: ['HTTP', 'stdio'],
    metadata: true, textOrderAndEmptyPage: true, textTruncation: true, paginatedSearch: true,
    nativeImages: true, pptx: true, legacyPpt: true, regionCrops: true, pdfObjects: true, pathAndPageGuards: true, recoverAfterFailure: true, rendererErrors: errors };
  await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} catch (error) {
  console.error(stderr); throw error;
} finally {
  await Promise.all(clients.map(client => client.close()));
  await app.close();
}
