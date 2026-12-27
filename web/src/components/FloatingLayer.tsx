import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { agentPage } from '@shale/markdown-core';
import {
  useStore,
  GRAPH_PATH,
  isHomepagePath,
  isWebViewerPath,
  type ContextMenuItem,
  type FloatingBounds,
  type FloatingWindow,
} from '../lib/store';
import {
  DEFAULT_FLOATING_HEIGHT,
  DEFAULT_FLOATING_WIDTH,
  clampFloatingBounds,
  currentFloatingViewport,
  expandedFloatingBounds,
  floatingViewId,
  getFloatingDragSnapshot,
  resizeFloatingBounds,
  setFloatingDockHover,
  subscribeFloatingDrag,
  type ResizeEdge,
} from '../lib/floatingWindows';
import { documents } from '../lib/documents';
import { conversation } from '../lib/agentConversation';
import { useActivePage } from '../lib/useActivePage';
import { useIsMobile } from '../lib/useIsMobile';
import DocumentTabIndicator from './DocumentTabIndicator';
import GraphView from './GraphView';
import Icon from './Icon';
import WebViewerTab from './WebViewerTab';
import { WorkspaceDocumentTab } from './WorkspaceFile';
import WorkspaceLauncher from './WorkspaceLauncher';
import '../styles/agent-floating.css';

const RESIZE_EDGES: readonly ResizeEdge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

function subscribeDocs(listener: () => void) {
  return documents.subscribe(listener);
}

function useFloatingDocumentMeta(path: string) {
  const isAgent = useSyncExternalStore(subscribeDocs, () => {
    const doc = documents.get(path);
    return !!(doc?.snapshot.text.startsWith('---') && agentPage(doc.analysis));
  });
  const doc = documents.get(path);
  const chat = isAgent && doc ? conversation(doc) : null;
  const pending = useSyncExternalStore(
    listener => chat ? chat.subscribe(listener) : () => {},
    () => chat ? Boolean(chat.snapshot().pending) : false,
  );
  return { isAgent, pending };
}

function tabBarDropTarget(clientX: number, clientY: number): { over: boolean; beforeKey: string | null } {
  const bar = document.querySelector<HTMLElement>('.tab-bar');
  if (!bar) return { over: false, beforeKey: null };
  const barRect = bar.getBoundingClientRect();
  if (clientY > barRect.bottom + 14 || clientY < barRect.top - 16) {
    return { over: false, beforeKey: null };
  }
  const strip = bar.querySelector<HTMLElement>('.tab-scroll');
  if (!strip) return { over: true, beforeKey: null };
  const units = [...strip.querySelectorAll<HTMLElement>(':scope > [data-tab-unit]')];
  for (const unit of units) {
    const rect = unit.getBoundingClientRect();
    if (clientX < rect.left + rect.width / 2) {
      const tab = unit.matches('[data-tab-id]') ? unit : unit.querySelector<HTMLElement>('[data-tab-id]');
      return { over: true, beforeKey: tab?.dataset.tabId ?? null };
    }
  }
  return { over: true, beforeKey: null };
}

