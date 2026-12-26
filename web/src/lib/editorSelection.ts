import { EditorSelection, StateEffect, StateField, type EditorState } from '@codemirror/state';
import { Decoration, EditorView, RectangleMarker, ViewPlugin, layer, type DecorationSet } from '@codemirror/view';
import { syntaxModel } from './syntaxModel';

/** Source selection, independent of viewport, rendered widgets and native DOM ranges. */
export function selectDocumentBody(view: EditorView): boolean {
  const from = view.state.field(syntaxModel, false)?.frontmatter?.to ?? 0;
  view.dispatch({ selection: { anchor: from, head: view.state.doc.length }, userEvent: 'select' });
  return true;
}

const composition = StateEffect.define<boolean>();
const pointerFreeze = StateEffect.define<boolean>();

/** All source reveal decisions use the same selection while IME owns the text. */
export const compositionSelection = StateField.define<{ active: boolean; selection: EditorSelection; left: EditorSelection }>({
  create: (state) => ({ active: false, selection: state.selection, left: state.selection }),
  update(value, transaction) {
    const change = transaction.effects.find((effect) => effect.is(composition));
    const active = change ? change.value : value.active;
    // Keep a frozen caret attached to the source on its right. Otherwise
    // preedit text before a formula shifts its delimiter past the caret and
    // replaces the composing text node with a widget during the same update.
    // Chromium may append preedit to a closing delimiter on the left.
    // Keep that original boundary too, even as the candidate grows/shrinks.
    return {
      active,
      selection: active ? value.selection.map(transaction.changes, 1) : transaction.newSelection,
      left: active ? value.left.map(transaction.changes, -1) : transaction.newSelection,
    };
  },
});

/**
 * Freezes selection-driven source reveal during a primary-button pointer gesture
 * (`mousedown` → `mouseup`), while letting CodeMirror update the true logical
 * selection freely. Prevents mid-gesture layout shifts from corrupting `posAtCoords`.
 */
export const pointerRevealSelection = StateField.define<EditorSelection | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(pointerFreeze)) return effect.value ? transaction.startState.selection : null;
    }
    if (!value) return null;
    return transaction.docChanged ? value.map(transaction.changes, 1) : value;
  },
});

/** Unified selection used by all automatic source-reveal decisions (IME > pointer gesture > live). */
export function selectionForReveal(state: EditorState): EditorSelection {
  const ime = state.field(compositionSelection, false);
  if (ime?.active) return ime.selection;
  return state.field(pointerRevealSelection, false) ?? state.selection;
}

const POINTER_FREEZE_SKIP = '.cm-source-toggle, .cm-block-controls, .cm-table-wrap, .cm-properties, .cm-callout-fold, .cm-image-resize-handle, .cm-html-render-btn, .markdown-embed-link, a, button, input, textarea, select, [contenteditable="true"]';

