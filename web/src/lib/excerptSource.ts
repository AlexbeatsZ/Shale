import { EditorView } from '@codemirror/view';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { syntaxModel } from './syntaxModel';
import { livePreviewState } from './renderState';

// A replacement (a link label, equation, table, etc.) has a single position
// inside CodeMirror. Its parent's two DOM boundaries delimit the actual source.
function position(view: EditorView, node: Node, offset: number, end: boolean) {
  let widget: Element | undefined;
  for (let el = node instanceof Element ? node : node.parentElement; el && el !== view.contentDOM; el = el.parentElement)
    if (el.getAttribute('contenteditable') === 'false') widget = el;
  if (!widget?.parentNode) return view.posAtDOM(node, offset);
  const index = Array.prototype.indexOf.call(widget.parentNode.childNodes, widget);
  return view.posAtDOM(widget.parentNode, index + Number(end));
}

/** Include concealed delimiters only when the visible content is covered.
 * Resolve against the message-local tree, never search the file by label. */
export function renderedSource(state: EditorState, from: number, to: number) {
  if (to <= from) return '';
  const model = state.field(syntaxModel, false), doc = state.doc;
  if (!model || !state.field(livePreviewState, false)) return state.sliceDoc(from, to);
  const edges: (SyntaxNode | null)[] = [model.tree.resolveInner(from, 1), model.tree.resolveInner(to, -1)];
  for (let node of edges) {
    for (; node; node = node.parent) {
      if (node.name === 'FencedCode') {
        const close = node.lastChild, first = doc.lineAt(node.from), last = doc.lineAt(node.to);
        if (close?.name === 'CodeMark' && close.from > first.to && from <= first.to + 1 && to >= last.from - 1) {
          from = Math.min(from, first.from);
          to = Math.max(to, node.to);
        }
      } else if (['StrongEmphasis', 'Emphasis', 'Strikethrough', 'InlineCode'].includes(node.name)) {
        if (node.firstChild && node.lastChild && from <= node.firstChild.to && to >= node.lastChild.from) {
          from = Math.min(from, node.from);
          to = Math.max(to, node.to);
        }
      }
    }
  }
  const first = doc.lineAt(from), last = doc.lineAt(to);
  // Highlight is a Shale inline decoration outside the Markdown grammar.
  for (const line of first.number === last.number ? [first] : [first, last]) {
    for (const match of line.text.matchAll(/==(?![\s=])(.+?)==/g)) {
      const start = line.from + match.index, end = start + match[0].length;
      if (from <= start + 2 && to >= end - 2 && !model.literal.some(r => r.from <= start && start < r.to)) {
        from = Math.min(from, start);
        to = Math.max(to, end);
      }
    }
  }
  // Heading, quote, callout and list markers live before the first glyph.
  const prefix = doc.sliceString(first.from, from);
  if (to >= first.to && /^(?: {0,3}>[ \t]?)*(?:[ \t]*(?:#{1,7}|[-*+]|\d+[.)]|\[![^\]]+\][-+]?)[ \t]+(?:\[[ xX]\][ \t]+)?)?$/.test(prefix)
      && !model.literal.some(r => r.from <= first.from && first.from < r.to)) from = first.from;
  return state.sliceDoc(from, to);
}

export function readingExcerpt(view: EditorView, selection: Selection) {
  const range = selection.getRangeAt(0);
  const { startContainer: start, endContainer: end } = range;
  let views = [view];
  if (!view.contentDOM.contains(start) || !view.contentDOM.contains(end)) {
    // A transcript has an independent editor per message. Skip role labels,
    // activity rows, action buttons and the composer between selected bodies.
    const page = view.dom.closest('.agent-page');
    if (!page || !page.contains(start) || !page.contains(end)) return '';
    const bodies = Array.from(page.querySelectorAll('.agent-md')).flatMap(body => {
      const el = body.querySelector<HTMLElement>('.cm-editor');
      const current = el && EditorView.findFromDOM(el);
      return current?.state.readOnly ? [current] : [];
    });
    const a = bodies.findIndex(v => v.contentDOM.contains(start)), b = bodies.findIndex(v => v.contentDOM.contains(end));
    if (a < 0 || b < a || !bodies.slice(a, b + 1).includes(view)) return '';
    views = bodies.slice(a, b + 1);
  }
  return views.map((v, i) => renderedSource(v.state,
    i === 0 ? position(v, start, range.startOffset, false) : 0,
    i === views.length - 1 ? position(v, end, range.endOffset, true) : v.state.doc.length
  )).join('\n\n');
}
