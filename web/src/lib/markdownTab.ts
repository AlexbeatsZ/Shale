import type { EditorView } from '@codemirror/view';
import { countColumn, EditorSelection, type ChangeSpec, type EditorState, type Line } from '@codemirror/state';
import { getIndentUnit, indentString, indentUnit, language } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { syntaxModel } from './syntaxModel';
import { markdownListFold, markdownListLine } from './listLayout';

/**
 * Tab / Shift+Tab by source context (PRD 1.88, docs/design/editor-tab-and-syntax.md).
 * Returns false only where the CodeMirror indentation fallback is correct
 * (code blocks, YAML front matter, non-Markdown files); every other Markdown
 * position consumes the key, even when nothing changes, so focus stays here.
 */
export function indentMarkdown(view: EditorView, outdent: boolean): boolean {
  const { state } = view;
  if (state.readOnly || view.composing || !isMarkdown(state)) return false;
  const main = state.selection.main;
  const table = tableAt(state, main.head);
  if (table) {
    if (state.doc.lineAt(main.from).number === state.doc.lineAt(main.to).number) moveTableCell(view, table, outdent);
    return true;
  }

  const kinds = new Map<number, LineKind>();
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number;
    const last = state.doc.lineAt(range.to > range.from ? range.to - 1 : range.to).number;
    for (let number = first; number <= last; number++) if (!kinds.has(number)) kinds.set(number, lineKind(state, state.doc.line(number)));
  }
  const values = [...kinds.values()];
  // Code and YAML keep CodeMirror's own indentation; a selection that mixes
  // them with Markdown text is ambiguous and changes nothing.
  if (values.every(kind => kind.type === 'code' || kind.type === 'frontmatter')) return false;
  if (values.some(kind => kind.type === 'code' || kind.type === 'frontmatter')) return true;

  const items = values.flatMap(kind => kind.type === 'list' ? [kind.item] : []);
  if (items.length) {
    const roots = items.filter((item, index) => items.findIndex(other => other.from === item.from) === index &&
      !items.some(other => other !== item && other.from < item.from && other.to >= item.to));
    const allowed = roots.every(item => outdent ? isNested(item) : hasPreviousItem(item));
    if (allowed) shiftListItems(view, roots, outdent);
    return true;
  }

  if (outdent) return true;
  const unit = state.facet(indentUnit);
  const change = state.changeByRange(range => {
    const line = state.doc.lineAt(range.head), kind = kinds.get(line.number);
    if (!range.empty || kind?.type !== 'text' || kind.heading) return { range };
    const before = state.sliceDoc(line.from + kind.contentFrom, range.head);
    if (!before.trim()) return { range };
    return { changes: { from: range.head, insert: unit }, range: EditorSelection.cursor(range.head + unit.length) };
  });
  if (!change.changes.empty) view.dispatch(change, { scrollIntoView: true, userEvent: 'input.indent' });
  return true;
}

function isMarkdown(state: EditorState) {
  const current = state.facet(language);
  return !current || current.name === 'markdown';
}

type LineKind =
  | { type: 'frontmatter' | 'code' }
  | { type: 'list'; item: SyntaxNode }
  | { type: 'text'; heading: boolean; contentFrom: number };

