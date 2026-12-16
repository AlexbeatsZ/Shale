import { EditorSelection, Facet, Prec, type EditorState, type SelectionRange, type StateField } from '@codemirror/state';
import { foldState } from '@codemirror/language';
import { EditorView, keymap, type DecorationSet } from '@codemirror/view';
import { compositionSelection } from './editorSelection';
import { livePreviewReadonly, livePreviewState } from './renderState';

// Each interval contains only lines that cannot receive the document cursor.
// A fold keeps its first line. An interactive block owns its entire source.
interface Gap { first: number; last: number; skipped: number }
export const lineGaps = Facet.define<readonly Gap[], readonly Gap[]>({ combine: values => values[0] ?? [] });

export function navigationLineGaps(callouts: StateField<DecorationSet>, ...widgets: StateField<DecorationSet>[]) {
  const fields = [foldState, callouts, ...widgets];
  return lineGaps.compute(['doc', ...fields], state => {
    const ranges: Gap[] = [];
    for (const field of fields) {
      const keepHeader = field === foldState || field === callouts;
      for (let it = state.field(field).iter(); it.value; it.next()) {
        const first = state.doc.lineAt(it.from).number + (keepHeader ? 1 : 0);
        const last = state.doc.lineAt(it.to).number;
        if (first <= last) ranges.push({ first, last, skipped: 0 });
      }
    }
    // Nested tables and folds must only contribute once.
    const gaps: Gap[] = [];
    for (const range of ranges.sort((a, b) => a.first - b.first)) {
      const prev = gaps.at(-1);
      if (prev && range.first <= prev.last + 1) prev.last = Math.max(prev.last, range.last);
      else gaps.push(range);
    }
    let skipped = 0;
    for (const gap of gaps) gap.skipped = skipped += gap.last - gap.first + 1;
    return gaps;
  });
}

export function navigationLine(state: EditorState, line: number): number {
  const gaps = state.facet(lineGaps);
  let lo = 0, hi = gaps.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (gaps[mid].first <= line) lo = mid + 1;
    else hi = mid;
  }
  const gap = gaps[lo - 1];
  return gap ? Math.max(line, gap.last) - gap.skipped : line;
}

export function moveNavigationLines(state: EditorState, line: number, amount: number): number {
  let target = navigationLine(state, line) + amount;
  for (const gap of state.facet(lineGaps)) {
    if (target < gap.first) break;
    target += gap.last - gap.first + 1;
  }
  return target;
}

/** Keep visual-line motion, but enter editable source when its replacement would be skipped. */
export function sourceBlockCursor(view: EditorView, start: SelectionRange, forward: boolean,
  visual: SelectionRange): SelectionRange {
  const state = view.state;
  if (!state.field(livePreviewState, false) || state.field(livePreviewReadonly, false) || state.readOnly ||
      view.composing || state.field(compositionSelection, false)?.active) return visual;
  const line = state.doc.lineAt(start.head), number = line.number + (forward ? 1 : -1);
  if (number < 1 || number > state.doc.lines) return visual;
  const next = state.doc.line(number), pos = next.from + Math.min(next.length, start.head - line.from);
  if (Math.abs(visual.head - start.head) <= Math.abs(pos - start.head)) return visual;
  for (const value of state.facet(EditorView.decorations)) {
    // Only blocks that reveal editable source opt in. Tables, folds and preview-only widgets have other owners.
    if (typeof value === 'function') continue;
    let covered = false;
    value.between(next.from, next.to, (from, to, decoration) => {
      if (decoration.spec.block && decoration.spec.sourceNavigation && from <= next.from && to >= next.to && to > from) covered = true;
    });
    if (covered) return EditorSelection.cursor(pos, start.assoc, undefined, visual.goalColumn);
  }
  return visual;
}

function move(forward: boolean, extend: boolean) {
  return (view: EditorView): boolean => {
    let corrected = false;
    const ranges = view.state.selection.ranges.map(range => {
      if (!extend && !range.empty) return EditorSelection.cursor(forward ? range.to : range.from);
      const visual = view.moveVertically(range, forward), next = sourceBlockCursor(view, range, forward, visual);
      corrected ||= next !== visual;
      return extend ? EditorSelection.range(range.anchor, next.head, next.goalColumn) : next;
    });
    if (!corrected) return false;
    view.dispatch({ selection: EditorSelection.create(ranges, view.state.selection.mainIndex),
      scrollIntoView: true, userEvent: 'select' });
    return true;
  };
}

export const sourceNavigation = Prec.high(keymap.of([
  { key: 'ArrowDown', run: move(true, false), shift: move(true, true) },
  { key: 'ArrowUp', run: move(false, false), shift: move(false, true) },
]));
