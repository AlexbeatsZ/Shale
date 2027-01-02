import type { NativeCommand } from './commands';
import { useStore, viewKey } from './store';
import { exportMarkdownToPdf } from './exportPdf';
import { requestHotkeySettings } from './search';
import { currentPdf, pdfFilterCommand } from './pdf/commands';
import { contentReferenceCommands } from './contentReferenceCommands';
import { addCurrentMcpContext } from './review/client';
import { openWebViewer } from './openWebViewer';
import { hasWebViewer } from './platform';
import { userscriptBridge } from './userscripts/client';
import { userscriptCommands } from './userscripts/commands';
import { centralTabUnits, tabStrip, tabStripFor } from './workspaceTabs';
import { isPaneId, otherPane } from './workspacePane';
import { currentWorkspaceTarget, focusAdjacentWorkspaceView, focusWorkspaceGuest, visibleWorkspacePane } from './workspaceTarget';
import { paneTabKey } from './tabIdentity';
import { deleteWorkspaceFile } from './workspaceFileActions';
import { capturePin } from './agentPins';
import { floatingIdFromView, isFloatingViewId } from './floatingWindows';

// A retained guest can move to the opposite pane without blurring. Transfer
// keyboard ownership only for the latest explicit switch, after React commits.
let pendingSwitch: AbortController | undefined;
async function switchTab(navigate: () => unknown) {
  pendingSwitch?.abort();
  const controller = pendingSwitch = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  const initial = useStore.getState(), from = viewKey(initial, initial.currentViewId());
  document.addEventListener('pointerdown', cancel, { capture: true, signal });
  document.addEventListener('focusin', cancel, { capture: true, signal });
  window.addEventListener('blur', cancel, { signal });
  try {
    await navigate();
    const state = useStore.getState(), id = state.currentViewId(), key = viewKey(state, id);
    if (signal.aborted || !key || key === from) return;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const latest = useStore.getState();
    if (signal.aborted || latest.currentViewId() !== id || viewKey(latest, id) !== key) return;
    const pane = visibleWorkspacePane(id);
    if (!pane) return;
    const web = pane.querySelector<HTMLElement>('webview');
    if (web) focusWorkspaceGuest(id, pane, web);
    else if (pane.querySelector('[data-mode="reading"]')) {
      const history = pane.querySelector<HTMLElement>('.agent-log[tabindex]:has(.agent-md)');
      (history ?? pane).focus({ preventScroll: true });
    }
  } finally { cancel(); }
}

const activePath = () => useStore.getState().currentPath();
function tabTargets() {
  const state = useStore.getState(), viewId = state.currentViewId(), key = viewKey(state, viewId);
  // Tab navigation is reserved for the central workspace. Sidebar tabs have
  // their own rails and must not be changed by the central next/previous
  // commands. A visible or parked split is one displayed tab unit.
  if (!isPaneId(viewId)) return { length: 0, index: -1, select: (_index: number) => undefined };
  const center = tabStrip(state, 'center');
  const groups = [
    ...(state.panes.main.path && state.panes.split.path ? [{ main: paneTabKey(state, 'main')!, side: paneTabKey(state, 'split')! }] : []),
    ...state.parkedSplits.map(group => ({ main: group.mainId, side: group.sideId })),
  ];
  const groupByMember = new Map<string, { main: string; side: string }>();
  for (const group of groups) { groupByMember.set(group.main, group); groupByMember.set(group.side, group); }
  const strip: { key: string; path: string | null }[] = [], seen = new Set<string>();
  for (const entry of center) {
    const group = groupByMember.get(entry.key);
    if (group) {
      const unit = group.main + '\0' + group.side;
      if (seen.has(unit)) continue;
      seen.add(unit);
      strip.push({ key: group.main, path: center.find(item => item.key === group.main)?.path ?? entry.path });
    } else strip.push({ key: entry.key, path: entry.path });
  }
  const currentUnit = groups.find(group => group.main === key || group.side === key)?.main ?? key;
  return { length: strip.length, index: strip.findIndex(entry => entry.key === currentUnit), select: (index: number) => {
    const entry = strip.at(index);
    if (!entry) return;
    if (!isPaneId(viewId) || !state.panes.split.path || paneTabKey(state, otherPane(viewId)) === entry.key) return switchTab(() => state.showTab(entry.key));
    const path = entry.path;
    if (path) return switchTab(() => state.openFile(path, true, viewId, { tabId: entry.key }));
  } };
}
function moveCentralTab(direction: -1 | 1) {
  const state = useStore.getState(), main = paneTabKey(state);
  const units = centralTabUnits(state.tabs, main, paneTabKey(state, 'split'), state.splitDirection, state.parkedSplits);
  const index = units.findIndex(unit => unit.id === main);
  if (index < 0 || units.length < 2) return;
  const target = units[(index + direction + units.length) % units.length];
  return switchTab(() => state.showTab(target.id));
}

