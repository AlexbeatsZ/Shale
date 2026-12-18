import { EditorSelection, findClusterBreak } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

export type Point = { view: EditorView; pos: number };
export type Direction = 'h' | 'j' | 'k' | 'l';
type Cell = {
  parent: EditorView; from: number; to: number; offset: number;
  edit?: (pos: number) => void;
};
export const cells = new WeakMap<HTMLTableCellElement, Cell>();
export function cellOf(view: EditorView) {
  const element = view.dom.closest<HTMLTableCellElement>('.cm-cell-edit');
  const cell = element && cells.get(element);
  return element && cell ? { ...cell, element } : undefined;
}
export function outer(p: Point): Point {
  const cell = cellOf(p.view);
  return cell ? { view: cell.parent, pos: cell.offset + p.pos } : p;
}
export function cellView(cell: Element) {
  const dom = cell.querySelector<HTMLElement>('.cm-editor');
  return dom && EditorView.findFromDOM(dom);
}
function tableAt(view: EditorView, from: number) {
  return [...view.contentDOM.querySelectorAll<HTMLTableElement>('.cm-table-wrap[data-table-from="' + from + '"] .cm-table')]
    .find(table => table.closest('.cm-content') === view.contentDOM);
}
export function reopen(cell: NonNullable<ReturnType<typeof cellOf>>, pos: number, edit: boolean, ready: (p: Point) => void) {
  const row = (cell.element.parentElement as HTMLTableRowElement).rowIndex, col = cell.element.cellIndex;
  // Blur commits synchronously in the fragment's queued microtask. A changed
  // cell rebuilds the entire table, so don't focus the old DOM.
  queueMicrotask(() => {
    const { parent, from } = cell;
    if (!parent.dom.isConnected || !parent.hasFocus) return;
    const target = tableAt(parent, from)?.rows[row]?.cells[col];
    if (!target) return;
    if (edit) { cells.get(target)?.edit?.(pos); return; }
    const show = () => {
      if (!target.isConnected || !parent.hasFocus) return;
      const view = cellView(target);
      if (view) ready({ view, pos: Math.min(view.state.doc.length, pos) });
    };
    if (cellView(target)) show(); else requestAnimationFrame(show);
  });
}
export function step(p: Point, forward: boolean) {
  const row = p.view.state.doc.lineAt(p.pos);
  return row.from + findClusterBreak(row.text, p.pos - row.from, forward);
}
export function at(view: EditorView, pos: number, insert = false): Point {
  const row = view.state.doc.lineAt(pos);
  return { view, pos: !insert && pos === row.to && row.length ? step({ view, pos }, false) : pos };
}
function inside(p: Point, dir: Direction, insert: boolean) {
  const { view, pos } = p, forward = dir === 'j' || dir === 'l';
  if (dir === 'h' || dir === 'l') {
    const next = at(view, step(p, forward), insert);
    if (next.pos !== pos) return next;
    return;
  }
  const start = EditorSelection.cursor(pos);
  const edge = view.moveToLineBoundary(start, forward, true);
  if (forward ? edge.head >= view.state.doc.length : edge.head <= 0) return;
  const moved = view.moveVertically(start, forward);
  if (moved.head !== pos) return at(view, moved.head, insert);
}
function enter(cell: HTMLTableCellElement | undefined, dir: Direction, insert: boolean) {
  if (!cell) return;
  const view = cellView(cell);
  if (!view) return;
  const end = view.state.doc.length;
  return at(view, dir === 'h' ? end : dir === 'k' ?
    view.moveToLineBoundary(EditorSelection.cursor(end), false, true).head : 0, insert);
}

// Only actual block replacements count. An explicitly revealed block or a
// source-mode table therefore has no special navigation at all.
function blockAt(view: EditorView, n: number) {
  const row = view.state.doc.line(n);
  for (const set of view.state.facet(EditorView.decorations)) {
    if (typeof set === 'function') continue;
    let block: { first: number; last: number; table?: number; graphic: boolean } | undefined;
    set.between(row.from, row.to, (from, to, deco) => {
      if (!deco.spec.block || to <= from || from > row.from || to < row.to) return;
      block = { first: view.state.doc.lineAt(from).number, last: view.state.doc.lineAt(to).number,
        table: deco.spec.tableFrom, graphic: !!deco.spec.graphic };
    });
    if (block) return block;
  }
}

export function destination(view: EditorView, n: number, dir: Direction, insert = false, live = false, column = 0): Point | undefined {
  const doc = view.state.doc, forward = dir === 'j' || dir === 'l';
  while (n >= 1 && n <= doc.lines) {
    const block = blockAt(view, n);
    if (!block || (live && !block.graphic && block.table === undefined)) {
      const row = doc.line(n);
      return at(view, dir === 'h' ? row.to : Math.min(row.to, row.from + column), insert);
    }
    if (block.table !== undefined) {
      const table = tableAt(view, block.table);
      const row = table?.rows[forward ? 0 : table.rows.length - 1];
      const p = enter(row?.cells[dir === 'h' ? row.cells.length - 1 : 0], dir, insert);
      if (p) return p;
    }
    n = forward ? block.last + 1 : block.first - 1;
  }
}

export function travel(p: Point, dir: Direction, insert = false, live = false): Point | undefined {
  const cell = cellOf(p.view), forward = dir === 'j' || dir === 'l';
  const vertical = dir === 'j' || dir === 'k', delta = forward ? 1 : -1;
  if (cell) {
    const next = inside(p, dir, insert);
    if (next) return next;
    const row = cell.element.parentElement as HTMLTableRowElement;
    const table = row.closest('table')!;
    const neighbor = vertical ? table.rows[row.rowIndex + delta]?.cells[cell.element.cellIndex]
      : row.cells[cell.element.cellIndex + delta];
    if (neighbor) return enter(neighbor, dir, insert);
    const doc = cell.parent.state.doc;
    const first = doc.lineAt(cell.from).number;
    const n = forward ? doc.lineAt(cell.to).number + 1 : (blockAt(cell.parent, first)?.first ?? first) - 1;
    return destination(cell.parent, n, dir, insert, live);
  }
  const { view, pos } = p, row = view.state.doc.lineAt(pos);
  if (!vertical) {
    const next = inside(p, dir, insert);
    if (next) return live ? undefined : next;
  } else if (live) {
    const edge = view.moveToLineBoundary(EditorSelection.cursor(pos), forward, true);
    if (forward ? edge.head < row.to : edge.head > row.from) return;
  }
  const n = row.number + delta;
  if (live && (n < 1 || n > view.state.doc.lines || !blockAt(view, n))) return;
  if (!vertical && (n < 1 || n > view.state.doc.lines || blockAt(view, n)?.table === undefined)) return;
  const next = destination(view, n, dir, insert, live, vertical ? pos - row.from : 0);
  if (live && next?.view === view && view.state.doc.lineAt(next.pos).number === n) return;
  return next;
}
