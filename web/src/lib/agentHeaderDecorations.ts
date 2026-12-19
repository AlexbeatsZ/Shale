import { Prec, StateField, type EditorState } from '@codemirror/state';
import { EditorView, Decoration, WidgetType, BlockWrapper } from '@codemirror/view';
import { agentPage, contentTargets, readAgentMessageOptions, type ContentTarget } from '@shale/markdown-core';
import { syntaxModel } from './syntaxModel';
import { livePreviewState, livePreviewReadonly } from './renderState';

const capitalized = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

export function messageHeading(document: Document, target: ContentTarget) {
  const heading = document.createElement('div');
  heading.className = 'cm-message-heading';
  const text = document.createElement('span');
  heading.append(text);
  const question = target.id.startsWith('msg-u-');
  heading.dataset.role = question ? 'question' : 'answer';
  text.textContent = (question ? 'Question ' : 'Answer ') + target.messageNumber;
  if (!question) {
    const { effort, verbosity } = readAgentMessageOptions(target.messageOptions);
    const name = target.messageAuthor;
    if (name && name !== '助手') {
      const split = name.indexOf('/') + 1;
      const model = document.createElement('strong');
      model.textContent = name.slice(split);
      text.append(' ' + name.slice(0, split), model);
    }
    if (effort) text.append(' ' + capitalized(effort));
    if (verbosity) text.append(' (' + capitalized(verbosity) + ')');
  }
  return heading;
}

class MessageHeading extends WidgetType {
  constructor(readonly target: ContentTarget) { super(); }
  eq(other: MessageHeading) {
    const a = this.target, b = other.target;
    return a.id === b.id && a.messageNumber === b.messageNumber &&
      a.messageAuthor === b.messageAuthor && a.messageOptions === b.messageOptions;
  }
  toDOM(view: EditorView) { return messageHeading(view.dom.ownerDocument, this.target); }
}

// Only wrap the original file in reading mode. Keep the body in the existing
// editor so selection, formulas, nested blocks and source positions stay intact.
function readingLayout(state: EditorState) {
  const model = state.field(syntaxModel);
  const headers = [], frames = [];
  if (state.field(livePreviewState) && state.field(livePreviewReadonly) && model.frontmatter && agentPage(model)?.messages.length) {
    for (const target of contentTargets(model).targets) {
      if (target.kind !== 'message' || !target.anchor) continue;
      const from = state.doc.lineAt(target.anchor.from).from;
      frames.push(BlockWrapper.create({ tagName: 'div',
        attributes: { class: 'cm-message-frame', 'data-message-id': target.id } }).range(from, target.to));
      headers.push(Decoration.replace({ block: true, widget: new MessageHeading(target) }).range(from, target.from - 1));
    }
  }
  return { headers: Decoration.set(headers, true), frames: BlockWrapper.set(frames, true) };
}

const readingMessages = StateField.define<ReturnType<typeof readingLayout>>({
  create: readingLayout,
  update: (layout, { startState, state }) =>
    startState.field(syntaxModel) !== state.field(syntaxModel) ||
    startState.field(livePreviewState) !== state.field(livePreviewState) ||
    startState.field(livePreviewReadonly) !== state.field(livePreviewReadonly) ? readingLayout(state) : layout,
  provide: field => [
    EditorView.decorations.from(field, layout => layout.headers),
    // CodeMirror nests earlier wrapper providers inside later providers.
    Prec.lowest(EditorView.blockWrappers.from(field, layout => layout.frames)),
  ],
});

export const agentHeaderDecorations = [readingMessages];
