import { beforeEach, expect, it, vi } from 'vitest';
import express from 'express';

vi.mock('./calloutConfiguration.js', () => ({ readCalloutConfiguration: async () => ({ configuration: { types: {} } }) }));

vi.mock('./search.js', () => ({ qmd: {} }));

import { VaultCatalog, catalog, replaceCatalog } from './catalog.js';
import { parseNote } from './markdown.js';
import { backlinksFor, graphData, rebuildGraphFromCatalog, updateLinkGraphFromNote } from './links.js';
import { searchRouter } from '../routes/search.js';

beforeEach(() => {
  replaceCatalog(new VaultCatalog());
  rebuildGraphFromCatalog();
});

function put(path: string, text: string, searchFirst = false) {
  const note = parseNote(path, text);
  if (searchFirst) catalog.putNote(path, note);
  updateLinkGraphFromNote(path, note);
}

function linkSource(target: string) {
  const note = parseNote('source.md', '');
  note.links = [target];
  updateLinkGraphFromNote('source.md', note);
}

it('filters by exact file before applying the suggestion limit', () => {
  put('other.md', '# Other ^heading-other');
  put('folder/wanted.md', '# Wanted ^heading-wanted');
  expect(catalog.suggestContentTargets('', 1, 'folder/wanted.md')).toEqual([
    { id: 'heading-wanted', kind: 'heading', label: 'Wanted', path: 'folder/wanted.md' },
  ]);
  expect(catalog.suggestContentTargets('', 1, 'missing.md')).toEqual([]);
});

it('finds attachment backlinks from dependency candidates and rejects ambiguous filenames', () => {
  catalog.putPath('assets/diagram.png');
  put('chapter.md', '![[diagram.png|示意图#width=300#dark]]');
  put('other.md', '[[assets/diagram.png]]');
  put('unrelated.md', '[[missing.png]]');
  expect(backlinksFor('assets/diagram.png')).toEqual(['chapter.md', 'other.md']);
  catalog.putPath('another/diagram.png');
  expect(backlinksFor('assets/diagram.png')).toEqual(['other.md']);
  catalog.remove('another/diagram.png');
  expect(backlinksFor('assets/diagram.png')).toEqual(['chapter.md', 'other.md']);
  put('chapter.md', 'removed');
  expect(backlinksFor('assets/diagram.png')).toEqual(['other.md']);
});

it('resolves global identities and ordinary local fragments, rejecting scoped typed spellings', () => {
  put('folder/target.md', '# Title ^heading-title\n\ntext');
  put('source.md', 'legacy ^old\n');
  expect(catalog.resolve('^heading-title', 'source.md')).toMatchObject({ status: 'resolved', path: 'folder/target.md', fragment: '^heading-title', candidates: ['folder/target.md'], targetOccurrences: [{ path: 'folder/target.md', valid: true }] });
  expect(catalog.resolve('#^heading-title', 'source.md')).toMatchObject({ status: 'denied' });
  expect(catalog.resolve('folder/target.md#^heading-title', 'source.md')).toMatchObject({ status: 'denied' });
  expect(catalog.resolve('#^old', 'source.md')).toMatchObject({ status: 'resolved', path: 'source.md', fragment: '^old' });
  expect(catalog.resolve('^heading-missing', 'folder/target.md')).toMatchObject({ status: 'missing', path: '', candidates: [], targetOccurrences: [] });
  expect(catalog.resolve('^heading-title|alias')).toMatchObject({ alias: 'alias', path: 'folder/target.md' });
});

