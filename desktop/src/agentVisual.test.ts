import { makePdfFixture } from '../../tests/browser/fixtures/pdf';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { runInNewContext } from 'node:vm';
import { boardHeader, blockLine, inkLine } from '../../web/src/lib/board';
import path from 'node:path';
import { makeVisualPdf, samplePng } from '../../tests/browser/fixtures/agentVisual';
import { executeVisual, visualTools, type PdfClient } from './agentVisual';
import { prepareFolder, workspacePaths } from './agentWorkspace';
import { convertMojian } from './agentMojian';
vi.mock('./agentMojian', () => ({ convertMojian: vi.fn() }));

let base: string, root: string;
const pdf = vi.fn<PdfClient>();
const context = (mode: 'vault' | 'machine' | 'full' = 'vault') => ({
  mode, root, pageId: 'aaaaaaaa-1111-2222-3333-000000000000', signal: new AbortController().signal,
  approve: vi.fn(async () => false), pdf,
});
beforeEach(async () => {
  pdf.mockReset();
  const temp = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', '.agents');
  await fs.mkdir(temp, { recursive: true });
  base = await fs.realpath(await fs.mkdtemp(path.join(temp, 'agent-visual-')));
  root = path.join(base, 'vault');
  await fs.mkdir(root);
  for (const dir of [root, base]) {
    await fs.writeFile(path.join(dir, 'sample.pdf'), makeVisualPdf(makePdfFixture));
    await fs.writeFile(path.join(dir, 'sample.png'), samplePng);
  }
});
afterEach(async () => { await fs.rm(base, { recursive: true, force: true }); });

it('returns separate image inputs, with no base64 in text', async () => {
  expect(visualTools.map(t => t.name)).toEqual(['view_image', 'view_document']);
  for (const [file, ctx] of [['sample.png', context()], ['../sample.png', context('machine')]] as const) {
    const { text, images } = await executeVisual('view_image', { path: file }, ctx);
    expect(JSON.parse(text)).toEqual({ path: file, mime_type: 'image/png', bytes: samplePng.length });
    expect(images).toEqual(['data:image/png;base64,' + samplePng.toString('base64')]);
    expect(ctx.approve).not.toHaveBeenCalled();
  }
});

it('rejects traversal, linked paths and fake files while allowing large local images', async () => {
  await fs.symlink(base, path.join(root, 'linked'), 'junction');
  await fs.writeFile(path.join(root, 'fake.png'), 'plain text');
  await fs.writeFile(path.join(root, 'fake.pdf'), 'plain text');
  await fs.truncate(path.join(base, 'sample.png'), 21 * 1024 * 1024);
  await fs.truncate(path.join(base, 'sample.pdf'), 65 * 1024 * 1024);
  for (const file of ['../sample', 'linked/sample', 'fake']) {
    await expect(executeVisual('view_image', { path: file + '.png' }, context())).rejects.toThrow();
    await expect(executeVisual('view_document', { path: file + '.pdf', action: 'info' }, context())).rejects.toThrow();
  }
  const largeImage = await executeVisual('view_image', { path: '../sample.png' }, context('full'));
  expect(largeImage.images?.[0]).toMatch(/^data:image\/png;base64,/);
  await expect(executeVisual('view_document', { path: '../sample.pdf', action: 'info' }, context('full'))).rejects.toThrow('64 MiB');
  expect(pdf).not.toHaveBeenCalled();
});

