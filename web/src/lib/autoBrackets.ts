import { EditorState } from '@codemirror/state';
import { closeBrackets } from '@codemirror/autocomplete';

/** Share CodeMirror's pairing/selection/history behavior across prose and TeX. */
export const autoBracketPairs = ['()', '[]', '{}', '（）', '【】', '「」', '『』', '《》', '〈〉', '〔〕', '［］', '｛｝'];
export const autoBracketOpeners = autoBracketPairs.map(pair => pair[0]);

export const autoBracketExtensions = [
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
