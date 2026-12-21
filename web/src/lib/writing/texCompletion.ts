import { autocompletion, acceptCompletion, completionKeymap, pickedCompletion, type CompletionContext, type Completion, type CompletionSource } from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import { EditorView, keymap, runScopeHandlers } from '@codemirror/view';
import { mathCommandNames } from '../mathjax';
import { vimAllowsInsert } from '../vimState';
import { getLatexSuiteConfig } from './latex/snippets/codemirror/config';
import { getContextPlugin } from './latex/editor_context/context';
import { snippetGroup, snippetOperation } from './latex/snippets/codemirror/history';

function canComplete(view: EditorView) {
  const mode = getContextPlugin(view).mode;
  return mode.strictlyInMath() && !mode.snippetlessEnv && getLatexSuiteConfig(view).texCompletionEnabled && !view.state.readOnly && !view.composing &&
    vimAllowsInsert(view) && view.state.selection.ranges.length === 1 && view.state.selection.main.empty;
}

export function texCompletionSource(context: CompletionContext) {
  const view = context.view;
  if (!view || !canComplete(view)) return null;
  const token = context.matchBefore(/\\?[A-Za-z]*$/);
  if (!token || (!token.text.startsWith('\\') && !(context.explicit && !token.text))) return null;
  // A double backslash is a row separator, never a command prefix.
  if (token.from > 0 && view.state.sliceDoc(token.from - 1, token.from) === '\\') return null;
  // Re-query on edits so formula context, scopes and settings never go stale.
  return { from: token.from, options: mathCommandNames().map(label => ({ label, type: 'function', detail: 'TeX',
    apply(editor: EditorView, completion: Completion, from: number, to: number) {
      if (!canComplete(editor)) return;
      editor.dispatch({ changes: { from, to, insert: completion.label }, selection: { anchor: from + completion.label.length },
        userEvent: 'input.complete', annotations: [pickedCompletion.of(completion), snippetGroup.of(snippetOperation(editor))] });
    },
  })) };
}

export function texCompletionExtensions(extraSources: CompletionSource[] = []) {
  // Vim handles DOM keys before the ordinary keymap plugin. Give an open picker first refusal.
  return [Prec.highest(EditorView.domEventHandlers({
    keydown: (event, view) => canComplete(view) && runScopeHandlers(view, event, 'tex-completion'),
  })),
  autocompletion({ override: [...extraSources, texCompletionSource], defaultKeymap: false, activateOnTypingDelay: 80, interactionDelay: 0 }),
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
}

export const defaultTexCompletionExtensions = texCompletionExtensions();
