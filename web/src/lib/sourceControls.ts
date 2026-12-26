import { Prec, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { SourceSpan } from '@shale/markdown-core';
import { compositionSelection } from './editorSelection';
import { recordDebug } from './debug';
import { blockModel } from './syntaxModel';
import { livePreviewState, livePreviewReadonly } from './renderState';

/** Every source entry is temporary; only source coordinates belong in this state. */
export const toggleSourceRegion = StateEffect.define<SourceSpan | null>();
/** Navigation retains the existing rendered representation without opening source. */
export const renderSourceRegion = StateEffect.define<SourceSpan>();
export const sourceRegion = StateField.define<SourceSpan | null>({
  create: () => null,
  update(value, transaction) {
    if (transaction.state.readOnly) return null;
    if (transaction.effects.some(effect => effect.is(renderSourceRegion))) return null;
    for (const effect of transaction.effects) if (effect.is(toggleSourceRegion))
      return effect.value ? { from: effect.value.from, to: effect.value.to } : null;
    if (!value) return null;
    const { selection, active } = transaction.state.field(compositionSelection);
    const doc = transaction.newDoc;
    const mapped = transaction.docChanged ? {
      from: transaction.changes.mapPos(value.from, -1), to: transaction.changes.mapPos(value.to, 1) } : value;
    let end = mapped.to;
    if (transaction.docChanged && !active) {
      // Space typed on the closing line stays in source; a new line begun
      // after the closing boundary belongs to the surrounding Markdown.
      const closingLine = doc.lineAt(transaction.changes.mapPos(value.to, -1));
      end = Math.min(end, closingLine.to);
    }
    const moved = !active && !transaction.docChanged && !selection.eq(transaction.startState.selection);
    if (!selection.ranges.some(range => {
      if (!range.empty) return range.from < end && range.to > mapped.from;
      const caret = range.head;
      if (caret < mapped.from || caret > end) return false;
      // An inline boundary has neighbouring text on the same line. A whole
      // source line still needs an editable first and last caret position.
      return !moved || !(caret === mapped.from && caret > doc.lineAt(caret).from ||
        caret === end && caret < doc.lineAt(caret).to);
    })) return null;
    return end === mapped.to ? mapped : { from: mapped.from, to: end };
  },
});

/** Escape/blur restore rendering even when the caret has no outside position. */
export const forcedRenderedRegion = StateField.define<SourceSpan | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) if (effect.is(renderSourceRegion)) return effect.value;
    for (const effect of transaction.effects) if (effect.is(toggleSourceRegion)) {
      return effect.value === null ? transaction.startState.field(sourceRegion) : null;
    }
    const previous = transaction.startState.field(sourceRegion, false);
    if (previous && transaction.selection && !transaction.docChanged && !transaction.state.field(sourceRegion, false) &&
        transaction.newSelection.ranges.some(range => range.empty && (range.head === previous.from || range.head === previous.to))) {
      // Inline math and other tokens can otherwise immediately reveal the
      // syntax again via their ordinary inclusive caret rule.
      return previous;
    }
    return transaction.docChanged || transaction.selection || transaction.state.readOnly ? null : value;
  },
});
export function forceRendered(state: EditorState, range: SourceSpan): boolean {
  const forced = state.field(forcedRenderedRegion, false);
  return Boolean(forced && range.from >= forced.from && range.to <= forced.to);
}

export function sourceIsOpen(state: EditorState, range: SourceSpan): boolean {
  const source = state.field(sourceRegion, false);
  return Boolean(source && range.from < source.to && range.to > source.from);
}

export function sourceOwns(state: EditorState, range: SourceSpan): boolean {
  const source = state.field(sourceRegion, false);
  return Boolean(source && range.from >= source.from && range.to <= source.to);
}

/** Shared source action, including the Callout formula picker. */
export function sourceActionButton(title: string, action: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cm-source-toggle';
  button.textContent = '</>';
  button.title = title;
  button.setAttribute('aria-label', button.title);
  button.addEventListener('mousedown', (event) => {
    event.preventDefault(); event.stopPropagation();
  });
  button.addEventListener('click', (event) => {
    event.preventDefault(); event.stopPropagation();
    action(button);
  });
  return button;
}

export function openSourceRegion(view: EditorView, range: SourceSpan, label: string, selection?: SourceSpan): void {
  if (view.state.readOnly) return;
  recordDebug('source.open', { label, range, selection });
  view.dispatch({ effects: toggleSourceRegion.of({ from: range.from, to: range.to }),
    selection: { anchor: selection?.from ?? range.from, head: selection?.to ?? range.from }, scrollIntoView: true });
  view.focus();
}

export function sourceButton(view: EditorView, range: SourceSpan | (() => SourceSpan), label: string,
  options: { selection?: SourceSpan } = {}): HTMLButtonElement {
  return sourceActionButton(`编辑${label}源码`, () => {
    if (view.state.readOnly) return;
    openSourceRegion(view, typeof range === 'function' ? range() : range, label, options.selection);
  });
}

/** The last empty Callout title has no outside caret position to restore its label. */
function restoreSource(view: EditorView): boolean {
  if (view.state.field(sourceRegion)) {
    view.dispatch({ effects: toggleSourceRegion.of(null) });
    return true;
  }
  const state = view.state, selection = state.field(compositionSelection);
  if (!state.field(livePreviewState, false) || state.field(livePreviewReadonly, false) ||
      state.readOnly || view.composing || selection.active || selection.selection.ranges.length !== 1 ||
      !selection.selection.main.empty) return false;
  const caret = selection.selection.main.head;
  const block = state.field(blockModel, false)?.containers.find(block => block.kind === 'callout' &&
    caret >= block.markerFrom && caret <= block.titleFrom);
  if (!block) return false;
  const marker = { from: block.markerFrom, to: block.titleFrom };
  if (forceRendered(state, marker)) return false;
  view.dispatch({ effects: renderSourceRegion.of(marker) });
  return true;
}

export const sourceControls = [compositionSelection, sourceRegion, forcedRenderedRegion,
  EditorView.domEventHandlers({ blur(event, view) {
    if (event.relatedTarget instanceof Node && view.dom.contains(event.relatedTarget)) return false;
    queueMicrotask(() => {
      if (view.dom.isConnected && !view.hasFocus) restoreSource(view);
    });
    return false;
  } }), Prec.highest(keymap.of([{ key: 'Escape', run: restoreSource }]))];
