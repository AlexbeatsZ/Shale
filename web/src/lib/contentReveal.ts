import { useLayoutEffect, useRef, type RefObject } from 'react';

const REVEAL_CLASS = 'content-reveal';

/**
 * Fades a body in once after it replaced a loader (opacity only, see
 * styles/material-loading.css). The class is dropped when the animation ends,
 * so a pane that is hidden and shown again does not replay it.
 */
export function revealContent(element: HTMLElement | null | undefined) {
  if (!element || element.classList.contains(REVEAL_CLASS)
    || element.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const end = (event: AnimationEvent) => {
    if (event.target !== element || event.animationName !== 'md-fade-in') return;
    element.classList.remove(REVEAL_CLASS);
    element.removeEventListener('animationend', end);
    element.removeEventListener('animationcancel', end);
  };
  element.addEventListener('animationend', end);
  element.addEventListener('animationcancel', end);
  element.classList.add(REVEAL_CLASS);
}

/** Reveals `ref` once after a loader, including a wait inherited from an outer owner. */
export function useContentReveal(ready: boolean, ref: RefObject<HTMLElement>, initiallyWaiting = false) {
  const waited = useRef(initiallyWaiting || !ready);
  useLayoutEffect(() => {
    if (!ready) { waited.current = true; return; }
    if (!waited.current) return;
    waited.current = false;
    revealContent(ref.current);
  }, [ready, ref]);
}
