import { describe, expect, it } from 'vitest';
import { analyzeMarkdown, changeFootnoteBody, footnoteBody, footnotes, SourceDocument, DocumentSession } from './index.js';

function fixture(source: string) { const model = analyzeMarkdown(new SourceDocument(source).text); return { model, note: footnotes(model).notes[0] }; }

describe('footnote body editing through the source session', () => {
  it.each([
    ['body[^n]\n\n[^n]: ', ''],
    ['body[^n]\n\n[^n]: first\n    second\n\n    - nested\n\nend', 'first\nsecond\n\n- nested'],
    ['body[^名]\n\n> [!note] Box\n> [^名]: first\n>     second\n>\n>     - nested\n\nafter', 'first\nsecond\n\n- nested'],
    ['body[^n]\n\n- [^n]: first\n      second\n\nafter', 'first\nsecond'],
    ['inline ^[first **bold** and [link](target)]', 'first **bold** and [link](target)'],
  ])('reads only editable content: %s', (source, expected) => {
    const { model, note } = fixture(source);
    expect(footnoteBody(model, note)?.text).toBe(expected);
  });
  it.each(['', 'first', 'first\nsecond', 'first\n\n- list', 'first\n\n', 'first  '])('keeps new body and trailing input inside the definition: %j', value => {
    const { model, note } = fixture('body[^n]\n\n[^n]: ');
    const next = changeFootnoteBody(model, note, value).model;
    expect(footnoteBody(next, footnotes(next).notes[0])?.text).toBe(value);
    expect(footnotes(next).notes[0].references).toEqual(note.references);
  });
  it('retains quote/list context, source bytes outside the patch and shared undo', () => {
    const raw = '\ufeffbody[^n]\r\n\r\n> [!note] Box\r\n> [^n]: original\r\n>     continuation\r\n\r\nafter\r\n';
    const session = new DocumentSession('note.md', raw, undefined, async () => ({}));
    const note = footnotes(session.analysis).notes[0];
    const prepared = changeFootnoteBody(session.analysis, note, 'edited\n\n- nested');
    session.edit(0, [prepared.change], 'footnote'); session.acceptAnalysis(prepared.model);
    expect(session.snapshot.raw).toBe(raw.replace('original\r\n>     continuation', 'edited\r\n>     \r\n>     - nested'));
    session.undo(); expect(session.snapshot.raw).toBe(raw);
    session.redo(); expect(footnoteBody(session.analysis, footnotes(session.analysis).notes[0])?.text).toBe('edited\n\n- nested');
  });
  it('rejects ambiguous definitions and inline edits that escape their original boundary', () => {
    const duplicate = fixture('body[^n]\n\n[^n]: one\n\n[^n]: two');
    expect(() => changeFootnoteBody(duplicate.model, duplicate.note, 'x')).toThrow(/缺失或重复/);
    const inline = fixture('before ^[body] after');
    expect(() => changeFootnoteBody(inline.model, inline.note, 'body] outside')).toThrow(/边界/);
  });
});
