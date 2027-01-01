import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const state = vi.hoisted(() => ({ root: '' }));
vi.mock('../settings.js', () => ({
  getSettings: async () => ({ vault: { path: state.root, trash: '.trash', deleteMode: 'permanent' } }),
}));
vi.mock('../fileupdates.js', () => ({ queueFileUpdate: vi.fn() }));
vi.mock('../git.js', () => ({ scheduleAutoCommitOnSave: vi.fn() }));

import { VaultCatalog } from '../catalog.js';
import { AttachmentCleanupService, IMAGE_EXTENSIONS } from './service.js';

const fixtureBase = path.join(os.tmpdir(), '.agents');
let fixture = '';
beforeEach(async () => {
  await fs.mkdir(fixtureBase, { recursive: true });
  fixture = await fs.mkdtemp(path.join(fixtureBase, 'shale-unused-image-'));
  state.root = path.join(fixture, 'vault');
  await fs.mkdir(state.root);
});
afterEach(async () => {
  if (path.dirname(fixture) !== fixtureBase) throw new Error('Refusing to clean outside test fixture');
  await fs.rm(fixture, { recursive: true, force: true });
});

it('only images can enter a preview; PDF/office/archive/audio never become cleanup candidates', async () => {
  const catalog = new VaultCatalog();
  const sources = {
    'referenced.md': '![[used.png]]\n[[important.pdf]]',
    'used.png': 'image',
    'unused.png': 'image',
    'extra.JPEG': 'image',
    'important.pdf': 'pdf',
    'unreferenced.PDF': 'pdf',
    'lecture.pptx': 'slide',
    'book.docx': 'doc',
    'archive.zip': 'zip',
    'audio.mp3': 'audio',
  };
  for (const [name, content] of Object.entries(sources)) {
    await fs.writeFile(path.join(state.root, name), content);
    catalog.putPath(name);
  }
  const exclusive = vi.fn();
  const service = new AttachmentCleanupService({
    getCatalog: () => catalog,
    captureState: async () => ({ root: state.root, generation: 'stable', blockers: [] }),
    withExclusiveMutation: async work => { exclusive(); return work(); },
    assertWorkspaceSafe: async () => {},
  });
  const preview = await service.preview('test');
  expect(preview.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(preview.canExecute).toBe(true);
  expect(preview.candidates.map(item => item.path).sort()).toEqual(['extra.JPEG', 'unused.png']);
  expect(preview.protected).toEqual(expect.arrayContaining([
    { path: 'unreferenced.PDF', reason: '非图片文件，永不清理' },
    { path: 'lecture.pptx', reason: '非图片文件，永不清理' },
  ]));
  expect(IMAGE_EXTENSIONS.has('pdf')).toBe(false);
  await expect(service.execute(preview.token, ['unreferenced.PDF'], 'test'))
    .rejects.toMatchObject({ status: 400, code: 'CLEANUP_NOT_STARTED' });
  expect(exclusive).not.toHaveBeenCalled();
  expect(await fs.readFile(path.join(state.root, 'unreferenced.PDF'), 'utf8')).toBe('pdf');
  expect(await fs.readFile(path.join(state.root, 'unused.png'), 'utf8')).toBe('image');
  service.dispose();
});

async function previewOf(files: Record<string, string>) {
  const catalog = new VaultCatalog();
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(state.root, name)), { recursive: true });
    await fs.writeFile(path.join(state.root, name), content);
    if (name.startsWith('.shale/')) continue;
    // The real catalog indexes folders but never dotfiles.
    for (let dir = path.dirname(name); dir !== '.'; dir = path.dirname(dir)) catalog.putPath(dir, true);
    if (!path.basename(name).startsWith('.')) catalog.putPath(name);
  }
  const service = new AttachmentCleanupService({
    getCatalog: () => catalog,
    captureState: async () => ({ root: state.root, generation: 'stable', blockers: [] }),
    withExclusiveMutation: async work => work(),
    assertWorkspaceSafe: async () => {},
  });
  const preview = await service.preview('test');
  service.dispose();
  return preview;
}

