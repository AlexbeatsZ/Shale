import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type RefObject } from 'react';
import { useStore, GRAPH_PATH, isHomepagePath, isWebViewerPath } from '../lib/store';
import { paneTabKey, tabKey } from '../lib/tabIdentity';
import { activateNavigation } from '../lib/activeEditor';
import { canOpenWorkspaceContent, workspaceContent } from '../lib/workspaceContent';
import { TAB_DRAG_TYPE, tabDrag, sidebarDrag, draggedSidebarKey, paneDropTarget } from '../lib/tabDrag';
import { currentFloatingViewport, isFloatModifier, placeNewFloatingWindow, setTabFloatPreview } from '../lib/floatingWindows';
import { isMacOS } from '../lib/platform';
import GraphView from './GraphView';
import Icon from './Icon';
import StatusBar from './StatusBar';
import WorkspaceLauncher from './WorkspaceLauncher';
import WebViewerTab from './WebViewerTab';
import { WorkspaceDocumentTab } from './WorkspaceFile';
import { EditorView } from '@codemirror/view';
import { insertImageFiles } from '../lib/attachmentImages';
import { applySplitRatio, clampSplitRatio, loadSplitRatio, notifySplitLayout, saveSplitRatio } from '../lib/splitLayout';
import { useResizeDrag } from '../lib/useResizeDrag';

/** The 1px boundary between split pages: drag resizes them, a double click or
 *  double tap swaps the two pages, arrows/Enter do the same from the keyboard. */
function PaneDivider({ down }: { down: boolean }) {
  const drag = useResizeDrag();
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const swap = () => {
    const s = useStore.getState();
    if (s.panes.split.path) void s.replacePane('main', paneTabKey(s, 'split')!).catch(error => s.notify(String(error)));
  };
  const area = (element: HTMLElement) => element.parentElement as HTMLElement;
  const ratioAt = (element: HTMLElement, x: number, y: number) => {
    const box = area(element).getBoundingClientRect();
    return clampSplitRatio(down ? (y - box.top) / box.height : (x - box.left) / box.width);
  };
  return <div className="pane-divider" role="separator" aria-orientation={down ? 'horizontal' : 'vertical'}
    aria-label="调整分屏比例；双击交换两侧页面" title="拖动调整分屏比例，双击交换两侧页面" tabIndex={0}
    onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); swap(); return; }
      const step = { ArrowLeft: -0.02, ArrowUp: -0.02, ArrowRight: 0.02, ArrowDown: 0.02 }[event.key];
      if (step === undefined || (down ? !/Up|Down/.test(event.key) : !/Left|Right/.test(event.key))) return;
      event.preventDefault();
      const ratio = clampSplitRatio(loadSplitRatio() + step);
      applySplitRatio(area(event.currentTarget), ratio); saveSplitRatio(ratio);
    }}
    onPointerDown={event => {
      const element = event.currentTarget;
      let ratio = loadSplitRatio();
      drag.start(event, {
        axis: down ? 'row' : 'col', activeClass: 'is-dragging', threshold: 4,
        onMove: next => {
          ratio = ratioAt(element, next.clientX, next.clientY);
          applySplitRatio(area(element), ratio);
        },
        onEnd: (end, moved) => {
          if (moved) { saveSplitRatio(ratio); lastTap.current = null; return; }
          if (end?.type !== 'pointerup') { lastTap.current = null; return; }
          // One double-tap/double-click detector for mouse, pen and touch.
          const tap = lastTap.current, now = performance.now();
          if (tap && now - tap.time < 350 && Math.hypot(end.clientX - tap.x, end.clientY - tap.y) < 24) { lastTap.current = null; swap(); }
          else lastTap.current = { time: now, x: end.clientX, y: end.clientY };
        },
      });
    }} />;
}

type PaneId = 'main' | 'split';

