import { useLayoutEffect, useMemo, type RefObject } from 'react';
import { reducedMotion } from './motion';

const REVEAL_CLASS = 'content-reveal';

/**
 * Fades a body in once after it replaced a loader (opacity only, see
 * styles/material-loading.css). The class is dropped when the animation ends,
 * so a pane that is hidden and shown again does not replay it.
 */
export function revealContent(element: HTMLElement | null | undefined) {
  if (!element || element.classList.contains(REVEAL_CLASS)
    || element.closest('[hidden]') || reducedMotion(element.ownerDocument.defaultView)) return;
  const end = (event: AnimationEvent) => {
    if (event.target !== element || event.animationName !== 'content-settle') return;
    element.classList.remove(REVEAL_CLASS);
    element.removeEventListener('animationend', end);
    element.removeEventListener('animationcancel', end);
  };
  element.addEventListener('animationend', end);
  element.addEventListener('animationcancel', end);
  element.classList.add(REVEAL_CLASS);
}

// A pending request may finish before the spinner ever becomes visible.
// Consume its actual fade completion once, without a second timer or layout read.
export function useLoaderReveal() {
  return useMemo(() => {
    let shown = false;
    return {
      onShown() { shown = true; },
      reveal(element: HTMLElement | null) {
        if (!shown) return;
        shown = false;
        revealContent(element);
      },
    };
  }, []);
}

export function useContentReveal(ready: boolean, ref: RefObject<HTMLElement>) {
  const loader = useLoaderReveal();
  useLayoutEffect(() => {
    if (ready) loader.reveal(ref.current);
  }, [ready, ref, loader]);
  return loader.onShown;
}
