import matter from 'gray-matter';
import { expect, it, vi } from 'vitest';
vi.mock('./vaultFile.js', () => ({ readFileText: async () => '', getVaultRoot: () => '/fixture' }));
import { QmdEngine } from './search.js';
import { VaultCatalog } from './catalog.js';
import { parseNote } from './markdown.js';

it('repeated saves vacuum stale postings without leaving an interleavable batch', () => {
  const engine = new QmdEngine(new VaultCatalog());
  engine.upsertNote('stable.md', parseNote('stable.md', 'kept body'));
  for (let index = 0; index < 1500; index++) engine.upsertNote('note.md', parseNote('note.md', `revision${index} body`));
  const mini = engine['mini'];
  // The unbatched pass completes synchronously inside the triggering save.
  expect(mini.dirtCount).toBeLessThan(1000);
  expect(mini.search('revision1499').map(hit => hit.id)).toEqual(['note.md']);
  expect(mini.search('revision0', { prefix: false, fuzzy: false })).toEqual([]);
  expect(mini.search('kept').map(hit => hit.id)).toEqual(['stable.md']);
});

it('does not cache distinct Markdown saves, with or without frontmatter', () => {
  const cache = (matter as unknown as { cache: Record<string, unknown> }).cache;
  const before = Object.keys(cache).length;
  for (let i = 0; i < 100; ++i) {
    const note = parseNote('a.md', (i % 2 ? '---\ntitle: 量子\n---\n' : '') + 'revision ' + i);
    expect(note.title).toBe(i % 2 ? '量子' : 'a');
    expect(note.body).toBe('revision ' + i);
  }
  expect(Object.keys(cache)).toHaveLength(before);
});

it('removes hot revisions immediately and bounds the working set during edits and deletes', () => {
  const engine = new QmdEngine(new VaultCatalog());
  engine.finish();
  const mini = engine['mini'];
  for (let i = 0; i < 150; ++i) {
    const note = parseNote('hot.md', '物理化学 revision' + i);
    engine.upsertNote('hot.md', note);
    engine.upsertNote('hot.md', note);
  }
  expect(mini.dirtCount).toBe(0);
  expect(mini.search('revision149').map(hit => hit.id)).toEqual(['hot.md']);
  expect(mini.search('revision1')).toEqual([]);
  engine.remove('hot.md');
  expect(mini.documentCount).toBe(0);
  expect(engine['recentUnits']).toBe(0);
  for (let i = 0; i < 50; ++i) engine.upsertNote(i + '.md', parseNote(i + '.md', 'cold' + i));
  expect(engine['recent'].size).toBeLessThanOrEqual(32);
  engine.upsertNote('0.md', parseNote('0.md', 'newest'));
  expect(mini.search('cold0')).toEqual([]);
  expect(mini.search('newest').map(hit => hit.id)).toEqual(['0.md']);
  expect(mini.documentCount).toBe(50);
});