/** Drops of dragged tabs or files within this window do not fade the page they land on. */
const DROP_SETTLE_MS = 400;
const PANE_SWITCH_ANIMATION = 'pane-switch-fade';

/** Fades the incoming page in when a pane shows another tab. Opacity only, so
 *  editors and MathJax keep measuring real geometry; nothing remounts. Skipped
 *  on first mount or restore, right after a drag-and-drop and for web pages (guest views). */
function usePaneSwitchFade(host: RefObject<HTMLElement>, view: PaneId, key: string | null, lastDrop: MutableRefObject<number>) {
  const previous = useRef(key);
  useLayoutEffect(() => {
    if (previous.current === key) return;
    const had = previous.current;
    previous.current = key;
    // null -> key is the restored layout or a newly opened split, not a switch.
    if (had === null || key === null || performance.now() - lastDrop.current < DROP_SETTLE_MS) return;
    const page = host.current?.querySelector<HTMLElement>(`:scope > .editor-area > [data-view-id="${view}"]`);
    if (!page || page.classList.contains('webviewer-pane') || page.querySelector('.cm-editor, .agent-page')) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    for (const running of page.getAnimations()) if (running.id === PANE_SWITCH_ANIMATION) running.cancel();
    const tokens = getComputedStyle(document.documentElement);
    const duration = tokens.getPropertyValue('--md-sys-motion-duration-short4').trim();
    const ms = Number.parseFloat(duration) * (duration.endsWith('ms') ? 1 : 1000);
    page.animate([{ opacity: .92 }, { opacity: 1 }], {
      id: PANE_SWITCH_ANIMATION,
      duration: Math.min(Number.isFinite(ms) ? ms : 80, 80),
      easing: tokens.getPropertyValue('--md-sys-motion-easing-standard').trim() || 'cubic-bezier(.2, 0, 0, 1)',
    });
  }, [host, view, key, lastDrop]);
}

function WorkspacePane({ path, navigationId, tabId, active = true }: { path: string; navigationId: PaneId; tabId?: string; active?: boolean }) {
  const close = useStore((state) => state.closePane);
  const hidden = active === false;
  return <div className={`pane${hidden ? '' : ` ${navigationId}-pane`}`} data-view-id={hidden ? undefined : navigationId} hidden={hidden} tabIndex={-1}
    onPointerDownCapture={() => activateNavigation(navigationId)} onFocusCapture={() => activateNavigation(navigationId)}>
    <button className="tool-btn pane-close" onClick={() => void close(navigationId)} title={isHomepagePath(path) && navigationId === 'split' ? '关闭分屏' : '关闭标签页'}>
      <Icon name="x" size={16} />
    </button>
    {isHomepagePath(path) ? <div className="empty-state"><WorkspaceLauncher key={path} viewId={navigationId} /></div>
      : path === GRAPH_PATH ? <GraphView navigationId={navigationId} />
      : <WorkspaceDocumentTab path={path} navigationId={navigationId} tabId={tabId} active={active} />}
  </div>;
}

const WorkspaceNote = memo(function WorkspaceNote({ path, pane, tabId }: { path: string; pane?: PaneId; tabId: string }) {
  const lastPane = useRef<PaneId>();
  if (pane) lastPane.current = pane;
  return lastPane.current && <WorkspacePane path={path} navigationId={lastPane.current} tabId={tabId} active={!!pane} />;
});