const selectTab = (index: number) => tabTargets().select(index);
function moveTab(direction: number) { const tabs = tabTargets(); if (tabs.length) return tabs.select((tabs.index + direction + tabs.length) % tabs.length); }

export const nativeWorkspaceCommands: NativeCommand[] = [
  pdfFilterCommand,
  ...contentReferenceCommands,
  { id: 'vault-switch', title: '切换仓库', run: () => {
    useStore.getState().setSettings(true);
    window.dispatchEvent(new Event('vault-settings-open'));
  } },
  { id: 'new-tab', title: '新建标签页', hotkeys: [{ modifiers: ['Ctrl', 'Shift'], key: 'N' }], run: () => useStore.getState().openHomepage() },
  { id: 'agent:new-floating', title: '新建对话浮窗', run: () => {
    void useStore.getState().openFloatingAgent().catch(error => useStore.getState().notify(String(error)));
  } },
  { id: 'agent:ask-floating', title: '在浮窗中问 Agent', run: () => {
    const pin = capturePin();
    const folder = pin?.agentId ? pin.path.split('/').slice(0, -1).join('/') : undefined;
    void useStore.getState().openFloatingAgent({
      dir: folder,
      pin: pin && (pin.selection || pin.kind === 'board') && pin.text.trim() ? pin : undefined,
    }).catch(error => useStore.getState().notify(String(error)));
  } },
  { id: 'workspace:float-tab', title: '将当前标签页转为浮窗', run: () => {
    const state = useStore.getState(), viewId = state.currentViewId();
    if (isFloatingViewId(viewId)) return;
    const key = viewKey(state, viewId);
    if (key) void state.floatTab(key).catch(error => state.notify(String(error)));
  } },
  { id: 'workspace:dock-floating', title: '将当前浮窗收起到标签栏', run: () => {
    const state = useStore.getState(), viewId = state.currentViewId();
    if (isFloatingViewId(viewId)) void state.dockFloatingWindow(floatingIdFromView(viewId), { activate: false });
  } },
  { id: 'workspace:dock-floating-open', title: '将当前浮窗转为标签页并打开', run: () => {
    const state = useStore.getState(), viewId = state.currentViewId();
    if (isFloatingViewId(viewId)) void state.dockFloatingWindow(floatingIdFromView(viewId), { activate: true });
  } },
  ...(hasWebViewer() ? [{ id: 'webviewer:open', title: '打开网页浏览器', run: () => openWebViewer() }] : []),
  ...(userscriptBridge() ? userscriptCommands : []),
  { id: 'workspace:close', title: '关闭当前标签页', hotkeys: [{ modifiers: ['Ctrl'], key: 'W' }], run: () => {
    const state = useStore.getState(), viewId = state.currentViewId();
    return isPaneId(viewId) ? state.closePane(viewId) : state.closeTab(viewId);
  } },
  { id: 'workspace:central-tab-left', title: '中央主区域：切换到左侧标签页', hotkeyScope: 'workspace', run: () => moveCentralTab(-1) },
  { id: 'workspace:central-tab-right', title: '中央主区域：切换到右侧标签页', hotkeyScope: 'workspace', run: () => moveCentralTab(1) },
  { id: 'workspace:next-tab', title: '转到下一个标签页', run: () => moveTab(1) },
  { id: 'workspace:previous-tab', title: '转到上一个标签页', run: () => moveTab(-1) },
  { id: 'workspace:swap-group-previous', title: '显示分组内上一个标签页', hotkeyScope: 'workspace', run: () => switchTab(() => useStore.getState().swapGroupedTab(-1)) },
  { id: 'workspace:swap-group-next', title: '显示分组内下一个标签页', hotkeyScope: 'workspace', run: () => switchTab(() => useStore.getState().swapGroupedTab(1)) },
  { id: 'workspace:goto-last-tab', title: '转到最后一个标签页', run: () => selectTab(-1) },
  ...Array.from({ length: 8 }, (_, index) => ({ id: `workspace:goto-tab-${index + 1}`, title: `转到标签页 #${index + 1}`, run: () => selectTab(index) })),
  { id: 'split-down', title: '向下分屏', run: () => useStore.getState().splitWithHomepage(null, 'down') },
  { id: 'app:go-back', title: '返回', run: () => useStore.getState().goBack() },
  { id: 'app:go-forward', title: '前进', run: () => useStore.getState().goForward() },
  { id: 'app:toggle-left-sidebar', title: '显示或隐藏左侧栏', hotkeys: [{ modifiers: ['Ctrl'], key: '\\' }], run: () => useStore.getState().toggleLeft() },
  { id: 'app:toggle-right-sidebar', title: '显示或隐藏右侧栏', run: () => useStore.getState().toggleRight() },
  { id: 'pdf:toggle-toolbar', title: '显示或隐藏 PDF 工具栏', available: () => !!currentPdf(), run: () => useStore.getState().togglePdfToolbar() },
  { id: 'file-explorer', title: '打开文件列表', run: () => useStore.getState().setLeftPanel('files') },
  { id: 'tags', title: '打开标签面板', run: () => useStore.getState().setRightPanel('tags') },
  { id: 'outline', title: '打开大纲', run: () => useStore.getState().setRightPanel('outline') },
  { id: 'variables', title: '打开变量表', run: () => useStore.getState().setRightPanel('variables') },
  { id: 'backlinks', title: '打开反向链接', run: () => useStore.getState().setRightPanel('backlinks') },
  { id: 'outgoing', title: '打开出链面板', run: () => useStore.getState().setRightPanel('outgoing') },
  { id: 'mcp:open-panel', title: '打开 MCP 面板', run: () => useStore.getState().setRightPanel('mcp') },
  { id: 'mcp:add-context', title: '添加选中内容或当前页面到 MCP 上下文', hotkeys: [{ modifiers: ['Ctrl', 'Shift'], key: 'M' }], run: () => addCurrentMcpContext() },
  { id: 'editor:focus-right', title: '聚焦右侧窗格', run: () => focusAdjacentWorkspaceView(1) },
  { id: 'editor:focus-left', title: '聚焦左侧窗格', run: () => focusAdjacentWorkspaceView(-1) },
  { id: 'workspace:edit-file-title', title: '重命名当前文件', run: () => { const path = activePath(); if (path) { useStore.getState().revealInTree(path); useStore.getState().setRenamingPath(path); } } },
  { id: 'workspace:delete-file', title: '删除当前笔记', available: context => /\.(?:md|markdown|board)$/i.test(context.path), run: async () => {
    const { path } = currentWorkspaceTarget(); if (path && /\.(?:md|markdown|board)$/i.test(path)) await deleteWorkspaceFile(path);
  } },
  { id: 'workspace:export-pdf', title: '导出当前文档为 PDF…', available: context => /\.(?:md|markdown|board)$/i.test(context.path), run: async () => {
    const { path } = currentWorkspaceTarget();
    if (!path || !/\.(?:md|markdown|board)$/i.test(path)) {
      useStore.getState().notify('请先打开要导出的笔记、白板或学习对话');
      return;
    }
    try { await exportMarkdownToPdf(path); }
    catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) useStore.getState().notify(String(error));
    }
  } },
  { id: 'hotkeys', title: '打开快捷键设置', run: () => { useStore.getState().setSettings(true); requestHotkeySettings(); } },
];