it('routes Vault reads by relative path and preserves page selection and order', async () => {
  const ctx = context();
  for (const [action, name, args] of [
    ['info', 'shale_get_pdf_metadata', { start_page: 1, page_count: 2 }],
    ['search', 'shale_search_pdf_text', { query: 'needle' }],
    ['read', 'shale_read_pdf_pages', { pages: [2, 1] }],
  ] as const) {
    pdf.mockResolvedValueOnce({ page_count: 2 });
    const result = await executeVisual('view_document', { action, path: 'sample.pdf', ...args }, ctx);
    expect(result).toEqual({ text: '{"page_count":2,"path":"sample.pdf"}' });
    expect(pdf).toHaveBeenLastCalledWith({ name, input: { path: 'sample.pdf', ...args }, data: undefined }, ctx.signal);
  }
  pdf.mockResolvedValueOnce({ pages: [{ page: 2 }], images: [{ mimeType: 'image/jpeg', data: '/9j/AA==' }] });
  const result = await executeVisual('view_document', { action: 'render', path: 'sample.pdf', pages: [2], width: 640 }, ctx);
  expect(result).toEqual({ text: '{"pages":[{"page":2}],"path":"sample.pdf"}', images: ['data:image/jpeg;base64,/9j/AA=='] });
  expect(pdf).toHaveBeenLastCalledWith({ name: 'shale_render_pdf_pages', input: { path: 'sample.pdf', pages: [2], width: 640 },
    data: undefined }, ctx.signal);
});

it('resolves a unique document basename inside the Vault', async () => {
  const ctx = context();
  pdf.mockResolvedValueOnce({ page_count: 2 });
  const result = await executeVisual('view_document', { action: 'info', path: 'sample.pdf' }, ctx);
  expect(result.text).toContain('sample.pdf');
  expect(pdf).toHaveBeenCalledOnce();
});

it('passes a normalized single-page rectangle without creating an attachment', async () => {
  const ctx = context();
  pdf.mockResolvedValueOnce({ pages: [{ page: 2, rect: [0.1, 0.2, 0.5, 0.4] }], images: [{ mimeType: 'image/jpeg', data: '/9j/AA==' }] });
  const result = await executeVisual('view_document', {
    action: 'render', path: 'sample.pdf', pages: [2], rect: [0.1, 0.2, 0.5, 0.4], width: 800,
  }, ctx);
  expect(result.images).toEqual(['data:image/jpeg;base64,/9j/AA==']);
  expect(pdf).toHaveBeenLastCalledWith({ name: 'shale_render_pdf_pages', input: {
    path: 'sample.pdf', pages: [2], rect: [0.1, 0.2, 0.5, 0.4], width: 800,
  }, data: undefined }, ctx.signal);
});

it('passes authorized machine and output PDFs as data without exposing native paths', async () => {
  const vault = context(), machine = context('machine');
  await prepareFolder(vault, 'outputs');
  await fs.writeFile(path.join(workspacePaths(vault).outputs, 'paper.pdf'), makeVisualPdf(makePdfFixture));
  for (const [file, ctx] of [[path.join(base, 'sample.pdf'), machine], ['@outputs/paper.pdf', vault]] as const) {
    pdf.mockResolvedValueOnce({ page_count: 2 });
    await executeVisual('view_document', { path: file, action: 'info' }, ctx);
    expect(pdf).toHaveBeenLastCalledWith({ name: 'shale_get_pdf_metadata', input: { path: 'document.pdf' },
      data: new Uint8Array(makeVisualPdf(makePdfFixture)) }, ctx.signal);
  }
});

it('rejects invalid ranges, missing page images and stale results', async () => {
  for (const args of [{ action: 'search' }, { action: 'read', pages: [0] }, { action: 'render' },
    { action: 'render', pages: [1, 2, 3, 4] }, { action: 'info', page_count: 101 }, { action: 'info', data: [] }])
    await expect(executeVisual('view_document', { path: 'sample.pdf', ...args }, context())).rejects.toThrow();
  expect(pdf).not.toHaveBeenCalled();
  pdf.mockResolvedValueOnce({ images: [] });
  await expect(executeVisual('view_document', { path: 'sample.pdf', action: 'render', pages: [2] }, context())).rejects.toThrow();
  const controller = new AbortController();
  pdf.mockImplementationOnce(async () => { controller.abort(Error('cancelled')); return {}; });
  await expect(executeVisual('view_document', { path: 'sample.pdf', action: 'info' },
    { ...context(), signal: controller.signal })).rejects.toThrow('cancelled');
});

