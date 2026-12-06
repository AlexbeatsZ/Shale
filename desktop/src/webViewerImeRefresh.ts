/**
 * macOS: an Electron 45 `<webview>` guest can regain keyboard focus while Chromium's
 * TextInputManager still points at a stale view, so the root view has no input context and
 * keys reach the page as plain insertText, bypassing the IME (no composition at all).
 * Upstream: Chromium 497072295 / CL 8663947 (Chromium 160, Electron 46 only). A focus
 * round trip of the focused editable element, done while the guest owns focus, reports a
 * fresh text-input state and re-attaches the IME (observed live 2026-12-04, Shale 0.2.1).
 */
const nonText = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'image', 'range', 'color', 'hidden']);
const editable = (element: Element | null): element is HTMLElement => element instanceof HTMLElement && (element.isContentEditable ||
  (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement && !nonText.has(element.type)) && !element.readOnly && !element.disabled);
const frame = () => new Promise<void>(resolve => {
  const timeout = setTimeout(done, 50), animation = requestAnimationFrame(done);
  function done() { clearTimeout(timeout); cancelAnimationFrame(animation); resolve(); }
});

export function installImeRefresh(platform: string = process.platform, mainFrame = process.isMainFrame): void {
  if (platform !== 'darwin' || !mainFrame) return;
  let running = false, pending = true, composing = false, generation = 0, pointer = 0;
  const refresh = () => {
    const element = document.activeElement;
    if (!pending || running || composing || !editable(element) || !document.hasFocus()) return;
    running = true; pending = false;
    const currentGeneration = generation, currentPointer = pointer;
    const text = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element : undefined;
    const textSelection = text && text.selectionStart !== null
      ? { start: text.selectionStart, end: text.selectionEnd!, direction: text.selectionDirection! } : undefined;
    const selection = document.getSelection();
    const ranges = selection ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index).cloneRange())
      .filter(range => element.contains(range.commonAncestorContainer)) : [];
    void (async () => {
      try {
        element.blur();
        // Let a frame commit the "no text input" state before focusing again.
        await frame(); await frame();
        // A click during the gap may have chosen another target; respect it.
        const current = document.activeElement;
        if (generation === currentGeneration && pointer === currentPointer && element.isConnected && document.hasFocus() && (!current || current === document.body)) {
          element.focus({ preventScroll: true });
          if (text && textSelection) text.setSelectionRange(textSelection.start, textSelection.end, textSelection.direction);
          else if (ranges.length && selection) { selection.removeAllRanges(); ranges.forEach(range => selection.addRange(range)); }
        }
      } finally { running = false; }
    })();
  };
  window.addEventListener('focus', () => { pending = true; queueMicrotask(refresh); });
  window.addEventListener('blur', () => { generation++; });
  // Focus may enter the guest before the click activates its text field. Keep
  // the repair pending until that first editable focus, rather than dropping it.
  document.addEventListener('focusin', () => queueMicrotask(refresh));
  document.addEventListener('pointerdown', () => { pointer++; }, true);
  document.addEventListener('compositionstart', () => { composing = true; pending = false; }, true);
  document.addEventListener('compositionend', () => { composing = false; }, true);
}
