import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PdfSession } from '../lib/pdf/session';
import { activatePdfSession, usePagedSession, usePdfSnapshot } from '../lib/pdf/react';
import { bindPageNavigation } from '../lib/fragmentNavigation';
import { parsePagedReference } from '@shale/markdown-core';
import PdfPage, { usePdfVisible } from './PdfPage';
import { PagedToolbar, usePagedToolbar } from './PagedToolbar';
import { scrollToPdfPage, usePagedNavigation } from '../lib/pdf/navigation';
import { useStore, viewKey } from '../lib/store';
import { registerTabPositionFlusher, type PagedTabPosition } from '../lib/tabPositions';
import { capturePagedPosition } from '../lib/tabPositionBindings';
import { usePdfZoom } from '../lib/pdf/zoom';
import { pagedDocumentLabel } from '../lib/pdf/documentResource';
import { openPagedMenu } from '../lib/pdf/menu';
import LoadingIndicator from './LoadingIndicator';
import { useContentReveal } from '../lib/contentReveal';
import '../styles/pdf.css';

export function PageSlot({ session, page, width, root, anchorWithin, onLayoutScroll }: {
  session: PdfSession; page: number; width: number; root: React.RefObject<HTMLDivElement>; anchorWithin?: React.RefObject<HTMLElement>;
  onLayoutScroll?: (delta: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const visible = usePdfVisible(root, host);
  const [ratio, setRatio] = useState(session.resource?.pageRatio ?? 792 / 612);
  const previous = useRef({ width, ratio });
  useLayoutEffect(() => {
    const prev = previous.current;
    previous.current = { width, ratio };
    // Only compensate scrollTop when an individual page's aspect ratio settles; width changes
    // are anchored once for the whole viewport by usePdfZoom without O(N) reflows.
    if (prev.width !== width || prev.ratio === ratio) return;
    const delta = width * (ratio - prev.ratio);
    const top = root.current?.getBoundingClientRect().top ?? 0, scope = anchorWithin?.current?.getBoundingClientRect();
    if (delta && page < session.getSnapshot().currentPage && root.current && (!anchorWithin || scope && scope.top <= top && scope.bottom > top)) {
      if (onLayoutScroll) onLayoutScroll(delta); else root.current.scrollTop += delta;
    }
  }, [width, ratio, page, root, session, anchorWithin, onLayoutScroll]);
  return <div ref={host} className="pdf-page-slot" data-page-number={page} style={{ width, height: width * ratio }}>
    {visible && <PdfPage session={session} page={page} width={width} onSize={setRatio} />}
  </div>;
}

function Reader({ session, viewId, tabId, initiallyWaiting }: { session: PdfSession; viewId: string; tabId?: string; initiallyWaiting: boolean }) {
  const state = usePdfSnapshot(session);
  const label = session.label;
  const viewport = useRef<HTMLDivElement>(null);
  const toolbar = usePagedToolbar(viewId, true, tabId);
  const [available, setAvailable] = useState(780);
  const positionKey = tabId ?? viewKey(useStore.getState(), viewId) ?? undefined;
  const restoring = useRef(false);
  const restoredSession = useRef<PdfSession | null>(null);
  const pendingPosition = useRef<PagedTabPosition | undefined>();
  useContentReveal(state.status === 'ready', viewport, initiallyWaiting);
  const zoom = state.zoom;
  const setZoom = usePdfZoom(viewport, { zoom, setZoom: session.setZoom });
  const width = Math.max(180, Math.min(available - 40, 900) * zoom);
  usePagedNavigation(session, viewport, viewport);
  useLayoutEffect(() => bindPageNavigation(viewId, session.path, request => {
    const fragment = request.fragment ?? request.location?.fragment ?? '';
    const ref = parsePagedReference(session.path, fragment);
    if (state.status === 'loading') return null;
    if (!ref || ref.page > state.pageCount) return { status: 'missing' };
    session.goToPage(ref.page);
    return { status: 'opened', location: { path: session.path, viewId, fragment } };
  }), [viewId, session, state.status, state.pageCount]);
  useEffect(() => {
    if (!positionKey) return;
    const saved = useStore.getState().tabPositions[positionKey];
    if (saved?.kind === 'paged' && saved.zoom !== undefined) session.setZoom(saved.zoom);
  }, [session, positionKey]);
  useLayoutEffect(() => {
    if (state.status !== 'ready' || !viewport.current || !positionKey) return;
    if (restoredSession.current === session) return;
    restoredSession.current = session;
    const saved = useStore.getState().tabPositions[positionKey];
    if (saved?.kind !== 'paged') return;
    const root = viewport.current;
    const targetPage = Math.max(1, Math.min(state.pageCount, saved.page));
    if (targetPage === 1 && saved.pageRatio === 0 && !saved.scrollLeft) return;
    restoring.current = true;
    const initialNavigation = session.getSnapshot().navigation;
    let settleTimer: number | undefined;
    let resizeObserver: ResizeObserver | undefined;
    let frame = 0;
    const stopRestore = () => {
      if (!restoring.current) return;
      restoring.current = false;
      window.clearTimeout(settleTimer);
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      resizeObserver = undefined;
    };
    const apply = () => {
      if (!restoring.current || !root.isConnected || session.getSnapshot().navigation !== initialNavigation) {
        stopRestore();
        return;
      }
      if (!root.clientHeight) return;
      scrollToPdfPage(root, root, targetPage, 16, saved.pageRatio);
      if (saved.scrollLeft) root.scrollLeft = saved.scrollLeft;
      session.observePage(targetPage);
    };
    const slot = root.querySelector<HTMLElement>(`[data-page-number="${targetPage}"]`);
    if (slot) {
      resizeObserver = new ResizeObserver(() => {
        if (!restoring.current) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(apply);
      });
      resizeObserver.observe(slot);
      resizeObserver.observe(root);
    }
    const stopSession = session.subscribe(() => {
      if (session.getSnapshot().navigation !== initialNavigation) stopRestore();
    });
    const onUserInput = (event: Event) => {
      if (event instanceof KeyboardEvent && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return;
      stopRestore();
    };
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) root.addEventListener(type, onUserInput, { passive: true });
    settleTimer = window.setTimeout(stopRestore, 1200);
    apply();
    return () => {
      stopRestore();
      stopSession();
      for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) root.removeEventListener(type, onUserInput);
    };
  }, [session, state.status, state.pageCount, positionKey]);
  useEffect(() => {
    const root = viewport.current;
    if (!root || !positionKey || state.status !== 'ready') return;
    let timer: number | undefined;
    const capture = () => capturePagedPosition(root, root, session.getSnapshot().zoom);
    const flush = () => {
      window.clearTimeout(timer);
      timer = undefined;
      if (restoring.current) return;
      const next = root.isConnected && root.clientHeight > 0 && !root.closest('[hidden], [aria-hidden="true"]')
        ? capture() : pendingPosition.current;
      pendingPosition.current = undefined;
      if (next) useStore.getState().setTabPosition(positionKey, next);
    };
    const onScroll = () => {
      if (restoring.current || !root.clientHeight || root.closest('[hidden], [aria-hidden="true"]')) return;
      pendingPosition.current = capture();
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 300);
    };
    root.addEventListener('scroll', onScroll, { passive: true });
    const unregister = registerTabPositionFlusher(flush);
    return () => {
      flush();
      unregister();
      root.removeEventListener('scroll', onScroll);
    };
  }, [session, state.status, positionKey]);
  useEffect(() => {
    const root = viewport.current;
    if (!root || !positionKey || state.status !== 'ready' || restoring.current) return;
    const next = capturePagedPosition(root, root, zoom);
    if (next) useStore.getState().setTabPosition(positionKey, next);
  }, [zoom, state.status, positionKey]);
  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(entries => setAvailable(entries[0].contentRect.width));
    observer.observe(viewport.current); return () => observer.disconnect();
  }, []);
  return <section className="pdf-viewer" data-pdf-path={session.path} data-document-format={label.toLowerCase()} onPointerDown={() => activatePdfSession(session)}
    onFocusCapture={() => activatePdfSession(session)} onContextMenu={event => openPagedMenu(session, event)} onKeyDown={toolbar.onFind}>
    <PagedToolbar session={session} viewId={viewId} zoom={zoom} setZoom={setZoom} {...toolbar} />
    <div className="pdf-pages" ref={viewport} role="region" tabIndex={0} aria-label={`${label} 页面`}>
      {state.status === 'loading' && <p className="pdf-message" role="status"><LoadingIndicator label={`正在打开 ${label}`} /></p>}
      {state.status === 'ready' && Array.from({ length: state.pageCount }, (_, index) =>
        <PageSlot key={index} session={session} page={index + 1} width={width} root={viewport} />)}
    </div>
  </section>;
}

export default function PdfViewer({ path, viewId = 'main', tabId }: { path: string; viewId?: string; tabId?: string }) {
  const stale = useStore(state => state.vaultSessionStale);
  const session = usePagedSession(path, viewId);
  const waited = useRef(false);
  if (stale) return <div className="pdf-message editor-error" role="alert">仓库已切换，请重新加载应用；当前已打开的内容暂时保留。</div>;
  // A cached resource may become ready before Reader mounts. Keep the wait from
  // the outer session lookup so that replacing its loader still fades in once.
  if (!session) waited.current = true;
  if (!session) return <p className="pdf-message" role="status"><LoadingIndicator label={`正在打开 ${pagedDocumentLabel(path)}`} /></p>;
  return <Reader key={path + viewId} session={session} viewId={viewId} tabId={tabId} initiallyWaiting={waited.current} />;
}