it('enforces single-page PDF object selection and keeps external slides isolated', async () => {
  for (const args of [{action:'objects',pages:[1,2]}, {action:'render',pages:[1],rect:[0,0,1,1],object:'image-1'},
    {action:'render',pages:[1],rect:[.6,0,.6,1]}, {action:'read',pages:[1],object:'image-1'}])
    await expect(executeVisual('view_document', {path:'sample.pdf', ...args}, context())).rejects.toThrow();
  expect(pdf).not.toHaveBeenCalled();
  await fs.copyFile('tests/fixtures/presentation.pptx', path.join(base, 'slides.pptx'));
  pdf.mockResolvedValueOnce({ page_count: 7 });
  await executeVisual('view_document', { path: '../slides.pptx', action:'info' }, context('machine'));
  expect(pdf.mock.calls[0][0].input.path).toBe('document.pptx');
  expect(pdf.mock.calls[0][0].data).toBeInstanceOf(Uint8Array);
});


it('routes authorized Mojian notes through native PDF conversion without adding a tool', async () => {
  const note = path.join(base, 'handwriting.mojian');
  await fs.writeFile(note, '{"version":3}');
  const bytes = new Uint8Array(makeVisualPdf(makePdfFixture));
  const convert = vi.mocked(convertMojian);
  convert.mockReset();
  convert.mockResolvedValue(bytes);
  const ctx = context('machine');
  for (const [action, args, name] of [
    ['info', {}, 'shale_get_pdf_metadata'],
    ['read', {pages: [1]}, 'shale_read_pdf_pages'],
    ['search', {query: 'needle'}, 'shale_search_pdf_text'],
    ['render', {pages: [1], rect: [0.1,0.2,0.5,0.4]}, 'shale_render_pdf_pages'],
  ] as const) {
    pdf.mockResolvedValueOnce(action === 'render'
      ? {pages: [{page: 1}], images: [{mimeType: 'image/jpeg', data: '/9j/AA=='}]}
      : {page_count: 1});
    const result = await executeVisual('view_document', {path: note, action, ...args}, ctx);
    expect(convert).toHaveBeenLastCalledWith(note, ctx.signal);
    expect(pdf).toHaveBeenLastCalledWith({name, input: {path: 'document.pdf', ...args}, data: bytes}, ctx.signal);
    expect(JSON.parse(result.text).path).toBe(note);
    if (action === 'render') expect(result.images).toEqual(['data:image/jpeg;base64,/9j/AA==']);
  }
  expect(await fs.readFile(note, 'utf8')).toBe('{"version":3}');
  expect(visualTools.map(t => t.name)).toEqual(['view_image', 'view_document']);
  await fs.writeFile(path.join(root, 'handwriting.mojian'), '{}');
  await expect(executeVisual('view_document', {path: 'handwriting.mojian', action:'info'}, context()))
    .rejects.toThrow('本机只读');
  expect(convert).toHaveBeenCalledTimes(4);
});

const canvas = {
  fillRect: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), arc: vi.fn(),
  closePath: vi.fn(), fill: vi.fn(), fillText: vi.fn(), fillStyle: '',
};
const closeView = vi.fn();
vi.mock('electron', () => ({
  WebContentsView: class {
    webContents = {
      loadURL: vi.fn(), close: closeView, isDestroyed: () => false,
      executeJavaScriptInIsolatedWorld: async (_world: number, [{ code }]: { code: string }[]) =>
        runInNewContext(code, { document: { querySelector: () => ({
          getContext: () => canvas, toDataURL: () => 'data:image/jpeg;base64,/9j/AA==',
        }) } }),
    };
  },
}));

