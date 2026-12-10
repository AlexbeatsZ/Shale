import { useEffect, useState } from 'react';

/** Exit durations mirror the CSS tokens in styles/material-motion.css. */
export const MOTION_EXIT_MS = { short: 150, medium: 200 } as const;

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Keeps a surface mounted while its exit transition plays. The element shows
 * `data-motion="exit"` during that time; reduced motion unmounts at once.
 */
export function usePresence(open: boolean, exitMs: number = MOTION_EXIT_MS.short) {
  const [mounted, setMounted] = useState(open);
  const [exiting, setExiting] = useState(false);
  useEffect(() => {
    if (open) { setMounted(true); setExiting(false); return; }
    if (!mounted) return;
    if (reduced() || exitMs <= 0) { setMounted(false); setExiting(false); return; }
    setExiting(true);
    const timer = window.setTimeout(() => { setMounted(false); setExiting(false); }, exitMs);
    return () => window.clearTimeout(timer);
  }, [open, exitMs]); // eslint-disable-line react-hooks/exhaustive-deps
  return { mounted, exiting, motion: exiting ? 'exit' as const : 'enter' as const };
}

/** Plays the exit state on a plain DOM surface, then runs `done` (immediately for reduced motion). */
export function exitThen(element: HTMLElement | null | undefined, done: () => void, exitMs: number = MOTION_EXIT_MS.short) {
  if (!element || !element.isConnected || reduced() || exitMs <= 0) { done(); return; }
  element.dataset.motion = 'exit';
  window.setTimeout(done, exitMs);
}