it('never chooses a duplicate, including same-file definitions and invalid typed anchors', () => {
  put('one.md', '# One ^heading-id\n');
  put('two.md', '# Two ^heading-id\n');
  expect(catalog.resolve('^heading-id', 'one.md')).toMatchObject({ status: 'ambiguous', path: '', candidates: ['one.md', 'two.md'], targetOccurrences: [{ path: 'one.md', valid: true }, { path: 'two.md', valid: true }] });
  expect(catalog.suggestContentTargets('heading-id')).toEqual([]);
  put('two.md', '# Two ^heading-other\n');
  put('one.md', '# One ^heading-id\n\n# Again ^heading-id\n');
  expect(catalog.resolve('^heading-id')).toMatchObject({ status: 'ambiguous', path: '', candidates: ['one.md'], targetOccurrences: expect.arrayContaining([{ path: 'one.md', valid: false }]) });
  put('one.md', 'plain ^heading-id\n');
  expect(catalog.resolve('^heading-id')).toMatchObject({ status: 'ambiguous', path: '', targetOccurrences: [{ path: 'one.md', valid: false }] });
});

it('refreshes backlinks after target moves, duplicate introduction, recovery and removal even after catalog changes first', () => {
  linkSource('^heading-id');
  put('old.md', '# Old ^heading-id\n', true);
  expect(backlinksFor('old.md')).toEqual(['source.md']);
  put('old.md', '# Old\n', true);
  expect(backlinksFor('old.md')).toEqual([]);
  put('new.md', '# New ^heading-id\n', true);
  expect(backlinksFor('new.md')).toEqual(['source.md']);
  put('duplicate.md', '# Duplicate ^heading-id\n', true);
  expect(backlinksFor('new.md')).toEqual([]);
  catalog.remove('duplicate.md');
  updateLinkGraphFromNote('duplicate.md', undefined, true);
  expect(backlinksFor('new.md')).toEqual(['source.md']);
  catalog.remove('new.md');
  updateLinkGraphFromNote('new.md', undefined, true);
  expect(backlinksFor('new.md')).toEqual([]);
  expect(catalog.resolve('^heading-id')).toMatchObject({ status: 'missing' });
});

it('restores cached metadata and dependencies and bounds unique suggestions', () => {
  for (let index = 0; index < 105; index++) put(`${index}.md`, `# Title ${index} ^heading-${index}\n`);
  const restored = VaultCatalog.restore(JSON.parse(JSON.stringify(catalog.serialize())));
  replaceCatalog(restored);
  rebuildGraphFromCatalog();
  expect(catalog.resolve('^heading-10')).toMatchObject({ status: 'resolved', path: '10.md' });
  expect(catalog.suggestContentTargets('', 1000)).toHaveLength(100);
  expect(catalog.suggestContentTargets('Title 10', 2)).toHaveLength(2);
  expect(catalog.suggestContentTargets('^heading-10', 1)).toEqual([{ id: 'heading-10', kind: 'heading', label: 'Title 10', path: '10.md' }]);
  linkSource('^heading-10');
  expect(backlinksFor('10.md')).toEqual(['source.md']);
  put('10.md', '# Removed\n', true);
  expect(backlinksFor('10.md')).toEqual([]);
});

it('preserves bare global destinations when parsing real wikilinks and explicit local links', () => {
  expect(parseNote('source.md', '[[^heading-id]] [[#^heading-id]]').links).toEqual(['^heading-id', '#^heading-id']);
});

it('keeps unresolved global graph identities separate without filename fallback', () => {
  const note = parseNote('source.md', '');
  note.links = ['^heading-first', '^heading-second'];
  updateLinkGraphFromNote('source.md', note);
  catalog.putPath('^heading-first.md');
  expect(catalog.resolve('^heading-first')).toMatchObject({ status: 'missing', path: '' });
  expect(graphData().nodes.filter(node => node.kind === 'unresolved').map(node => node.id)).toEqual(['unresolved:^heading-first', 'unresolved:^heading-second']);
});

