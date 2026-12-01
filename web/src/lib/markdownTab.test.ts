import { describe, expect, it } from 'vitest';
import { EditorSelection, EditorState } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import type { EditorView } from '@codemirror/view';
import { syntaxModel } from './syntaxModel';
import { indentMarkdown } from './markdownTab';

/** `|` marks the caret; `[` … `]` is not used so table brackets stay literal. */
function run(source: string, outdent = false, extra: unknown[] = []) {
  const caret = source.indexOf('¦');
  const doc = source.replace('¦', '');
  let state = EditorState.create({ doc, selection: EditorSelection.cursor(caret),
    extensions: [syntaxModel, indentUnit.of('    '), EditorState.tabSize.of(4), ...extra as never[]] });
  const view = { get state() { return state; }, composing: false,
    dispatch(...specs: never[]) { state = state.update(...specs).state; } } as unknown as EditorView;
  const handled = indentMarkdown(view, outdent);
  const { from, to } = state.selection.main;
  return { handled, doc: state.doc.toString(), selected: state.sliceDoc(from, to), from, to };
}

describe('Tab by Markdown context', () => {
  it('indents a list item with a previous sibling, together with its children', () => {
    const result = run('- a\n- b¦\n    - c\n- d');
    expect(result).toMatchObject({ handled: true, doc: '- a\n    - b\n        - c\n- d' });
  });
  it('treats a continuation line as its owning item', () => {
    expect(run('- a\n- b\n  more¦').doc).toBe('- a\n    - b\n      more');
  });
  it('leaves the first list item unchanged but consumes Tab', () => {
    expect(run('text\n\n- a¦\n- b')).toMatchObject({ handled: true, doc: 'text\n\n- a\n- b' });
  });
  it('blocks the whole selection when a selected root has no previous sibling', () => {
    const doc = '- a\n- b\n- c';
    let state = EditorState.create({ doc, selection: EditorSelection.range(0, doc.length), extensions: [syntaxModel, indentUnit.of('    ')] });
    const view = { get state() { return state; }, composing: false, dispatch(...s: never[]) { state = state.update(...s).state; } } as unknown as EditorView;
    expect(indentMarkdown(view, false)).toBe(true);
    expect(state.doc.toString()).toBe(doc);
  });
  it('indents quoted list items behind the quote prefix', () => {
    expect(run('> - a\n> - b¦').doc).toBe('> - a\n>     - b');
  });
  it('outdents only nested items', () => {
    expect(run('- a\n    - b¦\n        - c', true).doc).toBe('- a\n- b\n    - c');
    expect(run('- a¦\n- b', true)).toMatchObject({ handled: true, doc: '- a\n- b' });
  });
  it('inserts an indent at the caret only after paragraph text', () => {
    expect(run('hello¦ world')).toMatchObject({ handled: true, doc: 'hello     world' });
    expect(run('para\n\n¦hello')).toMatchObject({ handled: true, doc: 'para\n\nhello' });
    expect(run('> ¦quoted')).toMatchObject({ handled: true, doc: '> quoted' });
    expect(run('> quo¦ted').doc).toBe('> quo    ted');
    expect(run('hello world¦', true)).toMatchObject({ handled: true, doc: 'hello world' });
  });
  it('leaves headings unchanged', () => {
    expect(run('## he¦ad')).toMatchObject({ handled: true, doc: '## head' });
    expect(run('¦## head')).toMatchObject({ handled: true, doc: '## head' });
  });
  it('falls back to CodeMirror indentation in code and YAML', () => {
    expect(run('```\nco¦de\n```').handled).toBe(false);
    expect(run('---\nkey: ¦v\n---\ntext').handled).toBe(false);
  });
  it('does not apply Markdown rules to JSON files', () => {
    expect(run('{\n¦"a": 1\n}', false, [json()]).handled).toBe(false);
  });
});

describe('Tab in table source', () => {
  const table = '| h1 | h2 |\n| --- | --- |\n| c1 | c2 |';
  it('moves to the next cell and selects its content', () => {
    const result = run(table.replace('h1', 'h¦1'));
    expect(result).toMatchObject({ handled: true, doc: table, selected: 'h2' });
  });
  it('moves from the last header cell to the first body cell', () => {
    expect(run(table.replace('h2', 'h¦2')).selected).toBe('c1');
  });
  it('moves backward across rows and stays at the first cell', () => {
    expect(run(table.replace('c1', 'c¦1'), true).selected).toBe('h2');
    expect(run(table.replace('h1', '¦h1'), true)).toMatchObject({ handled: true, doc: table, from: 2, to: 2 });
  });
  it('appends a row after the last cell', () => {
    const result = run(table.replace('c2', 'c¦2'));
    expect(result.doc).toBe(table + '\n|   |   |');
    expect(result.from).toBe(table.length + 3);
  });
  it('keeps quote prefixes and cells without outer pipes', () => {
    const quoted = '> a | b\n> --- | ---\n> c | d';
    const next = run(quoted.replace('a |', 'a¦ |'));
    expect(next.selected).toBe('b');
    expect(run(quoted.replace('| d', '| d¦')).doc).toBe(quoted + '\n> |   |   |');
  });
  it('treats an escaped pipe as cell text', () => {
    expect(run('| a \\| b¦ | c |\n| --- | --- |').selected).toBe('c');
  });
});
