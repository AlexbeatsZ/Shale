import { describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ raw: '' }));
vi.mock('./vaultFile.js', () => ({ readFileText: async () => fixture.raw, getVaultRoot: () => '/fixture' }));
vi.mock('./catalog.js', () => ({ catalog: {}, VaultCatalog: class {}, CORE_LIST_PROPS: [], CATALOG_SCHEMA_VERSION: 1 }));
import { parseNote } from './markdown.js';
import { QmdEngine } from './search.js';
import { SourceDocument } from '@shale/markdown-core';

describe('search navigation source coordinates', () => {
  it('skips stroke payloads while mapping later Markdown blocks to the original board', async () => {
    const ink = '<!-- ink ab 0 blue notein:5:80:30:40 ' + 'encoded'.repeat(20000) + ' -->';
    fixture.raw = ['\ufeff---', 'shale-board: 1', 'title: Board', '---', '', ink,
      '<!-- block ac 0 0 160 -->', 'target [[Link]]', '<!-- end ac -->',
      '<!-- ink de 1 AAAA -->', '<!-- block ef 0 32 160 -->',
      '# Chapter ^heading-one', 'target', '<!-- end ef -->', ''].join('\r\n');
    const note = parseNote('board.md', fixture.raw);
    expect(note.title).toBe('Board');
    expect(note.links).toContain('Link');
    expect(note.body.trim()).toBe('target [[Link]]\n\n# Chapter ^heading-one\ntarget');
    const text = new SourceDocument(fixture.raw).text;
    const target = note.contentTargets.targets.find(t => t.id === 'heading-one')!;
    expect(target.from).toBe(text.indexOf('# Chapter'));
    expect(text.slice(target.anchor!.from, target.anchor!.to)).toContain('heading-one');
    const result = await new QmdEngine().matchesFor('board.md', ['target']);
    expect(result.sourceRanges?.map(r => r.from)).toEqual([text.indexOf('target'), text.lastIndexOf('target')]);
    expect(result.contexts[0].source?.from).toBe(text.indexOf('target'));
    expect(result.contexts[0].text).not.toContain('encoded');
  });
  it('retains the original Markdown outside boards and omits ink-only bodies', () => {
    const line = '<!-- ink ab 1 AAAA -->\n';
    expect(parseNote('plain.md', line).body).toBe(line);
    expect(parseNote('ink.md', '---\nshale-board: 1\n---\n\n' + line).body).toBe('');
  });
  it('publishes every computed source match even when context previews are truncated', async () => {
    fixture.raw = '\ufeff---\r\ntitle: Fixture\r\n---\r\n' + Array.from({ length: 30 }, (_, index) => `${index} target target ${'padding '.repeat(20)}\r\n`).join('');
    const result = await new QmdEngine().matchesFor('fixture.md', ['target'], { maxContexts: 2 });
    const text = new SourceDocument(fixture.raw).text;
    expect(result.contexts).toHaveLength(2);
    expect(result.sourceRanges).toHaveLength(60);
    expect(result.count).toBe(60);
    for (const range of result.sourceRanges!) expect(text.slice(range.from, range.to)).toBe(range.text);
  });
  it('keeps match offsets in normalized editor text after BOM and CRLF frontmatter', async () => {
    fixture.raw = '\ufeff---\r\ntitle: Fixture\r\n---\r\n\r\n正文 target\r\n\r\n' + 'filler '.repeat(30) + 'target again';
    const result = await new QmdEngine().matchesFor('fixture.md', ['target']);
    const normalized = new SourceDocument(fixture.raw).text;
    expect(result.count).toBe(2);
    expect(result.contexts).toHaveLength(2);
    for (const context of result.contexts) {
      expect(context.source).toBeDefined();
      expect(normalized.slice(context.source!.from, context.source!.to)).toBe('target');
      expect(context.source!.text).toBe('target');
    }
    expect(fixture.raw).toContain('\ufeff---\r\n');
  });
});
