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
  ...Object.fromEntries(autoBracketPairs.map(pair => [pair[0], [pair[0], pair[1]] as const])),
  '=': ['==', '=='],
  '$': ['$', '$'],
};

function canWrapSelection(state: EditorState, from: number, to: number): boolean {
  const model = state.field(syntaxModel, false);
  if (!model) return true;
  if (!model.nodes.some(node => (node.name === 'FencedCode' || node.name === 'CodeBlock') &&
    from >= node.from && to <= node.to)) return true;
  return mathRegions(model).some(region => region.kind === 'code' && from >= region.bodyFrom && to <= region.bodyTo);
}

const selectionWrapExtension = EditorView.inputHandler.of((view, from, to, text) => {
  const pair = text.length === 1 && selectionWrapPairs[text];
  if (!pair || from === to || view.composing || view.state.readOnly || !vimAllowsInsert(view)) return false;
  const ranges = view.state.selection.ranges;
  if (ranges.every(range => range.empty)) return false;
  const [open, close] = pair;
  view.dispatch(view.state.changeByRange(range => !range.empty && canWrapSelection(view.state, range.from, range.to)
    ? {
        changes: [{ from: range.from, insert: open }, { from: range.to, insert: close }],
        range: EditorSelection.range(range.anchor + open.length, range.head + open.length),
      }
    : {
        changes: { from: range.from, to: range.to, insert: text },
        range: EditorSelection.cursor(range.from + text.length),
      }), { userEvent: 'input.type' });
  return true;
});

export const autoBracketExtensions = [
  selectionWrapExtension,
  closeBrackets(),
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
