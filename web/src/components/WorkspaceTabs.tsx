import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useStore, toolbarOpenFor, GRAPH_PATH, isHomepagePath, isWebViewerPath, type ContextMenuItem, type Tab } from '../lib/store';
import { TAB_INSERT_DWELL_MS, TAB_TOUCH_LIFT_MS } from '../lib/tabDrag';
import { getFloatingDragSnapshot, subscribeFloatingDrag } from '../lib/floatingWindows';
import { useTabPointerDrag } from '../lib/useTabPointerDrag';
import { useIsMobile } from '../lib/useIsMobile';
import { useCurrentPdf } from '../lib/pdf/react';
import { useActivePage } from '../lib/useActivePage';
import { focusWorkspaceView } from '../lib/workspaceTarget';
import { canOpenWorkspaceContent } from '../lib/workspaceContent';
import { isTabMultiselect, openWorkspaceTabMenu } from '../lib/workspaceTabMenu';
import DocumentTabIndicator from './DocumentTabIndicator';
import Icon from './Icon';
import { centralTabUnits } from '../lib/workspaceTabs';
import { paneTabKey, tabKey } from '../lib/tabIdentity';
import { groupColorValue, groupDescription } from '../lib/tabGroups';
import { toggleTabSelection } from '../lib/tabMenu';

type Pane = 'main' | 'split';
/** One movable item of the tab bar: a tab, or a split group as a whole. */
const GROUP_PREFIX = '\u0000split-group:', END_KEY = '\u0000end';
interface DragSource { key: string; paths: string[]; path: string | null; title: string; width: number; group: boolean }
/** swap = quick drop (purple outline), insert = after hovering (gap with a ghost), pane = into a split pane. */
interface DropHint { key: string; mode: 'swap' | 'insert' | 'pane'; view?: Pane; path?: string }
type Hit = { key: string; view?: Pane; path?: string } | 'gap' | null;

