import { rowAtY } from '../scrollIndex';
import { useEffect, useRef, type RefObject } from 'react';
import { usePdfSnapshot } from './react';
import type { PdfSession } from './session';

/** A scroller's own `scroll-padding-top`: what `scrollIntoView({block:'start'})` used to leave above a target page. */
export const scrollInset = (root: HTMLElement | null): number => root ? parseFloat(getComputedStyle(root).scrollPaddingTop) || 0 : 0;

export function scrollToPdfPage(root: HTMLElement | null, pages: HTMLElement | null, page: number, inset: number, ratio = 0) {
  const slot = pages?.querySelector<HTMLElement>(`[data-page-number="${page}"]`);
  if (!slot || !root) return false;
  const rect = slot.getBoundingClientRect();
  const offset = ratio > 0 ? Math.min(rect.height, ratio * rect.height) : -inset;
  root.scrollTop += rect.top - root.getBoundingClientRect().top + offset;
  return true;
}

/** Observe and navigate the same page slots in a local or aggregate scroller. */
export function usePagedNavigation(session: PdfSession, root: RefObject<HTMLElement>, pages: RefObject<HTMLElement>,
  onNavigate?: (page: number) => void) {
  const state = usePdfSnapshot(session);
  const navigation = useRef(0), scrollTarget = useRef<number>();
  const navigate = useRef(onNavigate); navigate.current = onNavigate;
  useEffect(() => {
    if (state.navigation === navigation.current) return;
    navigation.current = state.navigation;
    if (navigate.current) navigate.current(state.currentPage);
    else if (scrollToPdfPage(root.current, pages.current, state.currentPage, 16)) scrollTarget.current = root.current?.scrollTop;
  }, [root, pages, state.navigation, state.currentPage]);
  useEffect(() => {
    const viewport = root.current;
    if (!viewport) return;
    let frame = 0;
    const scroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const host = pages.current;
        if (!host) return;
        if (scrollTarget.current !== undefined) {
          if (Math.abs(viewport.scrollTop - scrollTarget.current) < 1) return;
          scrollTarget.current = undefined;
        }
        const bounds = host.getBoundingClientRect(), visible = viewport.getBoundingClientRect();
        if (bounds.bottom < visible.top || bounds.top > visible.bottom) return;
        const slot = host.children[rowAtY(host.children, visible.top + 32)];
        const page = slot?.getAttribute('data-page-number');
        if (page) session.observePage(Number(page));
      });
    };
    viewport.addEventListener('scroll', scroll, { passive: true });
    return () => { viewport.removeEventListener('scroll', scroll); cancelAnimationFrame(frame); };
  }, [root, pages, session, state.pageCount]);
}
