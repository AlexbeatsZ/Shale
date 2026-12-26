import { makePdfFixture } from '../../tests/browser/fixtures/pdf';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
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