it.each(['heading', 'eq', 'fig', 'svg', 'mermaid', 'code', 'proof', 'range'] as const)('indexes the %s namespace through the core metadata contract', namespace => {
  const id = `${namespace}-stable`;
  const note = parseNote('target.md', '');
  const kind = namespace === 'eq' ? 'equation' : namespace === 'fig' ? 'figure' : namespace === 'proof' ? 'callout' : namespace;
  const label = namespace === 'eq' ? 'Eq. (0-1)' : namespace === 'fig' ? 'Fig. 0-1' : namespace === 'proof' ? 'Proof 0-1' :
    namespace === 'code' ? 'Code 0-1' : namespace === 'svg' ? 'SVG 0-1' : namespace === 'mermaid' ? 'Mermaid 0-1' : namespace;
  note.contentTargets = { targets: [{ id, kind, from: 0, to: 0, focus: { from: 0, to: 0 }, label, number: '0-1', type: namespace, protectedSpans: [] }], issues: [] };
  catalog.putNote('target.md', note);
  expect(catalog.resolve(`^${id}`)).toMatchObject({ status: 'resolved', path: 'target.md', fragment: `^${id}` });
  expect(catalog.suggestContentTargets(id)).toEqual([{ id, kind, label, path: 'target.md' }]);
  note.contentTargets.targets.push({ ...note.contentTargets.targets[0] });
  catalog.putNote('target.md', note);
  expect(catalog.resolve(`^${id}`)).toMatchObject({ status: 'ambiguous', path: '', targetOccurrences: [{ path: 'target.md', valid: true }, { path: 'target.md', valid: true }] });
  expect(catalog.suggestContentTargets(id)).toEqual([]);
});

