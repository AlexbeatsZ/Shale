import { useEffect, useState } from 'react';

/** Exit durations mirror the CSS tokens in styles/material-motion.css. */
export const MOTION_EXIT_MS = { short: 150, medium: 200 } as const;

export function reducedMotion(view: Window | null = typeof window === 'undefined' ? null : window) {
  return !!view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Keeps a surface mounted while its exit transition plays. The element shows
 * `data-motion="exit"` during that time; reduced motion unmounts at once.
 */
export function usePresence(open: boolean, exitMs: number = MOTION_EXIT_MS.short) {
  const [retained, setRetained] = useState(open);
  const exiting = !open && retained && exitMs > 0 && !reducedMotion();
  useEffect(() => {
    if (!exiting) { setRetained(open); return; }
    const timer = window.setTimeout(() => setRetained(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exiting, exitMs]);
  return { mounted: open || exiting, exiting, motion: exiting ? 'exit' as const : 'enter' as const };
}

/** Plays the exit state on a plain DOM surface, then runs `done` (immediately for reduced motion). */
export function exitThen(element: HTMLElement | null | undefined, done: () => void, exitMs: number = MOTION_EXIT_MS.short) {
  if (!element || !element.isConnected || reducedMotion(element.ownerDocument.defaultView) || exitMs <= 0) { done(); return; }
  element.dataset.motion = 'exit';
  window.setTimeout(done, exitMs);
}