export default function Workspace() {
  const activePath = useStore((s) => s.panes.main.path);
  const splitPath = useStore((s) => s.panes.split.path);

  const splitDirection = useStore((s) => s.splitDirection);
  const tree = useStore((s) => s.tree);
  const tabs = useStore((s) => s.tabs);
  const mainKey = useStore((s) => paneTabKey(s));
  const splitKey = useStore((s) => paneTabKey(s, 'split'));
  const notes = useMemo(() => tabs.filter(tab => workspaceContent(tree, tab.path) === 'text').sort((a, b) => tabKey(a).localeCompare(tabKey(b))), [tabs, tree]);
  const mainNote = notes.find(tab => tabKey(tab) === mainKey);
  const splitNote = splitKey !== mainKey && notes.find(tab => tabKey(tab) === splitKey);
  const activeIsHome = isHomepagePath(activePath);
  const workspace = useRef<HTMLDivElement>(null);
  const lastDrop = useRef(0);
  usePaneSwitchFade(workspace, 'main', mainKey, lastDrop);
  usePaneSwitchFade(workspace, 'split', splitKey, lastDrop);
  const ratio = loadSplitRatio();
  const splitTracks = { '--split-main': `${ratio}fr`, '--split-side': `${1 - ratio}fr` } as CSSProperties;
  useLayoutEffect(notifySplitLayout, [splitPath, splitDirection, activePath, ratio]);
  const [drop, setDrop] = useState<{ view: 'main' | 'split' | 'right' | 'down'; left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    // Drags started inside Shale must reach pane drop targets above a web page guest.
    const start = () => document.body.classList.add('is-app-dragging');
    const clear = () => {
      lastDrop.current = performance.now();
      setDrop(null);
      setTabFloatPreview(null);
      document.body.classList.remove('is-app-dragging');
    };
    const previewFromNative = (e: DragEvent) => {
      const data = e.dataTransfer;
      if (!data) return null;
      const isTab = data.types.includes(TAB_DRAG_TYPE);
      const sidebar = draggedSidebarKey(data);
      if (!isTab && !sidebar) return null;
      const floatActive = isFloatModifier(e);
      if (isTab) tabDrag.float = floatActive;
      if (sidebar) sidebarDrag.float = floatActive;
      if (!floatActive) return null;
      const key = sidebar ?? tabDrag.path;
      if (!key) return null;
      const state = useStore.getState();
      const path = sidebar
        ? state.rightTabs.find(tab => 'sidebar:' + tab.id === sidebar)?.state.file ?? sidebar
        : state.tabs.find(tab => tabKey(tab) === key)?.path ?? key;
      if (!canOpenWorkspaceContent(path)) return null;
      const title = sidebar ? sidebarDrag.title : tabDrag.title || path.split('/').pop() || path;
      return { key, path, title };
    };
    const onWindowDragOver = (e: DragEvent) => {
      if (e.target instanceof Element && e.target.closest('.tab-scroll, .editor-area')) return;
      const info = previewFromNative(e);
      if (!info) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = isMacOS() ? 'move' : 'copy';
      const state = useStore.getState();
      const bounds = placeNewFloatingWindow(
        state.floatingWindows,
        currentFloatingViewport(),
        { x: e.clientX, y: e.clientY },
        state.rememberedFloatBounds[info.key] ?? state.rememberedFloatBounds[info.path],
      );
      setDrop(null);
      setTabFloatPreview({ key: info.key, title: info.title, ...bounds });
    };
    const onWindowDrop = (e: DragEvent) => {
      if (e.target instanceof Element && e.target.closest('.tab-scroll, .editor-area')) return;
      const info = previewFromNative(e);
      if (!info) return;
      e.preventDefault();
      e.stopPropagation();
      tabDrag.path = null; tabDrag.title = ''; tabDrag.float = false;
      sidebarDrag.key = null; sidebarDrag.title = ''; sidebarDrag.float = false;
      setTabFloatPreview(null);
      setDrop(null);
      void useStore.getState().floatTab(info.key, { anchor: { x: e.clientX, y: e.clientY } });
    };
    window.addEventListener('dragstart', start, true);
    window.addEventListener('dragend', clear, true);
    window.addEventListener('drop', clear, true);
    window.addEventListener('dragover', onWindowDragOver, true);
    window.addEventListener('drop', onWindowDrop, true);
    return () => {
      window.removeEventListener('dragstart', start, true);
      window.removeEventListener('dragend', clear, true);
      window.removeEventListener('drop', clear, true);
      window.removeEventListener('dragover', onWindowDragOver, true);
      window.removeEventListener('drop', onWindowDrop, true);
      setTabFloatPreview(null);
      document.body.classList.remove('is-app-dragging');
    };
  }, []);

  const floatPreviewFor = (e: React.DragEvent) => {
    const sidebar = draggedSidebarKey(e.dataTransfer);
    const key = sidebar ?? (e.dataTransfer.types.includes(TAB_DRAG_TYPE) ? tabDrag.path : null);
    if (!key) return null;
    const state = useStore.getState();
    const path = sidebar
      ? state.rightTabs.find(tab => 'sidebar:' + tab.id === sidebar)?.state.file ?? sidebar
      : state.tabs.find(tab => tabKey(tab) === key)?.path ?? key;
    if (!canOpenWorkspaceContent(path)) return null;
    const title = sidebar ? sidebarDrag.title : tabDrag.title || path.split('/').pop() || path;
    const bounds = placeNewFloatingWindow(
      state.floatingWindows,
      currentFloatingViewport(),
      { x: e.clientX, y: e.clientY },
      state.rememberedFloatBounds[key] ?? state.rememberedFloatBounds[path],
    );
    return { key, title, ...bounds };
  };

  // A dragged tab replaces the pane under the pointer; without a split, the far
  // half of the editor opens it side by side (right) or below (down).
  const dropTarget = (e: React.DragEvent) => {
    const host = workspace.current, area = host?.querySelector<HTMLElement>(':scope > .editor-area'), path = draggedSidebarKey(e.dataTransfer) ?? tabDrag.path;
    if (!host || !area || !path) return null;
    const origin = host.getBoundingClientRect(), box = area.getBoundingClientRect();
    const file = useStore.getState().tabs.find(tab => (tab.id ?? tab.path) === path)?.path ?? path;
    if (!canOpenWorkspaceContent(file)) return null;
    const at = (view: 'main' | 'split' | 'right' | 'down', r: { left: number; top: number; width: number; height: number }) =>
      ({ view, left: r.left - origin.left, top: r.top - origin.top, width: r.width, height: r.height });
    const view = paneDropTarget(e.target as Element, box, e.clientX, e.clientY, !!splitPath);
    if (splitPath && (view === 'main' || view === 'split')) {
      const element = area.querySelector<HTMLElement>(`:scope > [data-view-id="${view}"]`);
      return element ? at(view, element.getBoundingClientRect()) : null;
    }
    if (view === 'right') return at('right', { left: box.left + box.width / 2, top: box.top, width: box.width / 2, height: box.height });
    if (view === 'down') return at('down', { left: box.left, top: box.top + box.height / 2, width: box.width, height: box.height / 2 });
    return at('main', box);
  };
  const onTabDragOver = (e: React.DragEvent) => {
    const isTab = e.dataTransfer.types.includes(TAB_DRAG_TYPE);
    const sidebar = draggedSidebarKey(e.dataTransfer);
    if (!isTab && !sidebar) return;
    // Capture before CodeMirror so a tab never drops as text into the note.
    e.preventDefault(); e.stopPropagation();
    const floatActive = isFloatModifier(e);
    if (isTab) tabDrag.float = floatActive;
    if (sidebar) sidebarDrag.float = floatActive;
    if (floatActive) {
      e.dataTransfer.dropEffect = isMacOS() ? 'move' : 'copy';
      setDrop(null);
      setTabFloatPreview(floatPreviewFor(e));
      return;
    }
    setTabFloatPreview(null);
    e.dataTransfer.dropEffect = 'move';
    const next = dropTarget(e);
    setDrop(prev => prev && next && (Object.keys(next) as (keyof typeof next)[]).every(key => prev[key] === next[key]) ? prev : next);
  };
  const onTabDrop = (e: React.DragEvent) => {
    const isTab = e.dataTransfer.types.includes(TAB_DRAG_TYPE);
    const sidebar = draggedSidebarKey(e.dataTransfer);
    if (!isTab && !sidebar) return;
    e.preventDefault(); e.stopPropagation();
    const floatActive = isFloatModifier(e);
    if (isTab) tabDrag.float = floatActive;
    if (sidebar) sidebarDrag.float = floatActive;
    setTabFloatPreview(null);
    if (floatActive) {
      setDrop(null);
      const key = sidebar ?? tabDrag.path;
      if (key) {
        tabDrag.path = null; tabDrag.title = ''; tabDrag.float = false;
        sidebarDrag.key = null; sidebarDrag.title = ''; sidebarDrag.float = false;
        void useStore.getState().floatTab(key, { anchor: { x: e.clientX, y: e.clientY } });
      }
      return;
    }
    const target = dropTarget(e), path = tabDrag.path;
    setDrop(null);
    if (!target) return;
    const s = useStore.getState();
    if (sidebar) { void s.moveSidebarToCenter(sidebar, target.view); return; }
    if (!path) return;
    if (target.view === 'right' || target.view === 'down') void s.openToSide(path, target.view);
    else if (s.panes.split.path) void s.replacePane(target.view, path);
    else if (paneTabKey(s) !== path) void s.showTab(path);
  };

  // Paste uses each MarkdownView's clipboard handler, including sidebar embeds.
  const onDrop = (e: React.DragEvent) => {
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      if ((e.target as Element).closest('[data-mode="reading"]')) return;
      const editor = (e.target as Element).closest<HTMLElement>('.cm-editor');
      const view = editor && EditorView.findFromDOM(editor);
      if (view) void insertImageFiles(view, Array.from(e.dataTransfer.files), false,
        view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? undefined);
    }
  };
  return (
    <div className="workspace" ref={workspace} onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
      <div className={`editor-area${splitPath ? ' is-split' : ''}${splitDirection === 'down' ? ' split-down' : ''}`}
        style={splitTracks} onDragOverCapture={onTabDragOver} onDropCapture={onTabDrop}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null); }}>
        {(!activePath || activeIsHome) && (
          <div className="empty-state" data-view-id="main" tabIndex={-1} onPointerDownCapture={() => activateNavigation('main')} onFocusCapture={() => activateNavigation('main')}>
            <WorkspaceLauncher key={activePath} />
          </div>
        )}
        {activePath && !activeIsHome && !isWebViewerPath(activePath) && !mainNote && (
          <WorkspacePane path={activePath} navigationId="main" tabId={mainKey ?? undefined} />
        )}
        {splitPath && <PaneDivider down={splitDirection === 'down'} />}
        {/* Electron detaches a guest when React reorders its DOM ancestor. Keep
            hosts in identity order; CSS places the visible main/split panes. */}
        {tabs.filter(tab => isWebViewerPath(tab.path)).sort((a, b) => a.path.localeCompare(b.path)).map(tab => {
          const pane = tab.path === activePath ? 'main' : tab.path === splitPath ? 'split' : undefined;
          return <div key={tab.path} className={`pane webviewer-pane${pane ? ' ' + pane + '-pane' : ''}`} data-view-id={pane} hidden={!pane} tabIndex={-1}>
            <WebViewerTab id={tab.path} url={tab.webUrl ?? ''} active={!!pane} />
          </div>;
        })}
        {splitPath && !isWebViewerPath(splitPath) && !splitNote && <WorkspacePane path={splitPath} navigationId="split" tabId={splitKey ?? undefined} />}
        {notes.map(tab => <WorkspaceNote key={tabKey(tab)} tabId={tabKey(tab)} path={tab.path} pane={tab === mainNote ? 'main' : tab === splitNote ? 'split' : undefined} />)}
      </div>
      {drop && <div className="pane-drop-indicator" style={{ left: drop.left, top: drop.top, width: drop.width, height: drop.height }} />}
      <StatusBar />
    </div>
  );
}