it('reads a single whiteboard in spatial order and gives reusable grid coordinates and search crops', async () => {
  const file = 'board.md', call = async (params: object) =>
    JSON.parse((await executeVisual('view_document', { path: file, ...params }, context())).text);
  const source = boardHeader + blockLine('b', 0, 64, 160, 'needle ' + '文'.repeat(120))
    + blockLine('a', -32, -16, 160, 'Needle\n第一行');
  await fs.writeFile(path.join(root, file), '\uFEFF' + source.replaceAll('\n', '\r\n'));
  const info = await call({ action: 'info' });
  expect(info).toMatchObject({ format: 'shale-board', page_count: 1, text_blocks: 2, strokes: 0, ocr: false });
  expect(info.outline[0]).toMatchObject({ id: 'a', x: -2, y: -1, width: 10, title: 'Needle' });
  const read = await call({ action: 'read', pages: [1], max_chars_per_page: 100 });
  expect(read.pages[0].text).toHaveLength(100);
  expect(read.pages[0].text).toMatch(/^Needle\n第一行\n\nneedle 文/);
  expect(read.pages[0].truncated).toBe(true);
  const search = await call({ action: 'search', query: 'needle' });
  expect(search.matches[0]).toMatchObject({ page: 1, count: 2 });
  expect(search.matches[0].blocks[0].rect).toEqual(info.outline[0].rect);
  expect((await call({ action: 'search', query: 'needle', case_sensitive: true })).matches[0].count).toBe(1);
  expect((await call({ action: 'search', query: 'block' })).matches).toEqual([]);
  expect(pdf).not.toHaveBeenCalled();
});

it('paints literal Markdown and red/black strokes in place, with a normalized zoom and no PDF bridge', async () => {
  const file = 'board.md', script = '</canvas><script>throw 42</script>';
  const p = (x: number, y: number) => ({ x, y, time: x, pressure: 0.6 });
  const source = boardHeader + blockLine('a', -16, -16, 320, script)
    + inkLine('b', [p(-16, 48), p(48, 32), p(96, 48)], false)
    + inkLine('c', [p(16, 64), p(80, 64)], true, 'red');
  await fs.writeFile(path.join(root, file), source);
  const colors: string[] = [];
  canvas.fill.mockImplementation(() => colors.push(canvas.fillStyle));
  const args = { action: 'render', path: file, pages: [1], width: 704 };
  const ctx = { ...context(), pdf: undefined };
  const full = await executeVisual('view_document', args, ctx);
  expect(full.images).toEqual(['data:image/jpeg;base64,/9j/AA==']);
  expect(full.text).not.toContain('base64');
  expect(JSON.parse(full.text).pages[0]).toMatchObject({ width: 704, height: 224 });
  expect(canvas.fillText).toHaveBeenCalledWith(script, -16, 0, 320);
  expect(colors).toEqual(['#202124', '#df3846']);
  expect(canvas.arc).toHaveBeenCalledTimes(6);
  expect(canvas.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 64, 64);
  const rect = [0, 0.5, 0.5, 0.5];
  const crop = await executeVisual('view_document', { ...args, rect }, ctx);
  expect(JSON.parse(crop.text).pages[0].rect).toEqual(rect);
  expect(canvas.setTransform).toHaveBeenLastCalledWith(4, 0, 0, 4, 128, -96);
  expect(canvas.fillText).toHaveBeenCalledTimes(1);
  expect(closeView).toHaveBeenCalledTimes(2);
  expect(await fs.readFile(path.join(root, file), 'utf8')).toBe(source);
});

it('enforces board permissions and rejects ordinary Markdown, broken blocks and unsupported page operations', async () => {
  const file = 'board.md';
  await fs.writeFile(path.join(root, file), boardHeader);
  await fs.writeFile(path.join(base, file), boardHeader);
  await fs.writeFile(path.join(root, 'note.md'), 'ordinary Markdown');
  await fs.writeFile(path.join(root, 'broken.md'), boardHeader + '<!-- block a 0 0 160 -->\n');
  await fs.symlink(base, path.join(root, 'linked'), 'junction');
  for (const params of [{ path: '../board.md' }, { path: 'linked/board.md' }, { path: 'note.md' }, { path: 'broken.md' },
    { action: 'read', pages: [2] }, { start_page: 2 }, { action: 'objects', pages: [1] },
    { action: 'render', pages: [1], object: 'image-1' }]) {
    await expect(executeVisual('view_document', { action: 'info', path: file, ...params }, context())).rejects.toThrow();
  }
  const external = await executeVisual('view_document', { action: 'info', path: '../board.md' }, context('machine'));
  expect(JSON.parse(external.text)).toMatchObject({ text_blocks: 0, strokes: 0, page_count: 1 });
  expect(pdf).not.toHaveBeenCalled();
});
