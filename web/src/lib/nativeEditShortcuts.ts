import { nativeEditShortcut } from '../../../desktop/src/editShortcuts';
import { isMacOS } from './platform';
import { EditorView } from '@codemirror/view';
import { selectDocumentBody } from './editorSelection';

/** Run only after the user's command bindings had the first opportunity. */
export function dispatchNativeEdit(event: KeyboardEvent): boolean {
  const bridge = window.shaleDesktop;
  if (!bridge?.runEditAction || event.defaultPrevented || event.isComposing || event.getModifierState('AltGraph')) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('[data-hotkey-recorder]')) return false;
  const action = nativeEditShortcut(event, isMacOS());
  if (!action) return false;
  if (target?.closest('[data-vim-reader]') && (action === 'cut' || (event.ctrlKey && action === 'paste'))) return false;
  const editor = target?.closest<HTMLElement>('.cm-editor');
  if (action === 'selectAll' && editor && target?.closest('.cm-content') && !target.closest('input, textarea, select')) {
    const view = EditorView.findFromDOM(editor);
    if (view) return selectDocumentBody(view);
  }
  // Shared history and Vim's Normal/Visual Control chords belong to CodeMirror.
  if (editor) {
    if (action === 'undo' || action === 'redo') return false;
    const mode = editor.dataset.vimMode;
    if (mode && mode !== 'insert' && mode !== 'replace' && event.ctrlKey && !event.metaKey) return false;
  }
  // Chromium keeps the previous contenteditable's native history even after
  // focus moves to a button. Never replay it over CodeMirror's current DOM.
  if (action === 'undo' || action === 'redo') {
    const input = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (input ? target.readOnly || target.disabled || !['text', 'search', 'tel', 'url', 'email', 'password', 'number', 'textarea'].includes(target.type)
      : !(target instanceof HTMLElement && target.isContentEditable)) return true;
  }
  void bridge.runEditAction(action).catch(error => console.error('Native edit failed', error));
  return true;
}
