import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { currentFloatingViewport, isFloatModifier, placeNewFloatingWindow, setTabFloatPreview } from './floatingWindows';
import { isMacOS } from './platform';
import { useStore } from './store';
import { canOpenWorkspaceContent } from './workspaceContent';

interface TabDrag {
  strip: HTMLElement;
  // Whole split groups and fixed sidebar tools can only be reordered.
  page: { key: string; path: string; title: string; sidebar?: boolean } | null;
  start: () => void;
  hover: (element: Element | null, x: number) => void;
  finish: (onStrip: boolean) => void;
}

interface PaneDrag {
  key: string;
  sidebar: boolean;
  target: Element;
  clientX: number;
  clientY: number;
}
type PaneListener = (drag: PaneDrag | null, release: boolean) => void;
const paneListeners = new Set<PaneListener>();
export function subscribePaneDrag(listener: PaneListener) {
  paneListeners.add(listener);
  return () => { paneListeners.delete(listener); };
}

// Native HTML drag can suppress modifier keys and end before the first dragover.
// Capture the press on the actual tab: even the first move can cross a guest view.
// Once lifted, transfer capture to the stable strip so removing the tab is safe.
export function useTabPointerDrag() {
  const cancel = useRef<() => void>();
  useEffect(() => () => cancel.current?.(), []);
  return (event: ReactPointerEvent<HTMLElement>, drag: TabDrag) => {
    if (event.button !== 0 || !event.isPrimary) return;
    cancel.current?.();
    const { pointerId, clientX: startX, clientY: startY } = event;
    const { strip, page } = drag;
    const tab = (event.target as Element).closest<HTMLElement>('[data-tab-id]') ?? event.currentTarget;
    try { tab.setPointerCapture(pointerId); } catch { return; }
    // Electron guests can take the first move even while capture is pending.
    document.body.classList.add('is-app-dragging');
    const events = new AbortController();
    const options = { signal: events.signal, capture: true };
    let lifted = false, x = startX, y = startY;
    const update = (float: boolean, release: boolean) => {
      const target = document.elementFromPoint(x, y);
      const valid = target && page && canOpenWorkspaceContent(page.path);
      const floating = valid && float;
      const onStrip = !floating && strip.contains(target);
      drag.hover(onStrip ? target : null, x);
      const pane = valid && !floating && !onStrip && target.closest('.workspace > .editor-area')
        ? { key: page.key, sidebar: !!page.sidebar, target, clientX: x, clientY: y } : null;
      for (const listener of paneListeners) listener(pane, release);
      const state = useStore.getState();
      if (floating) {
        const anchor = target.closest('.tab-bar') ? undefined : { x, y };
        if (release) {
          void state.floatTab(page.key, { anchor }).catch(error => state.notify(String(error)));
        } else {
          const bounds = placeNewFloatingWindow(state.floatingWindows, currentFloatingViewport(), anchor,
            state.rememberedFloatBounds[page.key] ?? state.rememberedFloatBounds[page.path]);
          setTabFloatPreview({ key: page.key, title: page.title, ...bounds });
        }
      } else {
        setTabFloatPreview(null);
        if (release && valid && page.sidebar && target.closest('.tab-scroll')) {
          const before = target.closest<HTMLElement>('[data-tab-unit]')?.querySelector<HTMLElement>('[data-tab-id]')
            ?? target.closest<HTMLElement>('[data-tab-id]');
          void state.moveSidebarToCenter(page.key, 'tabs', before?.dataset.tabId);
        }
      }
      return onStrip;
    };
    const stop = (up?: PointerEvent) => {
      events.abort();
      document.body.classList.remove('is-app-dragging');
      cancel.current = undefined;
      if (tab.hasPointerCapture(pointerId)) tab.releasePointerCapture(pointerId);
      if (!lifted) return;
      if (strip.hasPointerCapture(pointerId)) strip.releasePointerCapture(pointerId);
      // A coalesced gesture may go directly from down to up on the original tab.
      if (up && tab.contains(up.target as Node)) {
        const blockClick = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
        strip.addEventListener('click', blockClick, { capture: true, once: true });
        window.setTimeout(() => strip.removeEventListener('click', blockClick, true), 0);
      }
      const onStrip = up ? update(isFloatModifier(up), true) : false;
      if (!up) for (const listener of paneListeners) listener(null, false);
      setTabFloatPreview(null);
      drag.finish(onStrip);
    };
    const abort = () => stop();
    cancel.current = abort;
    const pointer = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const up = next.type === 'pointerup';
      if (!up && !(next.buttons & 1)) return abort();
      x = next.clientX; y = next.clientY;
      if (!lifted) {
        if (Math.hypot(x - startX, y - startY) < 5) {
          if (up) abort();
          return;
        }
        if (!up) {
          try { strip.setPointerCapture(pointerId); } catch { return abort(); }
        }
        lifted = true;
        drag.start();
      }
      if (up) stop(next);
      else update(isFloatModifier(next), false);
    };
    const key = (next: KeyboardEvent) => {
      if (next.key === 'Escape') { next.preventDefault(); abort(); }
      else if (lifted && next.key === (isMacOS() ? 'Meta' : 'Control')) update(isFloatModifier(next), false);
    };
    window.addEventListener('pointermove', pointer, options);
    window.addEventListener('pointerup', pointer, options);
    window.addEventListener('pointercancel', e => { if (e.pointerId === pointerId) abort(); }, options);
    strip.addEventListener('lostpointercapture', e => {
      if (e.pointerId === pointerId && !strip.hasPointerCapture(pointerId)) abort();
    }, options);
    window.addEventListener('pointerdown', abort, options);
    window.addEventListener('blur', abort, { signal: events.signal });
    window.addEventListener('pagehide', abort, options);
    window.addEventListener('contextmenu', abort, options);
    document.addEventListener('visibilitychange', () => { if (document.hidden) abort(); }, options);
    window.addEventListener('keydown', key, options);
    window.addEventListener('keyup', key, options);
  };
}