it('real-vault shapes do not block a cleanup: hidden manifests, namespaced SVG markup and the native query fence', async () => {
  const preview = await previewOf({
    'Slides/.virtual-document.json': JSON.stringify({ title: 'Slides', streams: [{ title: '课件', pattern: '.*\\.pdf$' }] }),
    'Slides/lecture.pdf': 'pdf',
    'art/drawing.svg': '<svg xmlns:ns0="http://x" xmlns:rdf="http://r"><ns0:defs/><rdf:RDF><dc:format>image/svg+xml</dc:format></rdf:RDF><image href="used.png"/></svg>',
    'used.png': 'image',
    'unused.png': 'image',
    'todo.md': '```query\nQUESTION\n```\n',
  });
  expect(preview.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(preview.canExecute).toBe(true);
  expect(preview.candidates.map(item => item.path).sort()).toEqual(['art/drawing.svg', 'unused.png']);
});

it('a hidden manifest that names an image protects it', async () => {
  const protectedImage = await previewOf({
    'Deck/.virtual-document.json': JSON.stringify({ title: 'Deck', streams: [{ title: '图', files: ['cover.png'] }] }),
    'Deck/cover.png': 'image',
    'Deck/loose.png': 'image',
  });
  expect(protectedImage.candidates.map(item => item.path)).toEqual(['Deck/loose.png']);
});

it('uses explicit links in queries and plugin settings regardless of plugin name or schema', async () => {
  const preview = await previewOf({
    'a.md': '```dataviewjs\ndv.pages()\n```\n```templater\n![[template.png]]\n```\n[open](customapp://action)',
    'notes.base': 'cover: query.png',
    '.shale/plugins/obsidian-linter/data.json': JSON.stringify({ custom: 'plugin.png' }),
    '.shale/plugins/another/data.json': JSON.stringify(['![[other.png]]']),
    '.shale/plugins/another/icon.png': 'plugin asset',
    'query.png': 'image', 'template.png': 'image', 'plugin.png': 'image', 'other.png': 'image', 'unused.png': 'image',
  });
  expect(preview.issues.filter(item => item.blocking)).toEqual([]);
  expect(preview.candidates.map(item => item.path)).toEqual(['unused.png']);
});

it('counts file URLs into the Vault and ignores external destinations', async () => {
  const inside = pathToFileURL(path.join(state.root, 'art', 'local image.png'));
  const outside = pathToFileURL(path.join(fixture, 'other.png'));
  const preview = await previewOf({
    'note.md': `![](${inside})\n![](${outside})`,
    'art/local image.png': 'image', 'other.png': 'image',
  });
  expect(preview.canExecute).toBe(true);
  expect(preview.candidates.map(item => item.path)).toEqual(['other.png']);
});

it('validates a batch once and aborts before the first move when a new reference appeared', async () => {
  const catalog = new VaultCatalog();
  const paths = Array.from({ length: 12 }, (_, i) => i + '.png');
  for (const name of ['note.md', ...paths]) {
    await fs.writeFile(path.join(state.root, name), 'initial');
    catalog.putPath(name);
  }
  const assertWorkspaceSafe = vi.fn(async () => {});
  const service = new AttachmentCleanupService({ getCatalog: () => catalog, assertWorkspaceSafe,
    captureState: async () => ({ root: state.root, generation: 'stable', blockers: [] }),
    withExclusiveMutation: async work => work() });
  try {
    const stale = await service.preview('test');
    await fs.writeFile(path.join(state.root, 'note.md'), '![[0.png]]');
    await expect(service.execute(stale.token, paths, 'test')).rejects.toMatchObject({ code: 'CLEANUP_NOT_STARTED' });
    expect(await fs.readdir(state.root)).not.toContain('.trash');
    const fresh = await service.preview('test');
    const readdir = vi.spyOn(fs, 'readdir');
    try {
      const result = await service.execute(fresh.token, paths.slice(1), 'test');
      expect(result.moved).toHaveLength(paths.length - 1);
      expect(readdir.mock.calls.filter(([dir]) => dir === state.root)).toHaveLength(1);
      expect(assertWorkspaceSafe).toHaveBeenCalledTimes(1);
    } finally { readdir.mockRestore(); }
    expect(await fs.readFile(path.join(state.root, '0.png'), 'utf8')).toBe('initial');
  } finally { service.dispose(); }
});

it('includes orphan HTML and orphan HTML cycles but protects referenced HTML and their dependencies', async () => {
  const preview = await previewOf({
    'note.md': '![[used.html]]',
    'used.html': '<img src="used.png"><a href="nested.htm">Nested</a>',
    'nested.htm': '<p>nested</p>',
    'used.png': 'image',
    'unused.html': '<script>console.log("offline")</script><a href="orphan.htm">Next</a>',
    'orphan.htm': '<a href="unused.html">Back</a>',
    'document.pdf': 'pdf',
  });
  expect(preview.issues.filter(issue => issue.blocking)).toEqual([]);
  expect(preview.canExecute).toBe(true);
  expect(preview.candidates.map(value => value.path).sort()).toEqual(['orphan.htm', 'unused.html']);
});

it('moves only orphan attachments in an isolated Vault and certifies a failed recheck before moving', async () => {
  const catalog = new VaultCatalog();
  const files = { 'note.md': '![[kept.html]]\n```js-widget\nconst p={player:"<script>image(t)</script>"};\ncontainer.textContent="plot";\n```',
    'kept.html': '<style>.x{background:image-set("kept.png" 1x, url("kept2.png") 2x)}</style>',
    'kept.png': 'image1', 'kept2.png': 'image2', 'unused.png': 'unused image', 'unused.html': '<p>orphan</p>' };
  for (const [name, content] of Object.entries(files)) { await fs.writeFile(path.join(state.root, name), content); catalog.putPath(name); }
  let blocked = false;
  const service = new AttachmentCleanupService({ getCatalog: () => catalog,
    captureState: async () => ({ root: state.root, generation: 'stable', blockers: [] }),
    withExclusiveMutation: async work => work(), assertWorkspaceSafe: async () => { if (blocked) throw new Error('new dirty document'); } });
  try {
    const first = await service.preview('test');
    expect(first.issues.filter(issue => issue.blocking)).toEqual([]);
    expect(first.candidates.map(item => item.path).sort()).toEqual(['unused.html', 'unused.png']);
    blocked = true;
    await expect(service.execute(first.token, first.candidates.map(item => item.path), 'test')).rejects.toMatchObject({ code: 'CLEANUP_NOT_STARTED' });
    expect(await fs.readdir(state.root)).not.toContain('.trash');
    blocked = false;
    const next = await service.preview('test');
    const result = await service.execute(next.token, next.candidates.map(item => item.path), 'test');
    expect(result.failed).toEqual([]); expect(result.stopped).toBeNull();
    expect(result.moved.map(item => item.path).sort()).toEqual(['unused.html', 'unused.png']);
    expect(await fs.readFile(path.join(state.root, '.trash/unused.png'), 'utf8')).toBe('unused image');
    for (const name of ['note.md', 'kept.html', 'kept.png', 'kept2.png']) expect(await fs.readFile(path.join(state.root, name), 'utf8')).toBe(files[name as keyof typeof files]);
  } finally { service.dispose(); }
});

it('never certifies not-started if releasing the lease fails after a real move', async () => {
  await fs.writeFile(path.join(state.root, 'unused.png'), 'image');
  const catalog = new VaultCatalog(); catalog.putPath('unused.png');
  const service = new AttachmentCleanupService({ getCatalog: () => catalog,
    captureState: async () => ({ root: state.root, generation: 'stable', blockers: [] }),
    withExclusiveMutation: async work => { await work(); throw new Error('lease release failed'); },
    assertWorkspaceSafe: async () => {} });
  try {
    const preview = await service.preview('test');
    const failure = await service.execute(preview.token, ['unused.png'], 'test').catch(error => error);
    expect(failure.message).toBe('lease release failed');
    expect(failure.code).not.toBe('CLEANUP_NOT_STARTED');
    expect(await fs.readFile(path.join(state.root, '.trash/unused.png'), 'utf8')).toBe('image');
  } finally { service.dispose(); }
});
