import { useCallback, useRef, type MutableRefObject } from 'react';
import { MOTION_EXIT_MS } from './motion';

const LIVE_CONTENT = 'iframe, webview, object, embed, video, audio';
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ghosts = new Map<string, Set<HTMLElement>>();

export function dropExitGhosts(kind: string) {
  for (const ghost of ghosts.get(kind) ?? []) ghost.remove();
  ghosts.delete(kind);
}

/**
 * Plays the exit of an overlay that React is about to remove on an inert copy.
 * The real surface still unmounts at once, so focus return, listeners and
 * pending actions behave exactly as without motion, and a closing dialog can
 * never be closed twice or reopened half-way through its exit.
 */
export function playExitGhost(source: HTMLElement, kind: string, exitMs: number = MOTION_EXIT_MS.short) {
  const parent = source.parentNode;
  if (!parent || !source.isConnected || reducedMotion() || exitMs <= 0) return;
  const ghost = source.cloneNode(true) as HTMLElement;
  const from = [source, ...source.querySelectorAll<HTMLElement>('*')];
  const to = [ghost, ...ghost.querySelectorAll<HTMLElement>('*')];
  const scrolled: [HTMLElement, number, number][] = [];
  from.forEach((element, index) => {
    const copy = to[index];
    // Radio groups and ids must not join the live document's groups and references.
    copy.removeAttribute('id');
    copy.removeAttribute('name');
    if (element instanceof HTMLInputElement && copy instanceof HTMLInputElement) {
      if (element.type !== 'file') copy.value = element.value;
      copy.checked = element.checked;
    } else if ((element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)
      && (copy instanceof HTMLTextAreaElement || copy instanceof HTMLSelectElement)) {
      copy.value = element.value;
    } else if (element instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement) {
      try { copy.getContext('2d')?.drawImage(element, 0, 0); } catch { /* A blank canvas is acceptable for an exit. */ }
    }
    if (element.scrollTop || element.scrollLeft) scrolled.push([copy, element.scrollTop, element.scrollLeft]);
  });
  // Embedded browsing contexts would load again; keep only their boxes.
  for (const live of ghost.querySelectorAll<HTMLElement>(LIVE_CONTENT)) {
    const box = document.createElement('div');
    box.className = live.className;
    box.setAttribute('style', live.getAttribute('style') ?? '');
    live.replaceWith(box);
  }
  ghost.setAttribute('inert', '');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.dataset.motion = 'exit';
  parent.insertBefore(ghost, source.nextSibling);
  for (const [copy, top, left] of scrolled) { copy.scrollTop = top; copy.scrollLeft = left; }
  const set = ghosts.get(kind) ?? new Set<HTMLElement>();
  set.add(ghost);
  ghosts.set(kind, set);
  window.setTimeout(() => {
    ghost.remove();
    set.delete(ghost);
    if (!set.size && ghosts.get(kind) === set) ghosts.delete(kind);
  }, exitMs);
}

/**
 * Callback ref for an overlay root that unmounts when closed. Detaching plays
 * the exit on a copy; attaching again removes any copy of the same surface so a
 * quick reopen never shows two of them.
 */
export function useExitGhost<T extends HTMLElement>(kind: string, forward?: MutableRefObject<T | null>, exitMs: number = MOTION_EXIT_MS.short) {
  const node = useRef<T | null>(null);
  return useCallback((element: T | null) => {
    if (forward) forward.current = element;
    if (element) {
      dropExitGhosts(kind);
      node.current = element;
      return;
    }
    const previous = node.current;
    node.current = null;
    if (previous) playExitGhost(previous, kind, exitMs);
  }, [kind, forward, exitMs]);
}
