import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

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
    .rejects.toMatchObject({ status: 400 });
  expect(exclusive).not.toHaveBeenCalled();
  expect(await fs.readFile(path.join(state.root, 'unreferenced.PDF'), 'utf8')).toBe('pdf');
  expect(await fs.readFile(path.join(state.root, 'unused.png'), 'utf8')).toBe('image');
  service.dispose();
});
