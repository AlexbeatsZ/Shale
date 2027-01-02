import { Compartment, RangeSet, type Extension } from '@codemirror/state';
import { EditorView, GutterMarker, ViewPlugin, gutter, gutterLineClass, highlightActiveLineGutter, lineNumbers } from '@codemirror/view';
import { ensureDocumentViewSettings, lineNumberStyle, subscribeDocumentViewSettings } from './documentViewSettings';
import { documentMetadata } from './syntaxModel';
import { lineGaps, navigationLine } from './sourceNavigation';
import { livePreviewState } from './renderState';

class HeadingNumber extends GutterMarker {
  constructor(readonly elementClass: string) { super(); }
}
const headingMarkers = [1, 2, 3, 4, 5, 6].map(level => new HeadingNumber('cm-heading-number cm-number-h' + level));
const bodyHeadingMarker = new HeadingNumber('cm-body-heading-number');
const headingNumbers = gutterLineClass.compute([documentMetadata, livePreviewState], state =>
  state.field(livePreviewState)
    ? RangeSet.of(state.field(documentMetadata).headings.filter(h => h.level <= 7)
      .map(h => (h.level <= 6 ? headingMarkers[h.level - 1] : bodyHeadingMarker).range(state.doc.lineAt(h.from).from)))
    : RangeSet.empty);

class RelativeNumber extends GutterMarker {
  constructor(readonly number: string) { super(); }
  eq(other: RelativeNumber) { return other.number === this.number; }
  toDOM() { return document.createTextNode(this.number); }
}
const spacer = (view: EditorView) => new RelativeNumber('+' + '9'.repeat(String(view.state.doc.lines).length));
const relativeNumbers = gutter({
  class: 'cm-lineNumbers cm-relativeLineNumbers',
  lineMarker: ({ state }, line) => {
    const number = state.doc.lineAt(line.from).number;
    const current = state.doc.lineAt(state.selection.main.head).number;
    if (number === current) return new RelativeNumber(String(number));
    const offset = navigationLine(state, number) - navigationLine(state, current);
    const sign = offset < 0 ? '−' : offset > 0 ? '+' : '';
    return new RelativeNumber(sign + Math.abs(offset));
  },
  lineMarkerChange: update => update.startState.facet(lineGaps) !== update.state.facet(lineGaps) ||
    update.startState.doc.lineAt(update.startState.selection.main.head).number !==
    update.state.doc.lineAt(update.state.selection.main.head).number,
  initialSpacer: spacer,
  updateSpacer: (previous, update) => update.docChanged ? spacer(update.view) : previous,
});

/** Reconfigure only the gutter, retaining document, Vim mode, selection and history. */
export function editorLineNumbers(markdown = false): Extension {
  const numbers = new Compartment();
  return [numbers.of([]), EditorView.baseTheme({
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 6px 0 4px', minWidth: '2ch', fontVariantNumeric: 'tabular-nums' },
    ...Object.fromEntries(headingMarkers.map((_, i) => [
      '.cm-lineNumbers .cm-number-h' + (i + 1), { '--heading-size': 'var(--h' + (i + 1) + '-size)' },
    ])),
    '.cm-lineNumbers .cm-activeLineGutter': { color: 'var(--text-normal)', fontWeight: '600' },
  }), ViewPlugin.fromClass(class {
    private alive = true;
    private key = '';
    private stop: () => void;
    private gutterSize = new ResizeObserver(([entry]) => {
      // Keep the text centered as the width of the number column changes.
      this.view.scrollDOM.style.setProperty('--number-width', entry.borderBoxSize[0].inlineSize + 'px');
    });
    constructor(readonly view: EditorView) {
      this.stop = subscribeDocumentViewSettings(() => this.configure());
      this.configure();
      void ensureDocumentViewSettings();
    }
    update() { this.configure(); }
    private configure() {
      const style = this.view.state.readOnly ? 'off' : lineNumberStyle();
      if (this.key === style) return;
      this.key = style;
      queueMicrotask(() => {
        if (!this.alive || this.key !== style) return;
        this.gutterSize.disconnect();
        this.view.dispatch({ effects: numbers.reconfigure(
          style === 'off' ? [] : [style === 'absolute' ? lineNumbers() : relativeNumbers, markdown ? headingNumbers : [], highlightActiveLineGutter()],
        ) });
        const gutter = this.view.scrollDOM.querySelector(':scope > .cm-gutters-before');
        if (gutter) this.gutterSize.observe(gutter);
        else this.view.scrollDOM.style.removeProperty('--number-width');
      });
    }
    destroy() { this.alive = false; this.stop(); this.gutterSize.disconnect(); }
  })];
}
