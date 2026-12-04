import { EditorSelection, Prec, type SelectionRange } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { compositionSelection } from './editorSelection';
import { livePreviewReadonly, livePreviewState } from './renderState';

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
