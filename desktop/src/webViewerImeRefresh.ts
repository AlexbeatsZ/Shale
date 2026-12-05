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
  element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && !nonText.has(element.type)));
const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

export function installImeRefresh(): void {
  if (process.platform !== 'darwin' || !process.isMainFrame) return;
  let running = false;
  window.addEventListener('focus', () => {
    const element = document.activeElement;
    if (running || !editable(element) || !document.hasFocus()) return;
    running = true;
    void (async () => {
      try {
        element.blur();
        // Let a frame commit the "no text input" state before focusing again.
        await frame(); await frame();
        // A click during the gap may have chosen another target; respect it.
        const current = document.activeElement;
        if (element.isConnected && document.hasFocus() && (!current || current === document.body))
          element.focus({ preventScroll: true });
      } finally { running = false; }
    })();
  });
}
