import { Compartment, EditorSelection, Facet, Prec, type Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { CodeMirror, Vim, getCM, vim } from '@replit/codemirror-vim';
import { contextOf } from './renderContext';
import { ensureVimSettings, subscribeVimFiles, subscribeVimSettings, vimFiles, vimSettings } from './vimSettings';
import { nativeVimStates, vimAllowsInsert } from './vimState';
import { moveNavigationLines, sourceBlockCursor } from './sourceNavigation';
import { deleteLineBreakBeforeCurrentLine } from './editorCommands';

interface Actions { undo(): boolean; redo(): boolean; save(): void }
const actions = new WeakMap<CodeMirror, Actions>();
const originalUndo = CodeMirror.commands.undo, originalRedo = CodeMirror.commands.redo;
CodeMirror.commands.undo = cm => { const action = actions.get(cm); if (action) action.undo(); else originalUndo(cm); };
CodeMirror.commands.redo = cm => { const action = actions.get(cm); if (action) action.redo(); else originalRedo(cm); };
Vim.defineEx('write', 'w', cm => { actions.get(cm as CodeMirror)?.save(); });

Vim.defineAction('shaleJoinPrevious', cm => {
  const view = (cm as CodeMirror).cm6;
  if (view.state.readOnly || view.composing || nativeVimStates.get(view)?.mode !== 'normal') return;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  if (!line.from) return;
  // Map the caret with the change. Keep both indentation and trailing spaces.
  view.dispatch({ changes: { from: line.from - 1, to: line.from }, scrollIntoView: true, userEvent: 'input.join-line' });
});
Vim.mapCommand('K', 'action', 'shaleJoinPrevious', {}, { context: 'normal', isEdit: true });

for (const name of ['obcommand', 'shale']) {
  Vim.defineEx(name, undefined, (cm, params) => {
    const view = (cm as CodeMirror).cm6, id = params.argString?.trim();
    const report = (error: unknown) => contextOf(view).reportError?.(String(error));
    void import('./plugins').then(({ sharedApp }) => {
      if (!actions.has(cm as CodeMirror) || !view.hasFocus || view.state.readOnly) return;
      if (!id || !sharedApp.commands.executeCommandById(id)) report('找不到命令或当前不可用：' + (id || '请填写命令 ID'));
    }).catch(report);
  });
}

// The adapter shares one keymap across editable views. Replace only the
// entries installed by these files, never clear unrelated Vim commands.
let installed: ReturnType<typeof vimFiles>['mappings'] = [];
function applyMappings() {
  for (const { lhs, mode } of installed) Vim.unmap(lhs, mode);
  installed = vimFiles().mappings;
  for (const { lhs, rhs, mode, noremap } of installed) {
    const ex = /^(?::|<cmd>)(.+?)<CR>$/i.exec(rhs);
    if (mode && ex && !ex[1].includes('<CR>')) {
      Vim.mapCommand(lhs, 'keyToEx', '', {}, { context: mode, exArgs: { input: ex[1] } });
    } else if (noremap) Vim.noremap(lhs, rhs, mode);
    else Vim.map(lhs, rhs, mode);
  }
}
subscribeVimFiles(applyMappings);
applyMappings();

/** Embedded source fragments (table cells, footnotes) edit like Insert without a second Vim engine. */
export const nativeVimDisabled = Facet.define<boolean, boolean>({ combine: values => values.some(Boolean) });
const vimAllowed = (view: EditorView) => vimSettings().vimEnabled && !view.state.readOnly && !view.state.facet(nativeVimDisabled);
// Desktop IMEs only engage for editable focus. Normal/Visual keys therefore
// bypass a Chinese IME entirely instead of racing the async English switch.
// Touch keyboards need an editable target, so they keep the old behavior.
const commandFocusBypassesIme = typeof navigator === 'undefined' || !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const commandAttributes = (view: EditorView) => {
  if (!commandFocusBypassesIme || !nativeVimStates.has(view) || vimAllowsInsert(view)) return null;
  return { contenteditable: 'false', tabindex: '-1', 'data-vim-command-focus': 'true' };
};

/** Leaves Insert/Replace in an editor that runs the native Vim engine. */
export function enterVimNormal(view: EditorView): void {
  const cm = getCM(view);
  if (cm && nativeVimStates.has(view) && vimAllowsInsert(view)) Vim.exitInsertMode(cm as never);
}

/** Mode/focus intent goes to the native host; Insert/release never restores an IME. */
export function nativeVimExtensions(commands: Actions): Extension {
  const engine = new Compartment();
  const extension = (view: EditorView) => vimAllowed(view) ? Prec.high(vim({ status: true })) : [];
  return [engine.of([]), EditorView.contentAttributes.of(commandAttributes), ViewPlugin.fromClass(class {
    private alive = true;
    private enabled = false;
    private key = '';
    private cm: CodeMirror | null = null;
    private restoreNavigation?: () => void;
    private stop: () => void;
    private owner = `vim:${crypto.randomUUID()}`;
    private lastError = '';
    private pending = 0;
    private lastEdit = 0;
    constructor(readonly view: EditorView) {
      this.stop = subscribeVimSettings(() => this.configure());
      view.dom.addEventListener('focusin', this.focus);
      view.dom.addEventListener('focusout', this.blur);
      view.contentDOM.addEventListener('keydown', this.keydown, true);
      window.addEventListener('focus', this.focus);
      window.addEventListener('blur', this.blur);
      this.configure(); void ensureVimSettings();
    }
    private configure() {
      queueMicrotask(() => {
        if (!this.alive) return;
        const settings = vimSettings(), enabled = vimAllowed(this.view);
        // Appearance changes must preserve the engine, selection and IME lease.
        for (const [property, color] of [['--vim-cursor-light', settings.vimCursorLight], ['--vim-cursor-dark', settings.vimCursorDark]]) {
          if (enabled && color) this.view.dom.style.setProperty(property, color);
          else this.view.dom.style.removeProperty(property);
        }
        const key = JSON.stringify([enabled, settings.vimInputMethod, settings.vimEnglishSource]);
        if (this.key === key) return;
        this.key = key;
        if (enabled !== this.enabled) {
          this.detach(); this.enabled = enabled;
          this.view.dispatch({ effects: engine.reconfigure(enabled ? extension(this.view) : []) });
          if (enabled) this.attach();
        } else if (enabled) this.sync();
      });
    }
    private attach() {
      const cm = this.cm = getCM(this.view);
      if (!cm) return;
      actions.set(cm, commands);
      const findPosV = cm.findPosV;
      const sourceFindPosV: CodeMirror['findPosV'] = (start, amount, unit, goalColumn) => {
        if (unit !== 'line') return findPosV.call(cm, start, amount, unit, goalColumn);
        if (!amount) return start;
        // codemirror-vim 6.4 passes a multi-line count once for j/k. gj/gk ask for
        // individual screen rows, even when prefixed with a count.
        if (Math.abs(amount) > 1) {
          const line = moveNavigationLines(this.view.state, start.line + 1, amount) - 1;
          return { line, ch: start.ch };
        }
        const startRange = EditorSelection.cursor(cm.indexFromPos(start), 1, undefined, goalColumn);
        const visual = this.view.moveVertically(startRange, amount > 0);
        const range = sourceBlockCursor(this.view, startRange, amount > 0, visual);
        // Only the document edges need the adapter's clipping/hitSide behavior.
        if (range === visual && (range.head === 0 || range.head === this.view.state.doc.length))
          return findPosV.call(cm, start, amount, unit, goalColumn);
        return cm.posFromIndex(range.head);
      };
      cm.findPosV = sourceFindPosV;
      this.restoreNavigation = () => { if (cm.findPosV === sourceFindPosV) cm.findPosV = findPosV; };
      nativeVimStates.set(this.view, { owner: this.owner, mode: 'normal', group: 0 });
      cm.on('vim-mode-change', this.mode);
      cm.on('vim-command-done', this.done);
      this.view.dom.dataset.vimOwner = this.owner;
      this.renderMode('normal'); this.syncEditable(); this.sync();
    }
    private detach() {
      this.restoreNavigation?.(); this.restoreNavigation = undefined;
      if (this.cm) {
        this.cm.off('vim-mode-change', this.mode); this.cm.off('vim-command-done', this.done);
        actions.delete(this.cm); this.cm = null;
      }
      nativeVimStates.delete(this.view);
      delete this.view.dom.dataset.vimOwner;
      if (!this.view.dom.hasAttribute('data-vim-reader')) delete this.view.dom.dataset.vimMode;
      this.syncEditable();
      this.send('release');
    }
    private renderMode(mode: string) { this.view.dom.dataset.vimMode = mode; }
    /** Applied synchronously: the very next physical key must see the new editability. */
    private syncEditable() {
      const command = commandAttributes(this.view), content = this.view.contentDOM;
      const editable = command ? 'false' : String(this.view.state.facet(EditorView.editable));
      // Keep the element focusable at every step, or Chromium drops its focus.
      if (command) { content.setAttribute('tabindex', '-1'); content.dataset.vimCommandFocus = 'true'; }
      if (content.getAttribute('contenteditable') !== editable) content.setAttribute('contenteditable', editable);
      if (!command) { delete content.dataset.vimCommandFocus; if (!this.view.state.readOnly) content.removeAttribute('tabindex'); }
    }
    private mode = (event: { mode: string }) => {
      const state = nativeVimStates.get(this.view);
      if (!state) return;
      const wasInsert = vimAllowsInsert(this.view);
      state.mode = event.mode; this.renderMode(event.mode); this.syncEditable();
      if (wasInsert && !vimAllowsInsert(this.view)) state.group++;
      this.lastEdit = 0;
      this.sync();
    };
    private done = () => {
      const state = nativeVimStates.get(this.view);
      if (state && !vimAllowsInsert(this.view)) state.group++;
    };
    private keydown = (event: KeyboardEvent) => {
      const state = nativeVimStates.get(this.view);
      if (state && state.mode === 'normal' && event.key === 'K' && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey &&
          !event.isComposing && !event.repeat) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (deleteLineBreakBeforeCurrentLine(this.view)) state.group++;
        return;
      }
      if (state && !vimAllowsInsert(this.view) && !event.isComposing && !event.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
        // A Normal command is atomic. Insert retains its starter command and
        // typing until a pause, caret move or focus change starts another group.
        if (!this.cm?.state.vim?.inputState?.keyBuffer?.length) state.group++;
      }
    };
    private ownsFocus() {
      const active = document.activeElement;
      return document.hasFocus() && (this.view.hasFocus ||
        (active instanceof Element && this.view.dom.contains(active) && !!active.closest('.cm-vim-panel')));
    }
    private focus = () => { if (this.alive && this.enabled && this.ownsFocus()) this.sync(); };
    private blur = () => { queueMicrotask(() => {
      if (!this.ownsFocus()) {
        const state = nativeVimStates.get(this.view); if (state) state.group++;
        this.lastEdit = 0; this.send('release');
      }
    }); };
    private sync() {
      if (!this.alive || !this.enabled || !this.ownsFocus()) return;
      const mode = vimSettings().vimInputMethod ? (vimAllowsInsert(this.view) ? 'insert' : 'normal') : 'release';
      this.send(mode);
    }
    private send(mode: 'normal' | 'insert' | 'release') {
      const bridge = window.shaleDesktop?.inputMethod;
      if (!bridge?.supported) return;
      const request = bridge.update({ owner: this.owner, mode, englishSource: vimSettings().vimEnglishSource });
      this.pending++;
      this.view.dom.dataset.vimInputPending = 'true';
      void request.then(() => { this.lastError = ''; }, error => {
        const message = `Vim 输入法：${String(error)}`;
        if (this.alive && message !== this.lastError) contextOf(this.view).reportError?.(message);
        this.lastError = message;
      }).finally(() => { if (--this.pending === 0 && this.alive) delete this.view.dom.dataset.vimInputPending; });
    }
    update(update: ViewUpdate) {
      if (update.startState.readOnly !== update.state.readOnly) this.configure();
      const state = nativeVimStates.get(this.view);
      if (!state || !vimAllowsInsert(this.view)) return;
      if (update.docChanged) {
        const now = Date.now();
        if (this.lastEdit && now - this.lastEdit >= 500) state.group++;
        this.lastEdit = now;
      } else if (update.selectionSet && !update.startState.selection.eq(update.state.selection)) {
        state.group++; this.lastEdit = 0;
      }
    }
    destroy() {
      this.alive = false; this.stop(); this.detach();
      this.view.dom.removeEventListener('focusin', this.focus);
      this.view.dom.removeEventListener('focusout', this.blur);
      this.view.contentDOM.removeEventListener('keydown', this.keydown, true);
      window.removeEventListener('focus', this.focus); window.removeEventListener('blur', this.blur);
    }
  })];
}