const FloatingWindowCard = memo(function FloatingWindowCard({
  win,
  zIndex,
  focused,
  isMobile,
}: {
  win: FloatingWindow;
  zIndex: number;
  focused: boolean;
  isMobile: boolean;
}) {
  const viewId = floatingViewId(win.id);
  const { isAgent, pending } = useFloatingDocumentMeta(win.path);
  const focusWindow = useStore(s => s.focusFloatingWindow);
  const updateBounds = useStore(s => s.updateFloatingWindowBounds);
  const dockWindow = useStore(s => s.dockFloatingWindow);
  const closeWindow = useStore(s => s.closeFloatingWindow);
  const openContextMenu = useStore(s => s.openContextMenu);
  const revealInTree = useStore(s => s.revealInTree);

  const [liveBounds, setLiveBounds] = useState<FloatingBounds | null>(null);
  const [dragging, setDragging] = useState<'move' | 'resize' | null>(null);
  const [dockOver, setDockOver] = useState(false);
  const restoreBounds = useRef<FloatingBounds | null>(null);
  const gestureCleanup = useRef<(() => void) | null>(null);
  const lastHeaderDragAt = useRef(0);
  const lastHeaderClick = useRef<{ x: number; y: number; time: number; dragged: boolean } | null>(null);
  const prevHeaderClick = useRef<{ x: number; y: number; time: number; dragged: boolean } | null>(null);

  useEffect(() => () => {
    gestureCleanup.current?.();
  }, []);

  const displayTitle = win.title.replace(/\.(md|markdown)$/i, '');
  const bounds = liveBounds ?? { x: win.x, y: win.y, width: win.width, height: win.height };
  const iconName = isAgent
    ? 'sparkles'
    : isHomepagePath(win.path)
      ? 'home'
      : win.path === GRAPH_PATH
        ? 'graph'
        : isWebViewerPath(win.path)
          ? 'globe'
          : 'file-text';

  const startMove = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    if ((event.target as Element).closest('button, input, textarea, [data-no-drag]')) return;
    event.preventDefault();
    focusWindow(win.id);
    gestureCleanup.current?.();

    const target = event.currentTarget;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const clickRecord = { x: startX, y: startY, time: performance.now(), dragged: false };
    prevHeaderClick.current = lastHeaderClick.current;
    lastHeaderClick.current = clickRecord;
    const origin: FloatingBounds = { x: win.x, y: win.y, width: win.width, height: win.height };
    let current = origin;
    let moved = false;
    let overTabBar = false;
    let beforeKey: string | null = null;

    try { target.setPointerCapture(pointerId); } catch { /* synthetic events may skip pointer capture */ }
    document.body.classList.add('is-floating-dragging');
    setDragging('move');

    const cleanup = () => {
      gestureCleanup.current = null;
      document.body.classList.remove('is-floating-dragging');
      setFloatingDockHover(null);
      setDragging(null);
      setDockOver(false);
      setLiveBounds(null);
      try { if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId); } catch { /* ignore */ }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKeyDown, true);
    };

    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      if (next.pointerType === 'mouse' && next.buttons === 0) {
        onUp(next);
        return;
      }
      const dx = next.clientX - startX;
      const dy = next.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      clickRecord.dragged = true;
      lastHeaderDragAt.current = performance.now();
      restoreBounds.current = null;
      const viewport = currentFloatingViewport();
      const drop = tabBarDropTarget(next.clientX, next.clientY);
      overTabBar = drop.over;
      beforeKey = drop.beforeKey;
      setDockOver(overTabBar);
      setFloatingDockHover(overTabBar ? { windowId: win.id, title: displayTitle, beforeKey } : null);
      if (overTabBar) {
        current = {
          ...origin,
          x: Math.round(Math.max(8, Math.min(viewport.width - origin.width - 8, origin.x + dx))),
          y: Math.round(Math.max(4, origin.y + dy)),
        };
      } else {
        current = clampFloatingBounds({ ...origin, x: origin.x + dx, y: origin.y + dy }, viewport);
      }
      setLiveBounds(current);
    };

    const onUp = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const shouldDock = moved && overTabBar;
      const dockBefore = beforeKey ?? undefined;
      const finalBounds = current;
      const didMove = moved;
      if (didMove) lastHeaderDragAt.current = performance.now();
      cleanup();
      if (shouldDock) {
        void dockWindow(win.id, { activate: false, before: dockBefore });
      } else if (didMove) {
        updateBounds(win.id, finalBounds);
      }
    };

    const onCancel = () => {
      const finalBounds = current;
      const didMove = moved && !overTabBar;
      cleanup();
      if (didMove) updateBounds(win.id, finalBounds);
    };

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape') return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      cleanup();
    };

    gestureCleanup.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKeyDown, true);
  };

  const startResize = (edge: ResizeEdge) => (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    focusWindow(win.id);
    gestureCleanup.current?.();

    const target = event.currentTarget;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const clickRecord = { x: startX, y: startY, time: performance.now(), dragged: false };
    prevHeaderClick.current = lastHeaderClick.current;
    lastHeaderClick.current = clickRecord;
    const origin: FloatingBounds = { x: win.x, y: win.y, width: win.width, height: win.height };
    let current = origin;
    let moved = false;

    try { target.setPointerCapture(pointerId); } catch { /* ignore */ }
    document.body.classList.add('is-floating-dragging');
    setDragging('resize');

    const cleanup = () => {
      gestureCleanup.current = null;
      document.body.classList.remove('is-floating-dragging');
      setDragging(null);
      setLiveBounds(null);
      try { if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId); } catch { /* ignore */ }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onKeyDown, true);
    };

    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      if (next.pointerType === 'mouse' && next.buttons === 0) {
        onUp(next);
        return;
      }
      moved = true;
      restoreBounds.current = null;
      current = resizeFloatingBounds(origin, edge, next.clientX - startX, next.clientY - startY, currentFloatingViewport());
      setLiveBounds(current);
    };

    const onUp = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      const finalBounds = current;
      const didMove = moved;
      cleanup();
      if (didMove) updateBounds(win.id, finalBounds);
    };

    const onCancel = () => {
      const finalBounds = current;
      const didMove = moved;
      cleanup();
      if (didMove) updateBounds(win.id, finalBounds);
    };

    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape') return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      cleanup();
    };

    gestureCleanup.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    window.addEventListener('keydown', onKeyDown, true);
  };

  const toggleExpand = () => {
    const viewport = currentFloatingViewport();
    if (restoreBounds.current) {
      const prev = restoreBounds.current;
      restoreBounds.current = null;
      updateBounds(win.id, prev, { remember: false });
      return;
    }
    const expanded = expandedFloatingBounds(viewport);
    const alreadyExpanded = Math.abs(win.width - expanded.width) <= 24 && Math.abs(win.height - expanded.height) <= 24;
    if (alreadyExpanded) {
      const remembered = useStore.getState().rememberedFloatBounds[win.path];
      const compact = remembered && (remembered.width < expanded.width - 24 || remembered.height < expanded.height - 24)
        ? remembered
        : {
          x: Math.round(viewport.width - DEFAULT_FLOATING_WIDTH - 28),
          y: Math.round(viewport.top + 24),
          width: Math.min(DEFAULT_FLOATING_WIDTH, Math.round(viewport.width * 0.44)),
          height: Math.min(DEFAULT_FLOATING_HEIGHT, Math.round((viewport.height - viewport.top - viewport.bottom) * 0.78)),
        };
      updateBounds(win.id, compact, { remember: false });
      return;
    }
    restoreBounds.current = { x: win.x, y: win.y, width: win.width, height: win.height };
    updateBounds(win.id, expanded, { remember: false });
  };

  const openHeaderMenu = (event: React.MouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const isRealFile = !isHomepagePath(win.path) && !isWebViewerPath(win.path) && win.path !== GRAPH_PATH;
    const items: ContextMenuItem[] = [
      { id: 'float:stash', label: '收起到标签栏', icon: 'minus', onClick: () => void dockWindow(win.id, { activate: false }) },
      { id: 'float:open-tab', label: '转为标签页并打开', icon: 'panel-top', onClick: () => void dockWindow(win.id, { activate: true }) },
      ...(isRealFile ? [{ id: 'float:reveal', label: '在文件列表中显示', icon: 'folder', onClick: () => revealInTree(win.path) }] : []),
      { label: '', separator: true },
      { id: 'float:close', label: '关闭浮窗', icon: 'x', onClick: () => void closeWindow(win.id) },
    ];
    openContextMenu({ x: event.clientX, y: event.clientY, items });
  };

  return (
    <section
      className={`floating-window${focused ? ' is-focused' : ''}${dragging ? ` is-${dragging}` : ''}${dockOver ? ' is-docking' : ''}${isMobile ? ' is-mobile' : ''}`}
      data-floating-window={win.id}
      data-floating-path={win.path}
      data-view-id={viewId}
      tabIndex={-1}
      aria-label={`浮窗：${displayTitle}`}
      style={{
        left: bounds.x,
        top: bounds.y,
        width: bounds.width,
        height: bounds.height,
        zIndex,
      }}
      onPointerDownCapture={event => {
        if ((event.target as Element).closest('.floating-window-actions')) return;
        focusWindow(win.id);
      }}
      onFocusCapture={() => focusWindow(win.id)}
    >
      <header
        className="floating-window-head"
        onPointerDown={startMove}
        onDoubleClick={event => {
          if ((event.target as Element).closest('button')) return;
          if (performance.now() - lastHeaderDragAt.current < 600) return;
          const prev = prevHeaderClick.current, curr = lastHeaderClick.current;
          if (prev?.dragged || curr?.dragged) return;
          if (prev && curr && Math.hypot(curr.x - prev.x, curr.y - prev.y) >= 6) return;
          toggleExpand();
        }}
        onContextMenu={openHeaderMenu}
      >
        <div className="floating-window-title" title={isWebViewerPath(win.path) ? win.webUrl || displayTitle : win.path}>
          <span className={`floating-window-icon${isAgent ? ' is-agent' : ''}`}>
            <Icon name={iconName} size={14} />
          </span>
          <strong>{displayTitle}</strong>
          {pending && <span className="floating-window-live-dot" title="正在生成回答" />}
          <DocumentTabIndicator path={win.path} />
        </div>
        <div className="floating-window-actions">
          <button
            type="button"
            className="floating-window-btn"
            title="收起到标签栏（保留当前页面）"
            aria-label="收起到标签栏"
            onClick={() => void dockWindow(win.id, { activate: false })}
          >
            <Icon name="minus" size={14} />
          </button>
          <button
            type="button"
            className="floating-window-btn"
            title="转为标签页并打开"
            aria-label="转为标签页并打开"
            onClick={() => void dockWindow(win.id, { activate: true })}
          >
            <Icon name="panel-top" size={14} />
          </button>
          <button
            type="button"
            className="floating-window-btn is-close"
            title="关闭浮窗"
            aria-label={`关闭浮窗 ${displayTitle}`}
            onClick={() => void closeWindow(win.id)}
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      </header>
      {dockOver && (
        <div className="floating-window-dock-banner" aria-live="polite">
          <Icon name="panel-top" size={14} />
          <span>松手收起到标签栏</span>
        </div>
      )}
      <div className="floating-window-body">
        {isHomepagePath(win.path) ? (
          <div className="empty-state">
            <WorkspaceLauncher key={win.path} viewId={viewId} />
          </div>
        ) : win.path === GRAPH_PATH ? (
          <GraphView navigationId={viewId} />
        ) : isWebViewerPath(win.path) ? (
          <WebViewerTab id={win.path} url={win.webUrl ?? ''} active={true} viewId={viewId} />
        ) : (
          <WorkspaceDocumentTab path={win.path} navigationId={viewId} tabId={viewId} active={true} />
        )}
      </div>
      {RESIZE_EDGES.map(edge => (
        <div
          key={edge}
          className={`floating-resize-handle is-${edge}`}
          data-resize-edge={edge}
          onPointerDown={startResize(edge)}
        />
      ))}
    </section>
  );
});

