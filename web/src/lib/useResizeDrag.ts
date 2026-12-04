import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

type ResizeDrag = {
  axis: 'row' | 'col';
  activeClass: string;
  threshold?: number;
  onMove: (event: PointerEvent) => void;
  onEnd: (event: PointerEvent | null, moved: boolean) => void;
};

/** Shared lifecycle extracted from the central pane divider. Pointer capture
 * keeps a resize attached to its handle across embedded pages and window edges. */
export function useResizeDrag() {
  const finish = useRef<(() => void) | undefined>();
  const cancel = useCallback(() => finish.current?.(), []);
  useEffect(() => cancel, [cancel]);
  const start = (event: ReactPointerEvent<HTMLElement>, options: ResizeDrag) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    cancel();
    const element = event.currentTarget, doc = element.ownerDocument, win = doc.defaultView!;
    const pointer = event.pointerId, startX = event.clientX, startY = event.clientY;
    const events = new AbortController(), bodyClass = `wo-${options.axis}-resizing`;
    let moved = false, ended = false;
    const stop = (end: PointerEvent | null = null) => {
      if (ended) return;
      ended = true;
      events.abort();
      finish.current = undefined;
      element.classList.remove(options.activeClass);
      doc.body.classList.remove(bodyClass);
      try { if (element.hasPointerCapture(pointer)) element.releasePointerCapture(pointer); }
      catch { /* The native pointer can disappear before capture is released. */ }
      options.onEnd(end, moved);
    };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== pointer) return;
      // A release over another native surface can omit pointerup. Never keep
      // resizing after the primary button/contact is already released.
      if (!(next.buttons & 1)) { stop(); return; }
      if (!moved && Math.hypot(next.clientX - startX, next.clientY - startY) < (options.threshold ?? 0)) return;
      moved = true;
      options.onMove(next);
    };
    const end = (next: PointerEvent) => { if (next.pointerId === pointer) stop(next); };
    finish.current = stop;
    const listener = { capture: true, signal: events.signal };
    win.addEventListener('pointermove', move, listener);
    win.addEventListener('pointerup', end, listener);
    win.addEventListener('pointercancel', end, listener);
    element.addEventListener('lostpointercapture', end, listener);
    win.addEventListener('blur', next => { if (next.target === win) stop(); }, listener);
    win.addEventListener('pagehide', () => stop(), listener);
    win.addEventListener('contextmenu', () => stop(), listener);
    doc.addEventListener('visibilitychange', () => { if (doc.hidden) stop(); }, listener);
    try { element.setPointerCapture(pointer); }
    catch { stop(); return; }
    element.classList.add(options.activeClass);
    doc.body.classList.add(bodyClass);
  };
  return { start, cancel };
}
