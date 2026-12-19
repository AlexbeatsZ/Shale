import { EditorView, Decoration } from '@codemirror/view';
import { agentPage, contentTargets } from '@shale/markdown-core';
import { syntaxModel } from './syntaxModel';
import { livePreviewState } from './livePreview';

/** Source only. Use the same top-level anchors as the transcript and formatter,
 * so examples in a quote or code block remain ordinary Markdown. */
export const agentHeaderDecorations = EditorView.decorations.compute([syntaxModel, livePreviewState], state => {
  const model = state.field(syntaxModel);
  if (state.field(livePreviewState) || !model.frontmatter || !agentPage(model)) return Decoration.none;
  const marks = [];
  for (const target of contentTargets(model).targets) {
    if (target.kind !== 'message' || !target.anchor) continue;
    const line = state.doc.lineAt(target.anchor.from);
    const brace = line.text.indexOf('{');
    const role = target.id.startsWith('msg-u-') ? 'user' : 'assistant';
    marks.push(Decoration.line({ class: 'cm-agent-header', attributes: {
      'data-agent-role': role, 'data-shale-no-format': 'true',
    }}).range(line.from));
    marks.push(Decoration.mark({ class: 'cm-agent-author' }).range(line.from, line.from + brace));
    marks.push(Decoration.mark({ class: 'cm-agent-id' }).range(target.anchor.from, target.anchor.to));
    for (const pair of line.text.matchAll(/(\w+)=([^;}]*)(?=[;}])/g)) {
      const from = line.from + pair.index;
      marks.push(Decoration.mark({ class: 'cm-agent-key' }).range(from, from + pair[1].length));
      if (pair[2]) marks.push(Decoration.mark({ class: 'cm-agent-value' }).range(from + pair[1].length + 1, from + pair[0].length));
    }
  }
  return Decoration.set(marks, true);
});