export default function FloatingLayer() {
  const windows = useStore(s => s.floatingWindows);
  const updateBounds = useStore(s => s.updateFloatingWindowBounds);
  const { viewId } = useActivePage();
  const isMobile = useIsMobile();
  const drag = useSyncExternalStore(subscribeFloatingDrag, getFloatingDragSnapshot);

  useEffect(() => {
    if (!windows.length) return;
    const clampAll = () => {
      const viewport = currentFloatingViewport();
      for (const win of useStore.getState().floatingWindows) {
        const clamped = clampFloatingBounds(win, viewport);
        if (clamped.x !== win.x || clamped.y !== win.y || clamped.width !== win.width || clamped.height !== win.height) {
          updateBounds(win.id, clamped);
        }
      }
    };
    clampAll();
    window.addEventListener('resize', clampAll);
    return () => window.removeEventListener('resize', clampAll);
  }, [windows.length, updateBounds]);

  const preview = drag.tabFloatPreview;
  if (!windows.length && !preview) return null;

  // Keep DOM order stable by ID so raising a window only updates z-index and never
  // detaches Electron <webview>, reloads sandboxed <iframe>, or resets scroll positions.
  const stackRank = new Map(windows.map((win, index) => [win.id, index + 1]));
  const ordered = [...windows].sort((a, b) => a.id.localeCompare(b.id));

  return (
    <div className="floating-layer" aria-label="浮窗工作区">
      {ordered.map(win => (
        <FloatingWindowCard
          key={win.id}
          win={win}
          zIndex={stackRank.get(win.id) ?? 1}
          focused={viewId === floatingViewId(win.id)}
          isMobile={isMobile}
        />
      ))}
      {preview && (
        <div
          className="floating-drop-preview"
          style={{
            left: preview.x,
            top: preview.y,
            width: preview.width,
            height: preview.height,
            zIndex: windows.length + 2,
          }}
        >
          <div className="floating-drop-preview-badge">
            <Icon name="sparkles" size={15} />
            <span>松手将「{preview.title.replace(/\.(md|markdown)$/i, '')}」转为浮窗</span>
          </div>
        </div>
      )}
    </div>
  );
}