it('serves global occurrences and bounded unique suggestions using existing resolve and search routes', async () => {
  put('one.md', '# One ^heading-id\n\n# Unique ^heading-unique\n');
  put('two.md', '# Two ^heading-id\n');
  put('refs.md', '[[^heading-unique|alias]] ![[^heading-unique]] [url](one.md%23%5Eheading-unique)\n\n`[[^heading-id]]`');
  const app = express();
  app.use('/api', searchRouter);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing test address');
    const base = `http://127.0.0.1:${address.port}/api`;
    const resolved = await fetch(`${base}/resolve?target=%5Eheading-id&sourcePath=one.md`).then(response => response.json());
    expect(resolved).toMatchObject({ path: null, fragment: '^heading-id', status: 'ambiguous', candidates: ['one.md', 'two.md'], targetOccurrences: [{ path: 'one.md', valid: true }, { path: 'two.md', valid: true }] });
    const suggested = await fetch(`${base}/content-targets?query=heading&limit=1000`).then(response => response.json());
    expect(suggested).toEqual({ targets: [{ id: 'heading-unique', kind: 'heading', label: 'Unique', path: 'one.md' }], equations: [] });
    const local = await fetch(`${base}/resolve?target=%23%5Eheading-id&sourcePath=one.md`).then(response => response.json()) as { path: string };
    expect(local.path).toBeNull();
    expect(local).toMatchObject({ status: 'denied' });
    expect(local).not.toHaveProperty('targetOccurrences');
    const referencing = await fetch(`${base}/content-reference-files?ids=${encodeURIComponent(JSON.stringify(['heading-unique']))}`).then(response=>response.json());
    expect(referencing).toEqual({paths:['refs.md']});
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

it('filters by kind before the limit and searches numbered equation TeX', () => {
  put('physics.md', '# Relativity ^heading-relativity\n\n$$\nE = mc^2\n$$ ^eq-mass-energy\n');
  expect(catalog.suggestContentTargets('mc^2', 10, undefined, 'equation')).toEqual([
    { id: 'eq-mass-energy', kind: 'equation', label: 'Eq. (1-1)', detail: 'E = mc^2', path: 'physics.md' },
  ]);
  expect(catalog.suggestContentTargets('', 1, undefined, 'equation').map(target => target.id)).toEqual(['eq-mass-energy']);
  expect(catalog.suggestContentTargets('mc^2', 10, undefined, 'heading')).toEqual([]);
});

it('finds unidentified equations by complete display number in the existing catalog and after restore', () => {
  const catalog = new VaultCatalog();
  const raw = Array.from({length: 8}, (_, n) => '# Chapter ' + (n + 1)).join('\n\n') + '\n\n'
    + Array.from({length: 27}, (_, n) => '$$x=' + (n + 1) + '$$' + (n === 1 ? ' ^eq-only-two' : '')).join('\n\n');
  catalog.putNote('formulas.md', parseNote('formulas.md', raw));
  catalog.putNote('other.md', parseNote('other.md', '# Other\n\n$$z$$'));
  expect(catalog.suggestUnidentifiedEquations('8-27').map(value => [value.path, value.number, value.tex])).toEqual([['formulas.md', '8-27', 'x=27']]);
  expect(catalog.suggestUnidentifiedEquations('eq-8-27', 50, 'formulas.md')).toHaveLength(1);
  expect(catalog.suggestUnidentifiedEquations('8-1', 50, 'formulas.md').map(value => value.number)).toEqual([
    '8-1', '8-10', '8-11', '8-12', '8-13', '8-14', '8-15', '8-16', '8-17', '8-18', '8-19',
  ]);
  expect(catalog.suggestUnidentifiedEquations('8-27', 50, 'other.md')).toEqual([]);
  expect(VaultCatalog.restore(JSON.parse(JSON.stringify(catalog.serialize()))).suggestUnidentifiedEquations('8-27')).toHaveLength(1);
});

it('reserves the first results in both budgets for matches in the preferred note without widening scope', () => {
  for (let i = 0; i < 101; i++) put(i + '.md', '$$x$$ ^eq-other-' + i + '\n\n$$y$$');
  put('local.md', '$$x$$ ^eq-local\n\n$$z$$');
  expect(catalog.suggestContentTargets('eq', 2, undefined, undefined, undefined, 'local.md').map(x => x.path))
    .toEqual(['local.md', '0.md']);
  expect(catalog.suggestUnidentifiedEquations('eq', 2, undefined, 'local.md').map(x => x.path))
    .toEqual(['local.md', '0.md']);
  expect(catalog.suggestContentTargets('eq-other', 1, undefined, undefined, undefined, 'local.md')[0].path).toBe('0.md');
  expect(catalog.suggestUnidentifiedEquations('eq', 2, '5.md', 'local.md').map(x => x.path)).toEqual(['5.md']);
});

it('checks answer names and occupied suffixes across notes, including invalid identities', () => {
  put('a.md', '$$x$$ ^eq-x\n\n$$y$$ ^eq-x-3\n\n$$z$$ ^eq-xy');
  put('b.md', 'unbound ^eq-x-2\n\n~~~python\nx\n~~~\n^code-x');
  const found = catalog.occupiedContentIds(new Set(['eq-x', 'code-x']));
  expect(found.map(item => item.id).sort()).toEqual(['code-x', 'eq-x', 'eq-x-2', 'eq-x-3']);
  expect(found.find(item => item.id === 'eq-x-2')?.paths).toEqual(['b.md']);
});

it('looks up unique question paths after a move and rejects missing or duplicated anchors', async () => {
  const id = 'msg-u-' + 'a'.repeat(32);
  const note = '@我{} ^' + id + '\n\n问题\n';
  put('学习/甲/会话.md', note);
  const app = express();
  app.use(express.json());
  app.use('/api', searchRouter);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('Missing address');
    const lookup = () => fetch('http://127.0.0.1:' + address.port + '/api/agent-memory-sources', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [id, id.replace(/a/g, 'b')] }),
    }).then(response => response.json());
    expect(await lookup()).toEqual(['学习/甲/会话.md', null]);
    put('学习/会话.md', note);
    expect(await lookup()).toEqual([null, null]);
    put('学习/甲/会话.md', '');
    expect(await lookup()).toEqual(['学习/会话.md', null]);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
