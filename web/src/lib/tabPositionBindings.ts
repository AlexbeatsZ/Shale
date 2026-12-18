import { EditorView } from '@codemirror/view';
import { clampPdfZoom } from './pdf/zoom';
import {
  captureTextContext,
  registerTabPositionFlusher,
  resolveTextAnchor,
  type AgentTabPosition,
  type PagedTabPosition,
  type TabReadingPosition,
  type TextTabPosition,
} from './tabPositions';

export function captureEditorPosition(view: EditorView): TextTabPosition {
  const scrollTop = view.scrollDOM.scrollTop;
  const scrollLeft = Math.round(view.scrollDOM.scrollLeft);
  if (scrollTop <= 1 && scrollLeft <= 1) {
    return { kind: 'text', scrollAnchor: 0, scrollOffset: 0 };
  }
  const top = Math.max(0, scrollTop - view.contentDOM.offsetTop);
  const first = view.lineBlockAtHeight(top);
  const scrollOffset = Math.max(0, Math.round(top - first.top));
  const context = captureTextContext(view.state.doc, first.from);
  return {
    kind: 'text',
    scrollAnchor: first.from,
    scrollOffset,
    ...(scrollLeft > 1 ? { scrollLeft } : {}),
    ...(context ? { context } : {}),
  };
}

export function capturePagedPosition(viewport: HTMLElement, pagesRoot: HTMLElement, zoom: number): PagedTabPosition | undefined {
  if (!viewport.clientHeight) return undefined;
  const slots = pagesRoot.querySelectorAll<HTMLElement>('[data-page-number]');
  if (!slots.length) return undefined;
  const viewTop = viewport.getBoundingClientRect().top;
  const probe = viewTop + 16;
  let low = 0, high = slots.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (slots[middle].getBoundingClientRect().top <= probe) low = middle;
    else high = middle - 1;
  }
  const slot = slots[low];
  const page = Number(slot.dataset.pageNumber);
  if (!Number.isInteger(page) || page < 1) return undefined;
  const rect = slot.getBoundingClientRect();
  const rawRatio = rect.height > 0 ? Math.max(0, Math.min(1, (viewTop - rect.top) / rect.height)) : 0;
  const pageRatio = Math.round(rawRatio * 10000) / 10000;
  const scrollLeft = Math.round(viewport.scrollLeft);
  const clampedZoom = clampPdfZoom(zoom);
  return {
    kind: 'paged',
    page,
    pageRatio,
    ...(clampedZoom !== 1 ? { zoom: clampedZoom } : {}),
    ...(scrollLeft > 1 ? { scrollLeft } : {}),
  };
}

export function captureAgentPosition(log: HTMLElement, atBottom: boolean): AgentTabPosition | undefined {
  if (!log.clientHeight) return undefined;
  if (atBottom || log.scrollHeight - log.scrollTop - log.clientHeight < 64) {
    return { kind: 'agent', atBottom: true };
  }
  const messages = log.querySelectorAll<HTMLElement>('[data-message-id]');
  if (!messages.length) return { kind: 'agent', scrollTop: Math.max(0, Math.round(log.scrollTop)) };
  const viewTop = log.getBoundingClientRect().top;
  const probe = viewTop + 24;
  let low = 0, high = messages.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (messages[middle].getBoundingClientRect().top <= probe) low = middle;
    else high = middle - 1;
  }
  const node = messages[low];
  const messageId = node.dataset.messageId;
  if (!messageId) return { kind: 'agent', scrollTop: Math.max(0, Math.round(log.scrollTop)) };
  const cmEl = node.querySelector<HTMLElement>('.agent-md .cm-editor');
  const cmView = cmEl && EditorView.findFromDOM(cmEl);
  if (cmView) {
    const cmRect = cmView.contentDOM.getBoundingClientRect();
    const yInCm = viewTop - cmRect.top;
    if (yInCm >= 0 && yInCm <= cmRect.height) {
      const block = cmView.lineBlockAtHeight(yInCm);
      return {
        kind: 'agent',
        messageId,
        charOffset: block.from,
        offset: Math.max(0, Math.round(yInCm - block.top)),
        scrollTop: Math.max(0, Math.round(log.scrollTop)),
      };
    }
  }
  return {
    kind: 'agent',
    messageId,
    offset: Math.max(0, Math.round(viewTop - node.getBoundingClientRect().top)),
    scrollTop: Math.max(0, Math.round(log.scrollTop)),
  };
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const isVisibleScroller = (element: HTMLElement) =>
  element.isConnected && element.clientHeight > 0 && !element.closest('[hidden], [aria-hidden="true"]');

