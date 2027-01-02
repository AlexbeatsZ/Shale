import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { QmdEngine } from './search.js';
import { VaultCatalog } from './catalog.js';
import { parseNote } from './markdown.js';

const state = vi.hoisted(() => ({ dir: '', notes: new Map<string, string>(), reads: 0 }));
vi.mock('../config.js', async load => ({
  ...await load<typeof import('../config.js')>(),
  config: { get dataDir() { return state.dir; } },
}));
vi.mock('./vaultFile.js', () => ({
  readFileText: async (rel: string) => { state.reads++; return state.notes.get(rel)!; },
  getVaultRoot: () => '/fixture',
}));
vi.mock('./settings.js', () => ({ getSettings: async () => ({
  search: { prefix: true, fuzzy: 0.2, chinese: { enabled: true, fuzzyRules: [] } },
}) }));

const base = path.join(os.tmpdir(), '.agents');
beforeEach(async () => {
  await fs.mkdir(base, { recursive: true });
  state.dir = await fs.mkdtemp(path.join(base, 'search-pages-'));
  state.reads = 0;
  state.notes = new Map([
    ['Board.md', '---\nshale-board: 1\n---\n<!-- ink ad 1 AAAA -->\n<!-- block cd 0 0 160 -->\n化学配位键\n<!-- end cd -->\n'],
    ['化学.md', '---\ntags: [study]\n---\n# 无机化学\n> [!question] Question\nchemistry chemistry'],
    ['A.md', 'chemical equation, binding, Chemistry, 物理学, 化学'],
    ['B.md', 'CHEMISTRY chemistry chemical alpha alphas'],
  ]);
});
afterEach(async () => {
  if (path.dirname(state.dir) !== base) throw Error('Unexpected test directory');
  await fs.rm(state.dir, { recursive: true, force: true });
});

function build(paged = true) {
  const engine = new QmdEngine(new VaultCatalog());
  if (paged) engine.usePages();
  for (const [rel, raw] of state.notes) engine.upsertNote(rel, parseNote(rel, raw));
  engine.finish();
  if (paged) engine.warmPages();
  return engine;
}

it('preserves ranking, fuzzy, prefix, callout, tag, field and pinyin hits without retaining postings', async () => {
  const paged = build(), original = build(false);
  for (const text of ['chemistry', 'CHEM', 'chemisrty', 'chemisxry', '化学', 'body:chemistry',
      '化学 #study', '#study', '[!question]', 'heading:化学', 'chemistry binding', 'huaxue', 'wujihuaxue', 'hx', 'AAAA']) {
    for (const mode of ['literal', 'pinyin'] as const) {
      const actual = await paged.search(text, 0, mode);
      const expected = await original.search(text, 0, mode);
      expect(actual.map(hit => hit.path), text).toEqual(expected.map(hit => hit.path));
      actual.forEach((hit, i) => expect(hit.score).toBeCloseTo(expected[i].score, 10));
    }
  }
  expect(paged['mini'].termCount).toBe(0);
  expect((await paged.search('AAAA'))).toEqual([]);
});

it('reuses warm pages, repairs a corrupt page and applies only the latest saved revision', async () => {
  await build().loaded();
  expect(state.reads).toBe(state.notes.size);
  const engine = build();
  await engine.loaded();
  expect(state.reads).toBe(state.notes.size);
  const dir = path.join(state.dir, 'search-pages-v1');
  const file = path.join(dir, (await fs.readdir(dir))[0]);
  await fs.truncate(file, 40);
  expect(await engine.search('chemistry')).toHaveLength(3);
  expect(state.reads).toBeGreaterThan(state.notes.size);
  state.reads = 0;
  for (const value of ['first', 'second', 'finalrevision']) {
    state.notes.set('B.md', value);
    engine.upsertNote('B.md', parseNote('B.md', value));
  }
  state.notes.delete('A.md');
  engine.remove('A.md');
  expect((await engine.search('finalrevision')).map(hit => hit.path)).toEqual(['B.md']);
  expect(await engine.search('binding')).toEqual([]);
  expect(state.reads).toBe(1);
});

it('cannot persist unobserved file changes under the previous content digest', async () => {
  const engine = build();
  state.notes.set('B.md', 'different');
  await engine.loaded();
  state.notes.set('B.md', 'CHEMISTRY chemistry chemical alpha alphas');
  expect((await build().search('alpha')).map(hit => hit.path)).toEqual(['B.md']);
});

it('drops obsolete queries and keeps the next search usable', async () => {
  const engine = build();
  await engine.loaded();
  const controller = new AbortController();
  const old = engine.search('che', 0, 'pinyin', controller.signal);
  const latest = engine.search('chemistry');
  controller.abort();
  await expect(old).rejects.toMatchObject({ name: 'AbortError' });
  expect(await latest).toHaveLength(3);
});