function lineKind(state: EditorState, line: Line): LineKind {
  const model = state.field(syntaxModel);
  if (model.frontmatter && line.from < model.frontmatter.to) return { type: 'frontmatter' };
  const start = line.from + (line.text.match(/^[ \t]*/)?.[0].length ?? 0);
  for (let node: SyntaxNode | null = model.tree.resolveInner(start, 1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock') return { type: 'code' };
    if (node.name === 'Document') break;
  }
  const context = markdownListLine(state, line);
  if (context) return { type: 'list', item: context.item };
  let heading = false;
  for (let node: SyntaxNode | null = model.tree.resolveInner(line.to, -1); node; node = node.parent)
    if (/^ATXHeading|^BodyHeading$/.test(node.name) && state.doc.lineAt(node.from).number === line.number) heading = true;
  const quote = line.text.match(/^(?: {0,3}>[ \t]?)+/)?.[0].length ?? 0;
  return { type: 'text', heading, contentFrom: quote };
}

/** Quote marks of continuation lines sit between sibling items. */
function hasPreviousItem(item: SyntaxNode) {
  for (let sibling = item.prevSibling; sibling; sibling = sibling.prevSibling) if (sibling.name === 'ListItem') return true;
  return false;
}

function isNested(item: SyntaxNode) {
  return item.parent?.parent?.name === 'ListItem';
}

/** Root items move together with their descendants; quote prefixes stay in place. */
function shiftListItems(view: EditorView, roots: readonly SyntaxNode[], outdent: boolean) {
  const { state } = view;
  const lines = new Map<number, number>();
  for (const item of roots) {
    const header = state.doc.lineAt(item.from);
    const context = markdownListLine(state, header);
    const end = state.doc.lineAt(markdownListFold(state, header)?.to ?? header.to).number;
    for (let number = header.number; number <= end; number++) lines.set(number, context?.quoteDepth ?? 0);
  }
  const changes: ChangeSpec[] = [];
  for (const [number, quoteDepth] of [...lines].sort(([a], [b]) => a - b)) {
    const line = state.doc.line(number);
    let quote = 0;
    for (let depth = 0; depth < quoteDepth; depth++) quote += line.text.slice(quote).match(/^ {0,3}>[ \t]?/)?.[0].length ?? 0;
    const start = line.from + quote;
    if (!outdent) {
      if (line.text.slice(quote).trim()) changes.push({ from: start, insert: state.facet(indentUnit) });
      continue;
    }
    const whitespace = line.text.slice(quote).match(/^[ \t]*/)?.[0] ?? '';
    const indent = indentString(state, Math.max(0, countColumn(whitespace, state.tabSize) - getIndentUnit(state)));
    let keep = 0;
    while (keep < whitespace.length && keep < indent.length && whitespace[keep] === indent[keep]) keep++;
    if (keep < whitespace.length || keep < indent.length) changes.push({ from: start + keep, to: start + whitespace.length, insert: indent.slice(keep) });
  }
  if (!changes.length) return;
  const changeSet = state.changes(changes);
  view.dispatch({ changes: changeSet, selection: state.selection.map(changeSet, 1), scrollIntoView: true, userEvent: 'input.indent' });
}

/* ---------------- tables ---------------- */

interface Cell { from: number; to: number; contentFrom: number; contentTo: number }
interface Row { node: SyntaxNode; cells: Cell[] }
interface TableContext { table: SyntaxNode; rows: Row[]; delimiter: SyntaxNode | null }

function tableAt(state: EditorState, pos: number): TableContext | null {
  const model = state.field(syntaxModel);
  for (let node: SyntaxNode | null = model.tree.resolveInner(pos, -1); node; node = node.parent) {
    if (node.name !== 'Table') continue;
    const rows: Row[] = [];
    let delimiter: SyntaxNode | null = null;
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.name === 'TableHeader' || child.name === 'TableRow') rows.push({ node: child, cells: rowCells(state, child) });
      else if (child.name === 'TableDelimiter' && !delimiter) delimiter = child;
    }
    return rows.length ? { table: node, rows, delimiter } : null;
  }
  return null;
}

/** GFM cell bounds: unescaped pipes split cells; outer pipes are optional. */
function rowCells(state: EditorState, row: SyntaxNode): Cell[] {
  const text = state.sliceDoc(row.from, row.to);
  const pipes: number[] = [];
  let escaped = false;
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '|' && !escaped) pipes.push(index);
    escaped = !escaped && text[index] === '\\';
  }
  const starts = pipes.length && !text.slice(0, pipes[0]).trim() ? pipes : [-1, ...pipes];
  const cells: Cell[] = [];
  for (let index = 0; index < starts.length; index++) {
    const from = starts[index] + 1, to = index + 1 < starts.length ? starts[index + 1] : text.length;
    const body = text.slice(from, to);
    if (index + 1 === starts.length && !body.trim() && starts.length > 1) break;
    const lead = body.length - body.trimStart().length, content = body.trim();
    cells.push({ from: row.from + from, to: row.from + to,
      contentFrom: row.from + from + (content ? lead : Math.min(1, body.length)), contentTo: row.from + from + (content ? lead + content.length : Math.min(1, body.length)) });
  }
  return cells;
}

function moveTableCell(view: EditorView, context: TableContext, backward: boolean) {
  const { state } = view;
  const head = state.selection.main.head, line = state.doc.lineAt(head);
  const order = context.rows.flatMap((row, rowIndex) => row.cells.map((cell, cellIndex) => ({ cell, rowIndex, cellIndex })));
  const current = order.findIndex(({ cell }) => head >= cell.from && head <= cell.to && state.doc.lineAt(cell.from).number === line.number);
  let target: number;
  if (current >= 0) target = current + (backward ? -1 : 1);
  else if (backward) target = order.map(({ cell }) => cell.to < head).lastIndexOf(true);
  else { target = order.findIndex(({ cell }) => cell.from > head); if (target < 0) target = order.length; }
  if (target >= 0 && target < order.length) {
    const { cell } = order[target];
    view.dispatch({ selection: EditorSelection.range(cell.contentFrom, cell.contentTo), scrollIntoView: true, userEvent: 'select' });
    return;
  }
  if (backward) return;
  // Past the last cell: append an empty row with the header's column count.
  const columns = Math.max(1, context.rows[0].cells.length);
  const last = context.rows.at(-1)!.node;
  const lastLine = state.doc.lineAt(last.from);
  const tail = context.delimiter && context.delimiter.from > last.from ? context.delimiter : last;
  const tailLine = state.doc.lineAt(tail.from);
  const prefix = state.sliceDoc(tailLine.from, tail.from);
  const row = '|' + '   |'.repeat(columns);
  const insertAt = Math.max(lastLine.to, tailLine.to);
  view.dispatch({ changes: { from: insertAt, insert: state.lineBreak + prefix + row },
    selection: EditorSelection.cursor(insertAt + state.lineBreak.length + prefix.length + 2), scrollIntoView: true, userEvent: 'input' });
}