/** Attach passive scroll restore + debounced capture for a full Markdown or text tab editor. */
export function bindEditorTabPosition(
  view: EditorView,
  options: {
    read: () => TabReadingPosition | undefined;
    write: (position: TabReadingPosition) => void;
    hasPendingNavigation: () => boolean;
  },
): () => void {
  const scroller = view.scrollDOM;
  let disposed = false;
  let restoring = false;
  let saveTimer: number | undefined;
  let settleTimer: number | undefined;
  let settleObserver: ResizeObserver | undefined;
  let pendingPosition: TabReadingPosition | undefined;
  let initialApplied = false;

  const stopRestore = () => {
    if (!restoring) return;
    restoring = false;
    window.clearTimeout(settleTimer);
    settleTimer = undefined;
    settleObserver?.disconnect();
    settleObserver = undefined;
  };

  const flush = () => {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
    if (restoring) return;
    if (isVisibleScroller(scroller)) {
      pendingPosition = undefined;
      options.write(captureEditorPosition(view));
    } else if (pendingPosition) {
      const next = pendingPosition;
      pendingPosition = undefined;
      options.write(next);
    }
  };

  const saved = options.read();
  if (
    saved?.kind === 'text' &&
    !options.hasPendingNavigation() &&
    (saved.scrollAnchor > 0 || saved.scrollOffset > 0 || (saved.scrollLeft ?? 0) > 0)
  ) {
    restoring = true;
    const pos = resolveTextAnchor(view.state.doc.toString(), saved.scrollAnchor, saved.context);
    const apply = () => {
      if (disposed || !restoring || options.hasPendingNavigation()) { stopRestore(); return; }
      if (!isVisibleScroller(scroller)) return;
      if (!initialApplied) {
        initialApplied = true;
        view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start' }) });
      }
      view.requestMeasure({
        read: () => {
          const clamped = Math.max(0, Math.min(view.state.doc.length, pos));
          return view.lineBlockAt(clamped).top + view.contentDOM.offsetTop + saved.scrollOffset;
        },
        write: top => {
          if (disposed || !restoring || !isVisibleScroller(scroller)) return;
          scroller.scrollTop = Math.max(0, top);
          if (saved.scrollLeft) scroller.scrollLeft = saved.scrollLeft;
        },
      });
    };
    const resetSettle = () => {
      window.clearTimeout(settleTimer);
      const pendingRender = view.dom.querySelector('[data-render-pending]');
      settleTimer = window.setTimeout(stopRestore, pendingRender ? 1500 : 350);
    };
    settleObserver = new ResizeObserver(() => {
      if (!restoring) return;
      apply();
      resetSettle();
    });
    settleObserver.observe(view.contentDOM);
    settleObserver.observe(scroller);
    apply();
    resetSettle();
  }

  const onUserInput = (event: Event) => {
    if (event instanceof KeyboardEvent && !SCROLL_KEYS.has(event.key)) return;
    stopRestore();
  };

  const onScroll = () => {
    if (disposed || restoring || !isVisibleScroller(scroller)) return;
    pendingPosition = captureEditorPosition(view);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = undefined;
      if (disposed || restoring) return;
      if (isVisibleScroller(scroller)) {
        pendingPosition = undefined;
        options.write(captureEditorPosition(view));
      } else if (pendingPosition) {
        const next = pendingPosition;
        pendingPosition = undefined;
        options.write(next);
      }
    }, 300);
  };

  scroller.addEventListener('scroll', onScroll, { passive: true });
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
    scroller.addEventListener(type, onUserInput, { passive: true });
  }
  const unregister = registerTabPositionFlusher(flush);

  return () => {
    flush();
    disposed = true;
    stopRestore();
    unregister();
    window.clearTimeout(saveTimer);
    scroller.removeEventListener('scroll', onScroll);
    for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
      scroller.removeEventListener(type, onUserInput);
    }
  };
}
