import type { ContextState, ImeEvent } from './imeMonitor';

const frame = () => new Promise<void>(resolve => {
  const timeout = setTimeout(done, 50), animation = requestAnimationFrame(done);
  function done() { clearTimeout(timeout); cancelAnimationFrame(animation); resolve(); }
});

function active() {
  let element = document.activeElement;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
}

function editable(element: Element | null, editor: boolean): element is HTMLElement {
  if (!(element instanceof HTMLElement) || element.inputMode === 'none') return false;
  // The host has controls that commit on blur (properties, cells, dialogs).
  // Only the main CodeMirror document is safe to cycle.
  if (editor && (!element.matches('.cm-content') || element.closest('.cm-content .cm-content'))) return false;
  if (element.isContentEditable) return true;
  return (element instanceof HTMLTextAreaElement ||
    element instanceof HTMLInputElement && ['text', 'search', 'tel', 'url'].includes(element.type))
    && !element.readOnly && !element.disabled;
}

export interface ImeClient {
  inspect(): Promise<ContextState>;
  report(event: ImeEvent): void;
}

// An editable DOM target alone doesn't tell us if AppKit is routing keys to
// the IME. Confirm a missing context twice before disturbing a real selection.
export function installImeRefresh(client: ImeClient, editor: boolean) {
  let generation = 0, running = false, pending = false, pressed = false;
  let composing: Element | null = null, editing: HTMLElement | null = null;
  let attempts = 0, lastActivity = 0, timer: number | undefined, watchdog: number | undefined;
  let restoring: HTMLElement | null = null;
  const report = (event: ImeEvent) => client.report(event);
  const schedule = (delay = 60) => {
    if (timer !== undefined) return;
    timer = window.setTimeout(() => { timer = undefined; void check(); }, delay);
  };
  const resetComposition = () => {
    if (composing) report('composition-reset');
    composing = null;
  };
  const refresh = async (element: HTMLElement, ticket: number) => {
    const input = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : undefined;
    const range = input && input.selectionStart !== null
      ? [input.selectionStart, input.selectionEnd!, input.selectionDirection!] as const : undefined;
    const selection = document.getSelection();
    const saved = selection && element.contains(selection.anchorNode) && element.contains(selection.focusNode)
      ? { anchor: selection.anchorNode!, start: selection.anchorOffset, focus: selection.focusNode!, end: selection.focusOffset } : null;
    report('repair');
    restoring = element;
    try {
      element.blur();
      await frame(); await frame();
      const current = active();
      if (ticket !== generation || !document.hasFocus() || document.hidden || composing || pressed ||
          !element.isConnected || !editable(element, editor) || current && current !== document.body) {
        report('superseded');
        return;
      }
      element.focus({ preventScroll: true });
      if (active() !== element || ticket !== generation || composing) return;
      if (input && range) input.setSelectionRange(...range);
      else if (saved && selection && element.contains(saved.anchor) && element.contains(saved.focus)) {
        // A page can replace or shorten its nodes in a blur handler.
        const length = (node: Node) => node instanceof CharacterData ? node.length : node.childNodes.length;
        if (saved.start <= length(saved.anchor) && saved.end <= length(saved.focus))
          selection.setBaseAndExtent(saved.anchor, saved.start, saved.focus, saved.end);
      }
      report('restored');
    } finally { restoring = null; sync(); }
  };
  const check = async () => {
    if (running) { pending = true; return; }
    const element = active();
    if (!document.hasFocus() || document.hidden || !editable(element, editor)) return;
    if (composing && composing !== element) resetComposition();
    if (pressed) return;
    const ticket = generation;
    const valid = () => ticket === generation && document.hasFocus() && !document.hidden &&
      !pressed && !composing && active() === element && editable(element, editor);
    running = true;
    try {
      const state = await client.inspect();
      if (ticket !== generation) return;
      // A detached editor or interrupted IME can lose its end event. Never
      // time out a real candidate: require a missing native context as well.
      if (composing && state === 'missing' && performance.now() - lastActivity > 1500)
        resetComposition();
      if (!valid()) return;
      if (state !== 'missing') {
        if (state === 'ready' || state === 'marked') attempts = 0;
        return;
      }
      if (attempts >= 2) return;
      await new Promise(resolve => setTimeout(resolve, 65));
      if (!valid() || await client.inspect() !== 'missing' || !valid()) return;
      if (performance.now() - lastActivity < 150) { schedule(160); return; }
      attempts++;
      await refresh(element, ticket);
      if (attempts === 2 && ticket === generation) report('limit');
      schedule(250);
    } catch { report('probe-error'); }
    finally {
      running = false;
      // A second focus event may have arrived while awaiting IPC or frames.
      if (pending) { pending = false; schedule(0); }
    }
  };
  const sync = () => {
    const current = active();
    const next = document.hasFocus() && !document.hidden && editable(current, editor) ? current : null;
    if (restoring && (current === document.body || current === restoring) && document.hasFocus() && !document.hidden) return;
    if (editing !== next) {
      editing = next; generation++; attempts = 0;
      if (composing !== next) resetComposition();
      if (editing) report('editable');
    }
    if (next) {
      schedule();
      if (watchdog === undefined) watchdog = window.setInterval(() => void check(), 1000);
    } else {
      clearInterval(watchdog); watchdog = undefined;
    }
  };
  const enter = () => {
    generation++; attempts = 0;
    report('focus'); queueMicrotask(sync);
  };
  const leave = () => {
    generation++; pressed = false; resetComposition(); report('blur');
    clearInterval(watchdog); watchdog = undefined; editing = null;
  };
  window.addEventListener('focus', enter);
  window.addEventListener('blur', leave);
  document.addEventListener('visibilitychange', () => document.hidden ? leave() : enter());
  document.addEventListener('focusin', event => {
    if (editor && event.target instanceof HTMLElement) {
      const pane = event.target.closest<HTMLElement>('[data-view-id], [data-sidebar-tab]');
      const id = pane?.dataset.viewId;
      if (id === 'main' || id === 'split') report(id);
      else if (pane?.dataset.sidebarTab) report('sidebar');
      const mode = event.target.closest<HTMLElement>('[data-mode]')?.dataset.mode;
      if (mode === 'reading' || mode === 'live' || mode === 'source') report(mode);
    }
    queueMicrotask(sync);
  }, true);
  document.addEventListener('focusout', () => queueMicrotask(sync), true);
  document.addEventListener('pointerdown', () => { generation++; pressed = true; }, true);
  const pointerEnd = () => { pressed = false; queueMicrotask(sync); };
  document.addEventListener('pointerup', pointerEnd, true);
  document.addEventListener('pointercancel', pointerEnd, true);
  document.addEventListener('keydown', () => { lastActivity = performance.now(); }, true);
  document.addEventListener('compositionstart', () => {
    const element = active();
    if (!editable(element, editor)) return;
    lastActivity = performance.now(); composing = element; generation++; attempts = 0; report('composition-start');
  }, true);
  document.addEventListener('compositionupdate', () => { if (composing) { lastActivity = performance.now(); report('composition-update'); } }, true);
  document.addEventListener('compositionend', event => {
    if (composing && event.composedPath().includes(composing)) {
      composing = null; report(editor && !event.isTrusted ? 'composition-interrupted' : 'composition-end'); schedule();
    }
  }, true);
  document.addEventListener('input', event => {
    if (!(event instanceof InputEvent) || event.isComposing || event.inputType !== 'insertText' ||
        !editable(active(), editor)) return;
    lastActivity = performance.now();
    report('plain-input');
    schedule(160);
  }, true);
  // Normal -> Insert changes an attribute on the same focused node.
  if (editor) {
    const observer = new MutationObserver(records => {
      const element = active();
      if (records.some(record => record.attributeName === 'data-vim-mode' && record.target === element?.closest('.cm-editor')) &&
          element?.closest<HTMLElement>('.cm-editor')?.dataset.vimMode === 'visual') report('visual');
      if (!records.some(record => record.target === element)) return;
      if (active()?.hasAttribute('data-vim-command-focus')) report('command');
      sync();
    });
    observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['contenteditable', 'data-vim-mode'] });
  }
  queueMicrotask(sync);
}