export const pointerRevealEvents = ViewPlugin.define(view => {
  const doc = view.dom.ownerDocument;
  const win = doc.defaultView ?? window;
  const controller = new AbortController();
  let active = false;
  let releaseScheduled = false;

  const releaseNow = () => {
    active = false;
    releaseScheduled = false;
    if (view.dom.isConnected && view.state.field(pointerRevealSelection, false)) {
      view.dispatch({ effects: pointerFreeze.of(false) });
    }
  };
  const scheduleRelease = () => {
    if (!active || releaseScheduled) return;
    releaseScheduled = true;
    // Unfreeze after CodeMirror finishes its own mouseup selection handler.
    queueMicrotask(releaseNow);
  };
  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || event.defaultPrevented || view.state.readOnly) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(POINTER_FREEZE_SKIP)) return;
    // Ignore nested embedded editors inside note embeds so only the owning editor freezes.
    if (target.closest('.cm-content') !== view.contentDOM) return;
    active = true;
    releaseScheduled = false;
    if (!view.state.field(pointerRevealSelection, false)) {
      view.dispatch({ effects: pointerFreeze.of(true) });
    }
  };
  const signal = controller.signal;
  view.contentDOM.addEventListener('mousedown', onMouseDown, { capture: true, signal });
  doc.addEventListener('mouseup', scheduleRelease, { capture: true, signal });
  doc.addEventListener('pointercancel', releaseNow, { capture: true, signal });
  doc.addEventListener('dragstart', releaseNow, { capture: true, signal });
  win.addEventListener('blur', releaseNow, { signal });
  return {
    destroy() {
      active = false;
      controller.abort();
    },
  };
});
// A missing compositionend leaves CodeMirror ignoring every subsequent
// keydown. Finish through its event handlers so both state machines agree.
// Never use a timeout to end a candidate or synthesize committed text.
const interrupted = new WeakSet<Event>();
export const interruptedComposition = (event: Event) => interrupted.has(event);
const recoverComposition = ViewPlugin.define(view => {
  const end = () => {
    if (!view.compositionStarted || !view.dom.isConnected) return;
    const event = new CompositionEvent('compositionend', { bubbles: true });
    interrupted.add(event);
    view.contentDOM.dispatchEvent(event);
  };
  const key = (event: KeyboardEvent) => {
    if (event.target === view.contentDOM && !event.isComposing && event.keyCode !== 229 && event.key.length === 1) end();
  };
  const input = (event: InputEvent) => {
    if (event.target === view.contentDOM && !event.isComposing && event.inputType === 'insertText') end();
  };
  const blur = () => queueMicrotask(() => { if (!view.hasFocus) end(); });
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  view.contentDOM.addEventListener('keydown', key, options);
  view.contentDOM.addEventListener('beforeinput', input, options);
  view.contentDOM.addEventListener('blur', blur, options);
  return { destroy: () => controller.abort() };
});
// Chromium can park the first preedit caret on a widget buffer. Repair
// only a collapsed element boundary at the very same document position.
const anchorTitle = EditorView.updateListener.of(({ view, docChanged, selectionSet, focusChanged }) => {
  if (!(docChanged || selectionSet || focusChanged) || !view.hasFocus) return;
  const selection = view.dom.ownerDocument.getSelection(), range = view.state.selection.main;
  if (!range.empty || !selection?.isCollapsed || !(selection.anchorNode instanceof Element)) return;
  const container = selection.anchorNode.closest('.md-callout-title');
  if (!container || !view.contentDOM.contains(container) || range.head !== view.state.doc.lineAt(range.head).to) return;
  const text = container.querySelector('.cm-callout-heading > .cm-callout-title')?.lastChild;
  if (text instanceof Text && view.posAtDOM(selection.anchorNode, selection.anchorOffset) === range.head &&
      view.posAtDOM(text, text.length) === range.head) selection.collapse(text, text.length);
});
export const compositionEvents = [recoverComposition, anchorTitle, EditorView.domEventHandlers({
  compositionstart(_event, view) {
    view.dispatch({ effects: composition.of(true) });
    return false;
  },
  compositionend(_event, view) {
    queueMicrotask(() => { if (view.dom.isConnected && !view.compositionStarted) view.dispatch({ effects: composition.of(false) }); });
    return false;
  },
})];

// The main selection belongs to the actual text DOM, including wrapped callout
// lines. A rectangular background layer would sit behind opaque block frames
// and paint the full editor width instead of the selected text.
function secondarySelections(state: EditorState): DecorationSet {
  return Decoration.set(state.selection.ranges.flatMap((range, index) =>
    index === state.selection.mainIndex || range.empty ? [] : [
      Decoration.mark({ class: 'cm-secondary-selection' }).range(range.from, range.to),
    ]));
}

const secondaryRanges = StateField.define<DecorationSet>({
  create: secondarySelections,
  update: (value, tr) => tr.selection || tr.docChanged ? secondarySelections(tr.state) : value,
  provide: field => EditorView.decorations.from(field),
});

/** Native primary caret/selection, plus independent cursors for multicursor edits. */
export const editorSelection = [secondaryRanges, layer({
  above: true,
  class: 'cm-secondary-cursors',
  update: update => update.selectionSet || update.docChanged || update.geometryChanged || update.focusChanged,
  markers(view) {
    if (!view.hasFocus || !view.state.facet(EditorView.editable)) return [];
    return view.state.selection.ranges.flatMap((range, index) => index === view.state.selection.mainIndex ? [] :
      RectangleMarker.forRange(view, 'cm-cursor cm-cursor-secondary',
        EditorSelection.cursor(range.head, range.assoc, range.bidiLevel ?? undefined)));
  },
})];