export default function WorkspaceTabs() {
  const tabs = useStore((s) => s.tabs);
  const activePath = useStore(s => paneTabKey(s));
  const selectedTabs = useStore(s => s.selectedTabs);
  const openFile = (path: string) => useStore.getState().showTab(path);
  const closeTab = useStore((s) => s.closeTab);
  const openToSide = useStore((s) => s.openToSide);
  const notify = useStore(s => s.notify);
  const setMobileDrawer = useStore(s => s.setMobileDrawer);
  const toggleLeft = useStore((s) => s.toggleLeft);
  const toggleRight = useStore((s) => s.toggleRight);
  const leftOpen = useStore((s) => s.leftOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const mobileDrawer = useStore((s) => s.mobileDrawer);
  const openHomepage = () => useStore.getState().openHomepage('main');
  const { path: focusedPath, viewId } = useActivePage();
  const pdfToolbarOpen = useStore(s => toolbarOpenFor(s, viewId));
  const togglePdfToolbar = useStore((s) => s.togglePdfToolbar);
  const pdf = useCurrentPdf(focusedPath, viewId);
  const splitPath = useStore(s => paneTabKey(s, 'split'));
  const floatingTitle = useStore(s => viewId.startsWith('float:') ? s.floatingWindows.find(w => 'float:' + w.id === viewId)?.title : undefined);
  const focusedKey = viewId === 'split' ? splitPath : viewId === 'main' ? activePath : null;
  const focusedTitle = floatingTitle ?? tabs.find(tab => tabKey(tab) === focusedKey)?.title ?? focusedPath?.split('/').pop();
  useEffect(() => {
    const label = focusedTitle?.replace(/\.(md|markdown)$/i, '');
    document.title = label ? label + ' - Shale' : 'Shale';
  }, [focusedTitle]);
  const splitDirection = useStore((s) => s.splitDirection);
  const closeSplit = useStore((s) => s.closeSplit);
  const closePane = useStore((s) => s.closePane);
  const splitWithHomepage = useStore((s) => s.splitWithHomepage);
  const parkedSplits = useStore((s) => s.parkedSplits);
  const isMobile = useIsMobile();
  const scroll = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState<DragSource | null>(null);
  const [hint, setHintState] = useState<DropHint | null>(null);
  const [justDockedKey, setJustDockedKey] = useState<string | null>(null);
  const floatingDrag = useSyncExternalStore(subscribeFloatingDrag, getFloatingDragSnapshot);
  const source = useRef<DragSource | null>(null);
  const hintRef = useRef<DropHint | null>(null);
  const dwell = useRef<number>();
  const unitPaths = useRef(new Map<string, string[]>());
  const touch = useRef<{ armed: boolean; dragging: boolean; cleanup: () => void } | null>(null);
  const allowTouchMenu = useRef(false);
  const suppressClick = useRef(false);

  // Show the tab (restoring or focusing its split pane) before running a view command on it.
  const inTab = async (path: string, action: () => void) => {
    await selectTab(path);
    // Let the requested editor/graph mount before invoking its view command.
    window.requestAnimationFrame(() => {
      const s = useStore.getState();
      if (paneTabKey(s) === path || paneTabKey(s, 'split') === path) action();
    });
  };

  useEffect(() => {
    scroll.current?.querySelector('.tab-split-group:not(.is-parked), .tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activePath, tabs.length, splitPath]);

  useEffect(() => {
    let timer: number | undefined;
    const onDocked = (event: Event) => {
      const key = (event as CustomEvent<{ key?: string }>).detail?.key;
      if (!key) return;
      setJustDockedKey(key);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setJustDockedKey(prev => prev === key ? null : prev), 800);
      requestAnimationFrame(() => {
        scroll.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    };
    window.addEventListener('shale-tab-docked', onDocked);
    return () => { window.removeEventListener('shale-tab-docked', onDocked); window.clearTimeout(timer); };
  }, []);

  const selectTab = async (key: string) => {
    await useStore.getState().showTab(key);
    const s = useStore.getState();
    if (s.panes.split.path && (key === paneTabKey(s) || key === paneTabKey(s, 'split'))) {
      focusWorkspaceView(key === paneTabKey(s) ? 'main' : 'split');
    }
  };

  const openTabMenu = (event: React.MouseEvent<HTMLElement>, key: string, view?: Pane) => {
    event.preventDefault();
    event.stopPropagation();
    const path = tabs.find(tab => tabKey(tab) === key)?.path ?? key;
    const down = splitDirection === 'down';
    const layout: ContextMenuItem[] = view ? [
      { id: 'split:direction', label: down ? '改为左右分屏' : '改为上下分屏', icon: down ? 'columns' : 'rows',
        onClick: () => void openToSide(paneTabKey(useStore.getState(), 'split') ?? key, down ? 'right' : 'down') },
      { id: 'split:exit', label: '取消分屏', icon: 'layout-dashboard', onClick: () => void closeSplit() },
    ] : [
      { id: 'file:split-right', label: '向右分屏', icon: 'columns', onClick: () => void splitWithHomepage(key, 'right') },
      { id: 'file:split-down', label: '向下分屏', icon: 'rows', onClick: () => void splitWithHomepage(key, 'down') },
    ];
    const custom: ContextMenuItem[] = path === GRAPH_PATH ? [{
      id: 'tab:copy-screenshot', label: '复制截图', icon: 'camera', onClick: async () => {
        await selectTab(key);
        requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('wo-graph-screenshot')));
      },
    }] : [];
    openWorkspaceTabMenu(event, key, layout, custom, isMobile);
  };

  // ---------- Dragging tabs: one model for mouse (move to lift) and touch (hold, then drag) ----------
  // Over another tab a quick drop swaps the two; resting there opens a gap before it
  // (with a ghost of the dragged tab) and the drop inserts there. A split group moves
  // as one unit; dropping a tab on a visible group member puts it into that pane.
  const setHint = (next: DropHint | null) => {
    const prev = hintRef.current;
    if (prev?.key === next?.key && prev?.mode === next?.mode && prev?.view === next?.view && prev?.path === next?.path) return;
    hintRef.current = next; setHintState(next);
  };
  const clearDwell = () => { window.clearTimeout(dwell.current); dwell.current = undefined; };
  const sourceFor = (unit: HTMLElement, target: Element | null): DragSource | null => {
    const key = unit.dataset.tabUnit;
    if (!key) return null;
    const isGroup = key.startsWith(GROUP_PREFIX);
    const member = target?.closest<HTMLElement>('[data-tab-id]');
    const path = isGroup ? member?.dataset.tabId ?? null : key;
    const title = (member ?? unit).querySelector('.title')?.textContent ?? '';
    return { key, paths: unitPaths.current.get(key) ?? [key], path, title, width: unit.offsetWidth, group: isGroup };
  };
  const beginDrag = (next: DragSource) => {
    source.current = next;
    setDragging(next);
  };
  const endDrag = () => {
    clearDwell(); source.current = null;
    hintRef.current = null; setHintState(null); setDragging(null);
  };
  const hitTest = (element: Element | null): Hit => {
    if (!element || !scroll.current?.contains(element)) return null;
    if (element.closest('.tab-drop-gap')) return 'gap';
    if (element.closest('.tab-drop-end')) return { key: END_KEY };
    const unit = element.closest<HTMLElement>('[data-tab-unit]');
    if (!unit?.dataset.tabUnit) return null;
    const view = element.closest<HTMLElement>('[data-pane]')?.dataset.pane as Pane | undefined;
    return { key: unit.dataset.tabUnit, view, path: element.closest<HTMLElement>('[data-tab-id]')?.dataset.tabId };
  };
  const paneAccepts = (key: string | null) => {
    const path = tabs.find(tab => tabKey(tab) === key)?.path ?? key;
    return !!path && canOpenWorkspaceContent(path);
  };
  const track = (hit: Hit) => {
    const from = source.current;
    if (!from || hit === 'gap' || hit === null) return; // the gap and the 2px gutters keep the current hint
    const current = hintRef.current;
    if (hit.key === from.key) {
      // Inside its own visible split group a member can still swap the two panes.
      const own = from.path === paneTabKey(useStore.getState()) ? 'main' : 'split';
      clearDwell(); setHint(from.path && hit.path && from.path !== hit.path
        ? hit.view && hit.view !== own ? { key: hit.key, mode: 'pane', view: hit.view, path: hit.path }
          : { key: hit.key, mode: 'swap', path: hit.path } : null);
      return;
    }
    // Resting on the tab that opened the gap keeps the gap (it slid right under the pointer).
    if (current?.key === hit.key && (current.mode === 'insert' || (current.view === hit.view && current.path === hit.path))) return;
    clearDwell();
    if (hit.key === END_KEY) { setHint({ key: END_KEY, mode: 'insert' }); return; }
    const intoPane = hit.view && !from.group && paneAccepts(from.path);
    const hitGroup = hit.key.startsWith(GROUP_PREFIX);
    const sideReplacement = from.group || hitGroup ? from.group ? hit.path : from.path : null;
    const canSwap = from.path && hit.path && !(from.group && hitGroup) && (!sideReplacement || paneAccepts(sideReplacement));
    setHint(intoPane ? { key: hit.key, mode: 'pane', view: hit.view, path: hit.path }
      : canSwap ? { key: hit.key, mode: 'swap', path: hit.path } : null);
    dwell.current = window.setTimeout(() => {
      if (source.current === from) setHint({ key: hit.key, mode: 'insert' });
    }, TAB_INSERT_DWELL_MS);
  };
  const autoScroll = (x: number) => {
    const strip = scroll.current, box = strip?.getBoundingClientRect();
    if (!strip || !box) return;
    if (x < box.left + 28) strip.scrollLeft -= 12;
    else if (x > box.right - 28) strip.scrollLeft += 12;
  };
  const drop = () => {
    const from = source.current, at = hintRef.current;
    endDrag();
    if (!from || !at) return;
    const s = useStore.getState();
    if (at.mode === 'pane') { if (at.view && from.path) void s.replacePane(at.view, from.path).catch(error => notify(String(error))); }
    else if (at.mode === 'swap') { if (from.path && at.path) void s.swapTabs(from.path, at.path).catch(error => notify(String(error))); }
    else s.arrangeTabs(from.paths, at.key === END_KEY ? null : unitPaths.current.get(at.key) ?? [at.key], 'before');
  };
  const mouseDrag = useTabPointerDrag();
  useEffect(() => () => { clearDwell(); touch.current?.cleanup(); }, []);

  // Touch: hold to lift a tab, then drag; holding and releasing without moving opens its menu.
  // Moving before the lift scrolls the strip as before.
  const onUnitPointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (!event.isPrimary) return;
    touch.current?.cleanup();
    const unit = event.currentTarget, from = sourceFor(unit, event.target as Element);
    if (event.pointerType === 'mouse') {
      if (!from || isMobile || !scroll.current || (event.target as Element).closest('.close')) return;
      const path = tabs.find(tab => tabKey(tab) === from.path)?.path;
      mouseDrag(event, {
        strip: scroll.current,
        page: from.path && path ? { key: from.path, path, title: from.title } : null,
        start: () => beginDrag(from),
        hover: (element, x) => {
          if (!element) { clearDwell(); setHint(null); return; }
          track(hitTest(element));
          autoScroll(x);
        },
        finish: onStrip => onStrip ? drop() : endDrag(),
      });
      return;
    }
    const menuTarget = (event.target as Element).closest<HTMLElement>('.tab');
    if (!from || !menuTarget) return;
    const id = event.pointerId, start = { x: event.clientX, y: event.clientY };
    const move = (next: PointerEvent) => {
      if (next.pointerId !== id) return;
      const distance = Math.hypot(next.clientX - start.x, next.clientY - start.y);
      if (!state.armed) { if (distance > 8) state.cleanup(); return; }
      if (!state.dragging) { if (distance < 6) return; state.dragging = true; beginDrag(from); }
      track(hitTest(document.elementFromPoint(next.clientX, next.clientY)));
      autoScroll(next.clientX);
    };
    const up = (next: PointerEvent) => {
      if (next.pointerId !== id) return;
      const { armed, dragging: moved } = state;
      state.cleanup();
      if (moved) { suppressClick.current = true; drop(); }
      else if (armed) {
        suppressClick.current = true;
        allowTouchMenu.current = true;
        menuTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: next.clientX, clientY: next.clientY }));
        allowTouchMenu.current = false;
      }
      window.setTimeout(() => { suppressClick.current = false; }, 400);
    };
    const cancel = (next: PointerEvent) => {
      if (next.pointerId !== id) return;
      const moved = state.dragging;
      state.cleanup();
      if (moved) endDrag();
    };
    // While a tab is lifted the strip must not scroll under the finger.
    const blockScroll = (next: TouchEvent) => { if (state.armed && next.cancelable) next.preventDefault(); };
    const timer = window.setTimeout(() => {
      state.armed = true; unit.classList.add('is-lifted');
      try { navigator.vibrate?.(8); } catch { /* optional */ }
    }, TAB_TOUCH_LIFT_MS);
    const state = {
      armed: false, dragging: false,
      cleanup: () => {
        window.clearTimeout(timer); unit.classList.remove('is-lifted');
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('touchmove', blockScroll);
        if (touch.current === state) touch.current = null;
      },
    };
    touch.current = state;
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', blockScroll, { passive: false });
  };
  const unitDragProps = (key: string) => ({
    'data-tab-unit': key,
    onPointerDown: onUnitPointerDown,
  });

  const tabNode = (tab: Tab, view?: Pane, unitKey?: string) => {
    const key = tabKey(tab);
    const selected = view ? viewId === view : viewId === 'main' && activePath === key;
    const close = () => void (view ? closePane(view) : closeTab(key));
    const asUnit = unitKey !== undefined;
    return (
      <div key={view ? `${view}:${key}` : key} data-tab-path={tab.path} data-tab-id={key} data-tab-group={tab.groupColor} data-pane={view}
        {...(asUnit ? unitDragProps(unitKey) : {})}
        className={`tab${selected ? ' active is-focused' : ''}`
          + `${view && hint?.mode === 'pane' && hint.view === view ? ' is-drop-target' : ''}`
          + `${hint?.mode === 'swap' && hint.path === key ? ' is-drop-swap' : ''}`
          + `${asUnit && dragging?.key === unitKey ? ' is-drag-source' : ''}`
          + `${selectedTabs.includes(key) ? ' is-multiselected' : ''}`
          + `${floatingDrag.dockHover?.beforeKey === key ? ' is-float-drop-before' : ''}`
          + `${justDockedKey === key ? ' is-just-docked' : ''}`}
        style={{ ['--tab-group-color' as string]: groupColorValue(tab) }}
        role="tab" aria-selected={selected} aria-description={groupDescription(tabs, tab) || undefined} tabIndex={selected ? 0 : -1}
        onClick={event => { if (isTabMultiselect(event)) toggleTabSelection(key); else { useStore.getState().setSelectedTabs([]); void selectTab(key); } }}
        onContextMenu={(event) => {
          // A touch hold opens the menu on release instead, so the same hold can become a drag.
          if (touch.current && !allowTouchMenu.current) { event.preventDefault(); return; }
          openTabMenu(event, key, view);
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault(); void selectTab(key);
          } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            const index = Math.max(0, tabs.findIndex((item) => tabKey(item) === key));
            const next = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
              : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
            if (!next) return;
            scroll.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(tabKey(next))}"]`)?.focus();
            void selectTab(tabKey(next));
          }
        }}
        title={isWebViewerPath(tab.path) ? tab.webUrl || tab.title : tab.path}>
        {(tab.path === GRAPH_PATH || isHomepagePath(tab.path)) && <Icon name={tab.path === GRAPH_PATH ? 'graph' : 'home'} size={13} />}
        {isWebViewerPath(tab.path) && <Icon name="globe" size={13} />}
        <span className="title">{tab.title.replace(/\.(md|markdown)$/, '')}</span>
        <DocumentTabIndicator path={tab.path} />
        <button type="button" className="close" title="关闭标签页" aria-label={`关闭 ${tab.title}`}
          onClick={(event) => { event.stopPropagation(); close(); }}>
          <Icon name="x" size={13} />
        </button>
      </div>
    );
  };

  // Browser-style split group: the two visible pages read as one unit of equal tabs.
  const tabFor = (path: string): Tab => tabs.find(tab => tabKey(tab) === path)
    ?? { path, title: isHomepagePath(path) ? '主页' : path.split('/').pop() ?? path };
  const displayed = centralTabUnits(tabs, activePath, splitPath, splitDirection, parkedSplits);
  const splitGroup = (group: NonNullable<typeof displayed[number]['group']>, key: string) => (
    <div {...unitDragProps(key)}
      className={`tab-split-group${group.direction === 'down' ? ' is-down' : ''}${group.parked ? ' is-parked' : ''}`
        + `${dragging?.key === key ? ' is-drag-source' : ''}`}
      role="group" aria-label={group.direction === 'down' ? '上下分屏' : '左右分屏'}>
      <Icon name={group.direction === 'down' ? 'rows' : 'columns'} size={13} className="split-icon" />
      {tabNode(tabFor(group.main), group.parked ? undefined : 'main')}
      {tabNode(tabFor(group.side), group.parked ? undefined : 'split')}
    </div>
  );

  // Tab-bar units in display order; a split group sits at its main page's place.
  const units: { key: string; paths: string[]; node: () => ReactNode }[] = [];
  for (const { tab, id, group } of displayed) {
    if (!group) units.push({ key: id, paths: [id], node: () => tabNode(tab, undefined, id) });
    else {
      const key = GROUP_PREFIX + id;
      units.push({ key, paths: [group.main, group.side], node: () => splitGroup(group, key) });
    }
  }
  unitPaths.current = new Map(units.map((unit) => [unit.key, unit.paths]));
  // The gap that opens where the hovered tab will be pushed aside, holding a ghost of the dragged tab.
  const gap = dragging && <div className={`tab tab-drop-gap${dragging.group ? ' is-group' : ''}`} aria-hidden="true"
    style={{ ['--gap-width' as string]: `${dragging.width}px` }}>
    {dragging.group && <Icon name={displayed.find(unit => GROUP_PREFIX + unit.id === dragging.key)?.group?.direction === 'down' ? 'rows' : 'columns'} size={13} />}
    <span className="title">{dragging.title}</span>
  </div>;

  return (
    <header ref={barRef} className={`tab-bar${floatingDrag.dockHover ? ' is-floating-dock-target' : ''}`}>
      <button type="button" className="tab-new tab-ctl"
        title={isMobile ? "打开菜单" : "切换左侧边栏 (Ctrl/⌘\\)"}
        aria-label="折叠/展开左侧边栏" aria-expanded={isMobile ? mobileDrawer === 'left' : leftOpen}
        onClick={() => (isMobile ? setMobileDrawer(mobileDrawer === 'left' ? null : 'left') : toggleLeft())}>
        <Icon name={isMobile ? 'menu' : 'panel-left'} size={16} />
      </button>
      <div className={`tab-scroll${dragging ? ' is-dragging' : ''}`} role="tablist" aria-label="已打开的文件" ref={scroll}
        onClickCapture={(event) => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }}>
        {units.map((unit) => <Fragment key={unit.key}>
          {hint?.mode === 'insert' && hint.key === unit.key && gap}
          {unit.node()}
        </Fragment>)}
        {floatingDrag.dockHover && floatingDrag.dockHover.beforeKey === null && (
          <div className="tab-float-drop-end" aria-hidden="true" />
        )}
        {dragging && <>
          {hint?.mode === 'insert' && hint.key === END_KEY && gap}
          <div className="tab-drop-end" aria-hidden="true" />
        </>}
      </div>
      <button type="button" className="tab-new tab-ctl tab-add" title="主页" aria-label="新建中央标签页"
        onClick={() => void openHomepage().catch(error => notify(String(error)))}>
        <Icon name="plus" size={16} />
      </button>
      <div className="titlebar-drag-space" />
      <button type="button" className="tab-new tab-ctl tab-float-agent" title="新建 Agent 浮窗" aria-label="新建 Agent 浮窗"
        onClick={() => void useStore.getState().openFloatingAgent().catch(error => notify(String(error)))}>
        <Icon name="sparkles" size={15} />
      </button>
      {pdf && <button type="button" className={`tab-new tab-ctl pdf-toolbar-toggle${pdfToolbarOpen ? ' is-active' : ''}`}
        title={`显示/隐藏 ${pdf.label} 工具栏`} aria-label={`显示/隐藏 ${pdf.label} 工具栏`} aria-expanded={pdfToolbarOpen}
        onClick={() => togglePdfToolbar(viewId)}>
        <Icon name="panel-top" size={16} />
      </button>}
      <button type="button" className="tab-new tab-ctl" title="折叠/展开右侧边栏"
        aria-label="折叠/展开右侧边栏" aria-expanded={isMobile ? mobileDrawer === 'right' : rightOpen}
        onClick={() => (isMobile ? setMobileDrawer(mobileDrawer === 'right' ? null : 'right') : toggleRight())}>
        <Icon name="panel-right" size={16} />
      </button>
    </header>
  );
}
