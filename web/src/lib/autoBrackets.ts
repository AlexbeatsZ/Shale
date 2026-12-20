import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { closeBrackets } from '@codemirror/autocomplete';
import { mathRegions } from '@shale/markdown-core';
import { syntaxModel } from './syntaxModel';
import { vimAllowsInsert } from './vimState';

/** Share CodeMirror's pairing/selection/history behavior across prose and TeX. */
export const autoBracketPairs = ['()', '[]', '{}', '（）', '【】', '「」', '『』', '《》', '〈〉', '〔〕', '［］', '｛｝'];
export const autoBracketOpeners = autoBracketPairs.map(pair => pair[0]);
const selectionWrapPairs: Readonly<Record<string, readonly [string, string]>> = {
  '=': ['==', '=='],
  '$': ['$', '$'],
};

function canWrapSelection(state: EditorState, from: number, to: number, mark: string): boolean {
  const model = state.field(syntaxModel, false);
  if (!model) return true;
  if (model.nodes.some(node => (node.name === 'FencedCode' || node.name === 'CodeBlock') && from >= node.from && to <= node.to))
    return false;
  // Dollar wrapping is intentionally available inside every closed formula
  // family. The selection remains active after the first `$`, so a second
  // `$` naturally produces `$$…$$` without a separate mode or command.
  if (mark !== '$' && mathRegions(model).some(region => region.closed && from >= region.bodyFrom && to <= region.bodyTo))
    return false;
  return true;
}

const selectionWrapExtension = EditorView.inputHandler.of((view, from, to, text) => {
  const pair = selectionWrapPairs[text];
  if (!pair || from === to || view.composing || view.state.readOnly || !vimAllowsInsert(view)) return false;
  const ranges = view.state.selection.ranges;
  if (ranges.every(range => range.empty)) return false;
  if (!ranges.some(range => !range.empty && canWrapSelection(view.state, range.from, range.to, text))) return false;
  const [open, close] = pair;
  view.dispatch(view.state.changeByRange(range => !range.empty && canWrapSelection(view.state, range.from, range.to, text)
    ? {
        changes: [{ from: range.from, insert: open }, { from: range.to, insert: close }],
        range: EditorSelection.range(range.from + open.length, range.to + open.length),
      }
    : {
        changes: { from: range.from, to: range.to, insert: text },
        range: EditorSelection.cursor(range.from + text.length),
      }), { userEvent: 'input.type' });
  return true;
});

export const autoBracketExtensions = [
  closeBrackets(),
  selectionWrapExtension,
  EditorState.languageData.of((state, pos) => {
    // An escaped Markdown bracket (including a TeX math delimiter) remains
    // literal input. TeX snippets still get the first opportunity to handle it.
    const before = state.sliceDoc(state.doc.lineAt(pos).from, pos);
    const escaped = (before.match(/\\+$/)?.[0].length ?? 0) % 2 === 1;
    return [{ closeBrackets: {
      brackets: escaped ? [] : autoBracketOpeners,
      // Formula delimiters and Chinese punctuation can follow a new pair.
      before: ')]}）】」』》〉〕］｝:;>=$\\，。；：！？、',
    } }];
  }),
];
