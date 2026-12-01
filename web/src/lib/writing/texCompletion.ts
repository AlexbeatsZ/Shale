import { autocompletion, acceptCompletion, completionKeymap, pickedCompletion, type CompletionContext, type Completion } from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import { EditorView, keymap, runScopeHandlers } from '@codemirror/view';
import { mathCommandNames } from '../mathjax';
import { vimAllowsInsert } from '../vimState';
import { getLatexSuiteConfig } from './latex/snippets/codemirror/config';
import { getContextPlugin } from './latex/editor_context/context';
import { snippetStateField } from './latex/latex_suite';
import { runSnippets, snippetIsAvailable } from './latex/features/run_snippets';
import { snippetGroup, snippetOperation, withSnippetOperation } from './latex/snippets/codemirror/history';

function canComplete(view: EditorView) {
  const mode = getContextPlugin(view).mode;
  return mode.strictlyInMath() && !mode.snippetlessEnv && getLatexSuiteConfig(view).texCompletionEnabled && !view.state.readOnly && !view.composing &&
    vimAllowsInsert(view) && view.state.selection.ranges.length === 1 && view.state.selection.main.empty;
}

export function texCompletionSource(context: CompletionContext) {
  const view = context.view;
  if (!view || !canComplete(view)) return null;
  const ctx = getContextPlugin(view);
  if (!ctx.mode.strictlyInMath() || ctx.mode.snippetlessEnv) return null;
  const token = context.matchBefore(/\\?[A-Za-z]*$/);
  if (!token || !token.text && !context.explicit) return null;
  // A double backslash is a row separator, never a command prefix.
  if (token.from > 0 && view.state.sliceDoc(token.from - 1, token.from) === '\\') return null;
  const commands = token.text.startsWith('\\');
  const all = context.explicit && !token.text;
  const options: Completion[] = commands || all ? mathCommandNames().map(label => ({ label, type: 'function', detail: 'TeX' })) : [];
  const settings = getLatexSuiteConfig(view);
  if (settings.snippetsEnabled) {
    for (const snippet of view.state.field(snippetStateField).snippets.all) {
      if (snippet.type !== 'string' || typeof snippet.trigger !== 'string' || !snippet.trigger ||
        !/^\\?[A-Za-z]+$/.test(snippet.trigger) || (!all && snippet.trigger.startsWith('\\') !== commands) ||
        !snippetIsAvailable(view, snippet, ctx)) continue;
      if (snippet.options.onWordBoundary) {
        const delimiters = settings.wordDelimiters.replace('\\n', '\n');
        if (!delimiters.includes(view.state.sliceDoc(Math.max(0, token.from - 1), token.from)) ||
          !delimiters.includes(view.state.sliceDoc(context.pos, context.pos + 1))) continue;
      }
      options.push({ label: snippet.trigger, type: 'text', detail: '片段',
        info: snippet.description === 'no description provided' ? undefined : snippet.description,
        boost: Math.max(-99, Math.min(99, snippet.priority)),
        apply(editor, completion, from, to) {
          if (!canComplete(editor) || !snippetIsAvailable(editor, snippet)) return;
          withSnippetOperation(editor, () => {
            editor.dispatch({ changes: { from, to, insert: snippet.trigger as string },
              selection: { anchor: from + (snippet.trigger as string).length }, userEvent: 'input.complete',
              annotations: [pickedCompletion.of(completion), snippetGroup.of(snippetOperation(editor))] });
            runSnippets(editor, { snippets: [snippet] }, { recursive: settings.snippetRecursion, debug: settings.snippetDebug });
          });
        },
      });
    }
  }
  // Re-query on edits so formula context, scopes and settings never go stale.
  return { from: token.from, options: options.map(option => option.apply ? option : ({ ...option,
    apply(editor: EditorView, completion: Completion, from: number, to: number) {
      if (!canComplete(editor) || !getContextPlugin(editor).mode.strictlyInMath()) return;
      editor.dispatch({ changes: { from, to, insert: completion.label }, selection: { anchor: from + completion.label.length },
        userEvent: 'input.complete', annotations: [pickedCompletion.of(completion), snippetGroup.of(snippetOperation(editor))] });
    },
  })) };
}

export const texCompletionExtensions = [
  // Vim handles DOM keys before the ordinary keymap plugin. Give an open picker first refusal.
  Prec.highest(EditorView.domEventHandlers({
    keydown: (event, view) => canComplete(view) && runScopeHandlers(view, event, 'tex-completion'),
  })),
  autocompletion({ override: [texCompletionSource], defaultKeymap: false, activateOnTypingDelay: 80, interactionDelay: 0 }),
  Prec.highest(keymap.of([...completionKeymap, { key: 'Tab', run: acceptCompletion }].map(binding => ({
    ...binding, scope: 'editor tex-completion', run: (view: EditorView) => canComplete(view) && (binding.run?.(view) ?? false),
  })))),
  EditorView.baseTheme({
    '.cm-tooltip-autocomplete': { backgroundColor: 'var(--background-primary)', color: 'var(--text-normal)',
      border: '1px solid var(--background-modifier-border)', borderRadius: '6px', overflow: 'hidden' },
    '.cm-tooltip-autocomplete ul': { maxHeight: '240px', minWidth: '220px' },
    '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'var(--interactive-accent)', color: 'var(--text-on-accent)' },
    '.cm-completionDetail': { opacity: '0.65', marginLeft: '1.2em' },
  }),
];
