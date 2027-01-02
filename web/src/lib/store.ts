import { initialPaper, restoreBoardPapers, type BoardPaper } from './boardPaper';
import { boardHeader, isBoard } from './board';
import { initialTasks, normalizeTaskName, refreshTaskPages, taskFiles } from './agentTasks';
import { agentPage, newAgentPage, taskName, taskFolder, parentFolder } from '@shale/markdown-core';
import { agentSession } from './agentTabs';
import { isBoardPin, pinError, type Pin } from './agentPins';
import { flushPendingSettings } from './settingsAutosave';
import { restorePdfDarkPreferences } from './pdf/preferences';
import { manualSave } from './writing/format';
import { create } from 'zustand';
import { api, ApiError, pendingMutations, vaultRequestIdentity, type TreeNode } from './api';
import { newFileFolder, newFilePath } from './filePlacement';
import { findNode, filePaths, patchFileStat, type FileStat } from './tree';
import { documents } from './documents';
import { publishVirtualDocuments } from './virtualDocuments';
import { isGlobalContentTarget, parseLinkTarget, parsePagedReference } from '@shale/markdown-core';
import { resolveContentLink } from './contentReferences';
import { navigateTo, captureLocation, cancelNavigation, type NavigationLocation, type NavigationRequest, type LinkIntent } from './fragmentNavigation';
import { sidebarTab, restoreSidebarTabs, sidebarFileType, type SidebarTab } from './sidebarTabs';
import { parseWebViewerUrl } from '../../../desktop/src/webViewerAddress';
import { hasWebViewer } from './platform';
import { getActiveEditor, activateNavigation, getActiveNavigationId } from './activeEditor';
import { contextOf } from './renderContext';
import type { MenuContext } from './configuredMenus/types';
import { TEXT_EXT_RE } from './media';
import { arrangeTabUnits } from './tabDrag';
import { paneTabKey, resolveTabKey, tabKey } from './tabIdentity';
import { removeFromStrip, sidebarFilePath, sidebarTabKey, tabSide, tabStrip, tabStripFor, type TabProperties } from './workspaceTabs';
import { claimPanes, emptyHistory, emptyPane, isPaneId, otherPane, paneIds, type NavigationHistory, type Pane, type PaneId, type ViewMode } from './workspacePane';
import { canOpenWorkspaceContent, GRAPH_PATH, isHomepagePath, isWebViewerPath, workspaceContent } from './workspaceContent';
export { GRAPH_PATH, isHomepagePath, isWebViewerPath } from './workspaceContent';
export type { ViewMode } from './workspacePane';
import { groupNeighbor, groupTabs, moveGroupMember, nextGroupOrder, restoreTabGrouping, visibleGroup, type TabGroupColor } from './tabGroups';
import { flushTabPositions, remapTabPosition, restoreTabPositions, sanitizeTabPosition, tabPositionsEqual, type TabReadingPosition } from './tabPositions';
import {
  clampFloatingBounds,
  currentFloatingViewport,
  floatingIdFromView,
  floatingViewId,
  isFloatingViewId,
  placeNewFloatingWindow,
  restoreFloatingWindows,
  type FloatingAnchor,
  type FloatingBounds,
  type FloatingWindow,
} from './floatingWindows';
export type { FloatingAnchor, FloatingBounds, FloatingWindow } from './floatingWindows';
const rightGenerations = new Map<string, number>();
let rightGeneration = 0;
const linkGenerations = new Map<string, number>();
const pendingAgentPaths = new Set<string>();

function newPath(base: string, title: string, extension = '.md') {
  const tree = useStore.getState().tree;
  const folder = base ? findNode(tree, base) : tree;
  const taken = new Set((folder?.children ?? []).map(file => file.name.toLowerCase()));
  for (let i = 0; ; i++) {
    const name = title + (i ? ' ' + i : '') + extension;
    const path = base ? base + '/' + name : name;
    if (!taken.has(name.toLowerCase()) && !pendingAgentPaths.has(path)
      && !documents.isOpen(path) && !documents.get(path)) return path;
  }
}

function hasChatView(s: AppState, path: string) {
  return s.tabs.some(tab => tab.path === path) || s.panes.split.path === path || s.panes.main.path === path
    || s.rightTabs.some(tab => tab.state.file === path) || s.floatingWindows.some(win => win.path === path);
}

async function openNewAgent<T>(base: string, pin: Pin | undefined, show: (path: string) => Promise<T>,
  current: () => boolean = () => true): Promise<T> {
  const get = useStore.getState;
  const check = () => {
    if (get().vaultSessionStale) throw Error('仓库已切换，请重新加载应用后再试。');
    if (!current()) throw Error('来源页面已改变，请重新选择。');
  };
  const host = window.shaleDesktop?.agent;
  let effort = '';
  try {
    if (host) effort = (await host.access(await vaultRequestIdentity())).defaultEffort;
  } catch { /* Use the model default while settings load. */ }
  const { conversation } = await import('./agentConversation');
  const vault = await vaultRequestIdentity();
  check();
  const path = newPath(base, '新建对话');
  pendingAgentPaths.add(path);
  try {
    const tasks = await initialTasks(get().tree, path);
    check();
    const doc = documents.startTemporary(path, newAgentPage(effort, tasks), vault, session => {
      const state = conversation(session).snapshot();
      return !!(state.draft || state.pins.length || state.pending || state.partial || state.uploading || state.backupId);
    });
    const chat = conversation(doc);
    chat.focusNewDraft = true;
    if (pin) chat.update({ pins: [pin] });
    return await show(path);
  } finally {
    pendingAgentPaths.delete(path);
    if (!hasChatView(get(), path)) documents.discardTemporary(path);
  }
}

function leavingDocumentPaths(tree: TreeNode | null, path: string | null | undefined): string[] {
  if (!path) return [];
  const collection = findNode(tree, path)?.virtualDocument;
  if (!collection) return [path];
  const paths = new Set([path + '/.virtual-document.json', ...collection.streams.flatMap(stream => stream.files.map(file => file.path))]);
  return documents.snapshots().filter(snapshot => paths.has(snapshot.id)).map(snapshot => snapshot.id);
}

async function saveLeavingDocument(tree: TreeNode | null, path: string | null | undefined) {
  for (const id of leavingDocumentPaths(tree, path)) await documents.saveLeaving(id);
}

/** All outgoing views survive this operation. Verify every latest version after
 * all asynchronous drafts finish, not merely the version at the first click. */
async function prepareRetainedDocuments(tree: TreeNode | null, ...paths: (string | null | undefined)[]) {
  const ids = () => [...new Set(paths.flatMap(path => leavingDocumentPaths(tree, path)))];
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = ids();
    await Promise.all(current.map(id => documents.prepareRetained(id)));
    const safe = () => ids().every(id => documents.canRetain(id));
    if (safe()) return safe;
  }
  throw new Error('准备切换期间笔记又有修改，请稍后重试');
}

function prepareWorkspaceDocument(tree: TreeNode | null, path: string, retained = false) {
  return workspaceContent(tree, path) === 'text' ? (retained ? documents.openForActivation(path) : documents.open(path)) : undefined;
}

/** Per-tab id so we can ignore the echo of our own server-pushed state change. */
export const CLIENT_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export type TreeSort =
  | 'name-asc' | 'name-desc'
  | 'mtime-desc' | 'mtime-asc'
  | 'ctime-desc' | 'ctime-asc';
const TREE_SORTS: TreeSort[] = ['name-asc', 'name-desc', 'mtime-desc', 'mtime-asc', 'ctime-desc', 'ctime-asc'];

const isChat = (path: string) => !!agentSession(documents.get(path));
const tabTitle = (path: string) => isHomepagePath(path) ? '主页' : path === GRAPH_PATH ? '关系图谱'
  : isWebViewerPath(path) ? '浏览器' : path.split('/').pop() ?? path;

export interface Tab extends TabProperties {
  path: string;
  webUrl?: string;
  initialTarget?: { fragment?: string; line?: number };
}

/** A color group in the graph (nodes matching `query` are tinted `color`). */
export interface GraphGroup {
  query: string;
  color: string;
}

/** Persisted Graph view filters/display/forces — mirrors Shale's graph panel. */
export interface GraphSettings {
  // filters
  search: string;
  tags: boolean;
  attachments: boolean;
  existingOnly: boolean;
  orphans: boolean;
  // groups
  groups: GraphGroup[];
  // display (Shale's native ranges/defaults)
  arrows: boolean;
  textFade: number; // -3..3, default 0 — higher = labels need more zoom
  nodeSize: number; // 0.1..5, default 1
  linkThickness: number; // 0.1..5, default 1
  // forces (Shale's native ranges/defaults)
  centerForce: number; // 0..1, default 0.52
  repelForce: number; // 0..20, default 10
  linkForce: number; // 0..1, default 1
  linkDistance: number; // 30..500, default 250
}

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  search: '',
  tags: false,
  attachments: false,
  existingOnly: false,
  orphans: true,
  groups: [],
  arrows: false,
  textFade: 0,
  nodeSize: 1,
  linkThickness: 1,
  centerForce: 0.52,
  repelForce: 10,
  linkForce: 1,
  linkDistance: 250,
};

export interface ContextMenuItem {
  id?: string;
  label: string;
  disabled?: boolean;
  checked?: boolean;
  section?: string;
  group?: string;
  danger?: boolean;
  separator?: boolean;
  icon?: string;
  onClick?: (event?: MouseEvent) => void;
  submenu?: ContextMenuItem[];
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
  context?: MenuContext;
}

interface AppState {
  tree: TreeNode | null;
  filePaths: string[];
  lastFileChange: { path: string; stat: FileStat } | null;
  applyFileStat: (path: string, stat: FileStat) => boolean;
  loadTree: () => Promise<void>;

  tabs: Tab[];
  floatingWindows: FloatingWindow[];
  rememberedFloatBounds: Record<string, FloatingBounds>;
  openFloatingWindow: (path: string, options?: { anchor?: FloatingAnchor; bounds?: FloatingBounds; webUrl?: string; title?: string; group?: TabGroupColor }) => Promise<string | null>;
  openFloatingAgent: (options?: { dir?: string; pin?: Pin; anchor?: FloatingAnchor }) => Promise<string | null>;
  floatTab: (key: string, options?: { anchor?: FloatingAnchor; bounds?: FloatingBounds }) => Promise<string | null>;
  dockFloatingWindow: (id: string, options?: { activate?: boolean; before?: string }) => Promise<string | null>;
  focusFloatingWindow: (id: string) => void;
  updateFloatingWindowBounds: (id: string, bounds: FloatingBounds, options?: { remember?: boolean }) => void;
  closeFloatingWindow: (id: string) => Promise<void>;
  addGroupMember: (view: string, color?: TabGroupColor, floating?: boolean) => Promise<void>;
  reorderGroup: (from: string, to: string, color: TabGroupColor) => void;
  panes: Record<PaneId, Pane>;
  viewOptions: Record<string, { mode?: ViewMode; toolbarOpen?: boolean }>;
  tabPositions: Record<string, TabReadingPosition>;
  setTabPosition: (key: string, position: TabReadingPosition | undefined) => void;
  sidebarHistories: Record<string, NavigationHistory>;
  selectedTabs: string[];
  setSelectedTabs: (keys: string[]) => void;
  setTabGroup: (keys: string[], color: TabGroupColor, remove?: boolean) => void;
  selectTabGroup: (key: string, color: TabGroupColor) => void;
  showGroupMember: (view: string, key: string, color?: TabGroupColor) => Promise<void>;
  swapGroupedTab: (direction: -1 | 1) => Promise<void>;
  duplicateTab: (key: string) => Promise<void>;
  /** Back/forward navigation stack of visited paths (incl. GRAPH_PATH). */
  currentViewId: () => string;
  currentPath: (viewId?: string) => string | null;
  recordNavigation: (before: NavigationLocation, after: NavigationLocation) => void;
  navigate: (path: string, request?: NavigationRequest) => Promise<void>;
  goBack: () => Promise<void>;
  goForward: () => Promise<void>;
  vaultSessionStale: boolean;
  defaultViewMode: ViewMode;
  setViewMode: (mode: ViewMode, viewId?: string, key?: string) => void;
  setPdfToolbarOpen: (open: boolean, viewId?: string, key?: string) => void;
  togglePdfToolbar: (viewId?: string) => void;
  boardPapers: Record<string, BoardPaper>;
  rememberBoardPaper: (path: string, paper: BoardPaper) => void;
  boardCameras: Record<string, { x: number; y: number; z: number }>;
  rememberBoardCamera: (path: string, camera: { x: number; y: number; z: number }) => void;
  boardZoomLocked: boolean;
  setBoardZoomLocked: (locked: boolean) => void;
  pdfDarkOverrides: Record<string, boolean>;
  setPdfDark: (path: string, dark: boolean) => void;

  // expanded folders in the file tree (persisted)
  expanded: string[];
  toggleFolder: (path: string) => void;
  setExpanded: (paths: string[]) => void;
  // file tree sort order (persisted)
  treeSort: TreeSort;
  setTreeSort: (s: TreeSort) => void;

  // split pane (open to the side)
  /** Which edge the split pane is docked to ('right' = columns, 'down' = rows). */
  splitDirection: 'right' | 'down';
  openToSide: (path: string, direction?: 'right' | 'down') => Promise<void>;
  /** Leave split view; both pages stay open as tabs. */
  closeSplit: () => Promise<void>;
  /** Browser-style split: keep `path` (default: the main page) and open a Homepage on the new side. */
  splitWithHomepage: (path?: string | null, direction?: 'right' | 'down') => Promise<void>;
  /** Close one central pane and its tab; the remaining pane fills the workspace. */
  closePane: (viewId: 'main' | 'split') => Promise<void>;
  /** A split group set aside while another tab is shown alone; selecting either member restores it. */
  parkedSplits: SplitGroup[];
  /** Select a tab like a browser: a split group behaves as one tab. */
  showTab: (path: string) => Promise<void>;
  /** Put a tab into one pane of the visible split group; the page it replaces takes the tab's old place. */
  replacePane: (viewId: 'main' | 'split', path: string) => Promise<void>;
  /** Swap exactly two pages, updating only the touched member of a visible or parked split. */
  swapTabs: (source: string, target: string) => Promise<void>;
  /** Reorder tab-bar units (a split group moves as one for insertion): swap two single tabs, or move one before
   *  another (`target` null = to the end). Only the order changes; no page is opened. */
  arrangeTabs: (source: string[], target: string[] | null, mode: 'swap' | 'before') => void;
  moveSidebarToCenter: (key: string, target: PaneId | 'right' | 'down' | 'tabs', before?: string) => Promise<void>;
  arrangeSidebarTabs: (side: 'left' | 'right', source: string, target: string | null, mode: 'swap' | 'before') => void;

  recent: string[];
  removeRecent: (path: string) => void;
  bookmarks: string[];
  toggleBookmark: (path: string) => void;

  /** Path(s) the "Move to…" folder picker is acting on (null = closed). An array = bulk move. */
  movePath: string | string[] | null;
  setMovePath: (path: string | string[] | null) => void;

  /** Multi-selected file/folder paths in the tree (Shift/Cmd-click); never persisted. */
  selected: string[];
  setSelected: (paths: string[]) => void;
  /** Anchor row for Shift-click range selection. */
  selectAnchor: string | null;
  setSelectAnchor: (path: string | null) => void;

  /** File/folder copied or cut, awaiting paste (session-local, never persisted). */
  clipboard: { path: string; mode: 'copy' | 'cut' } | null;
  setClipboard: (c: { path: string; mode: 'copy' | 'cut' } | null) => void;

  leftPanel: 'files' | 'search';
  setLeftPanel: (p: 'files' | 'search') => void;
  rightPanel: 'properties' | 'backlinks' | 'outgoing' | 'tags' | 'outline' | 'minimap' | 'variables' | 'mcp';
  setRightPanel: (p: 'properties' | 'backlinks' | 'outgoing' | 'tags' | 'outline' | 'minimap' | 'variables' | 'mcp') => void;
  rightTabs: SidebarTab[];
  rightActiveId: string | null;
  leftActiveId: string | null;
  openSidebarTab: (side: 'left' | 'right', type: string, state?: Record<string, any>, id?: string) => Promise<string | null>;
  openRightTab: (type: string, state?: Record<string, any>, id?: string) => Promise<string | null>;
  updateRightTab: (id: string, patch: Partial<Omit<SidebarTab, 'id'>>) => void;
  selectRightTab: (id: string) => void;
  closeRightTab: (id: string) => Promise<void>;
  /** Query pushed into the search panel (e.g. clicking a tag node in the graph). */
  searchQuery: string;
  searchFor: (q: string) => void;
  leftOpen: boolean;
  rightOpen: boolean;
  toggleLeft: () => void;
  toggleRight: () => void;
  /** Mobile-only overlay drawer; device-local (never persisted/broadcast). */
  mobileDrawer: 'left' | 'right' | null;
  setMobileDrawer: (d: 'left' | 'right' | null) => void;

  paletteOpen: boolean;
  paletteMode: 'all' | 'commands' | 'files' | 'headings' | 'templates';
  setPalette: (v: boolean, mode?: 'all' | 'commands' | 'files' | 'headings' | 'templates') => void;
  paletteRightTab: string | null;
  pickRightNote: (id: string) => void;
  settingsOpen: boolean;
  setSettings: (v: boolean) => void;
  /** Open (true) or close (false) the Trash modal. */
  trashOpen: boolean;
  setTrash: (v: boolean) => void;
  /** Open (true) or close (false) the Graph view tab. */
  setGraph: (v: boolean) => void;
  graphSettings: GraphSettings;
  setGraphSettings: (patch: Partial<GraphSettings>) => void;
  resetGraphSettings: () => void;

  contextMenu: ContextMenuState | null;
  openContextMenu: (m: ContextMenuState) => void;
  closeContextMenu: () => void;

  /** Note path whose Version history modal is open (null = closed). */
  versionHistoryPath: string | null;
  setVersionHistory: (path: string | null) => void;
  /** Expand ancestor folders + scroll the file into view in the file tree. */
  revealInTree: (path: string) => void;

  toast: string;
  /** The toast waits on a running action: show the loader beside its name. */
  toastBusy: boolean;
  /** Persistent toasts (ms=0) expose an explicit dismiss action. */
  toastPersistent: boolean;
  /** Show a toast and return its own dismissal. ms=0 keeps it until dismissed or replaced. */
  notify: (msg: string, ms?: number, options?: { busy?: boolean }) => () => void;
  dismissToast: () => void;

  openFile: (path: string, recordHistory?: boolean, viewId?: string, options?: { replaceCurrent?: boolean; tabId?: string; parkSplit?: boolean }) => Promise<void>;
  openHomepage: (viewId?: string, floating?: boolean) => Promise<void>;
  openWikilink: (target: string, sourcePath?: string, intent?: LinkIntent) => Promise<void>;
  closeTab: (path: string) => Promise<void>;
  renamePath: (from: string, to: string, expectedRevision?: string, virtualDocument?: { path: string; revision: string }) => Promise<void>;
  movePaths: (items: readonly { from: string; to: string }[]) => Promise<{ moved: { from: string; to: string }[]; failed: { from: string; to: string; error: string }[] }>;
  removePath: (path: string) => ReturnType<typeof api.remove>;
  setContent: (c: string) => void;
  save: (cause?: 'manual' | 'background') => Promise<void>;
  createNote: (path: string, body?: string, applyTemplate?: boolean, viewId?: string) => Promise<void>;
  /** Shale-style: create & open a new note (no prompt). `dir` = target folder, '' = vault root. */
  newNote: (dir?: string, viewId?: string, kind?: 'agent' | 'board' | { ask: Pin }) => Promise<void>;
  /** Shale-style: create a new folder (no prompt) and start inline-renaming it. */
  newFolder: (dir?: string) => Promise<void>;
  /** Tree path currently being inline-renamed (null = none); FileTree shows an input for it. */
  renamingPath: string | null;
  setRenamingPath: (path: string | null) => void;
  /** Re-fetch content for the active/split tabs (after reload or remote sync). */
  hydrate: () => Promise<void>;
  /** Load persisted workspace state from the server and apply it. */
  loadUiState: () => Promise<void>;
  /** Apply a workspace state pushed from another tab/device. */
  applyRemoteState: (state: any, originId: string) => Promise<void>;
}

/** All file identities in the existing layout follow explicit path changes. */
function remapWorkspacePaths(state: AppState, changes: readonly { from: string; to?: string }[]): Partial<AppState> {
  if (!changes.length) return {};
  const map = (value: string | null): string | null => {
    if (value === null) return null;
    const match = changes.find(change => value === change.from || value.startsWith(change.from + '/'));
    if (!match) return value;
    return match.to === undefined ? null : match.to + value.slice(match.from.length);
  };
  const list = (values: string[]) => [...new Set(values.map(map).filter((value): value is string => value !== null))];
  const tabs = state.tabs.flatMap(tab => {
    const path = map(tab.path);
    return path === null ? [] : [{ ...tab, path, title: path === tab.path ? tab.title : path.split('/').pop()! }];
  });
  const rightTabs = state.rightTabs.flatMap(tab => {
    if (tab.type !== 'markdown' && tab.type !== 'file') return [tab];
    const file = map(tab.state.file);
    return file === null ? [] : [{ ...tab, state: { ...tab.state, file }, title: file.split('/').pop()! }];
  });
  const floatingWindows = state.floatingWindows.flatMap(win => {
    if (isHomepagePath(win.path) || isWebViewerPath(win.path) || win.path === GRAPH_PATH) return [win];
    const path = map(win.path);
    return path === null ? [] : [{ ...win, path, title: path === win.path ? win.title : path.split('/').pop()! }];
  });
  const liveFloatKeys = new Set(floatingWindows.map(win => floatingViewId(win.id)));
  const rememberedFloatBounds = Object.fromEntries(
    Object.entries(state.rememberedFloatBounds).flatMap(([key, bounds]) => {
      const next = map(key);
      return next === null ? [] : [[next, bounds]];
    }),
  );
  const remapId = (id: string | null) => state.tabs.some(tab => tab.id === id) ? id : map(id);
  const remapHistory = (stack: NavigationHistory) => ({
    history: stack.history.flatMap(location => { const path = map(location.path); return path === null ? [] : [{ ...location, path }]; }),
    histIndex: stack.history.slice(0, stack.histIndex + 1).filter(location => map(location.path) !== null).length - 1,
  });
  const remapPane = (id: PaneId): Pane => {
    const pane = state.panes[id], path = map(pane.path);
    return { path, tabId: path ? resolveTabKey(tabs, path, remapId(pane.tabId)) : null, ...remapHistory(pane) };
  };
  const panes = { main: remapPane('main'), split: remapPane('split') };
  const parkedSplits = state.parkedSplits.flatMap(group => {
    const main = map(group.main), side = map(group.side);
    return main && side ? [{ ...group, main, side, mainId: remapId(group.mainId) ?? main, sideId: remapId(group.sideId) ?? side,
      panes: group.panes && {
        main: { ...group.panes.main, ...remapHistory(group.panes.main) },
        split: { ...group.panes.split, ...remapHistory(group.panes.split) },
      } }] : [];
  });
  const deletedSplitPane: PaneId | null =
    !panes.main.path && state.panes.main.path && !isHomepagePath(state.panes.main.path) && panes.split.path ? 'main'
    : !panes.split.path && state.panes.split.path && !isHomepagePath(state.panes.split.path) && panes.main.path ? 'split'
    : null;
  if (deletedSplitPane) {
    const survivorId = otherPane(deletedSplitPane);
    const closingKey = paneTabKey(state, deletedSplitPane);
    const closingIndex = closingKey ? state.tabs.findIndex(tab => tabKey(tab) === closingKey) : -1;
    const closingTab = closingIndex >= 0 ? state.tabs[closingIndex] : undefined;
    const survivorKey = panes[survivorId].tabId ?? panes[survivorId].path;
    const reserved = new Set([...parkedSplits.flatMap(splitMembers), survivorKey]);
    const available = tabs.filter(tab => !reserved.has(tabKey(tab)));
    const target = groupNeighbor(closingTab ? [...available, closingTab] : available, closingTab, 1);
    if (target) {
      const baseHistory = panes[deletedSplitPane].history.slice(0, panes[deletedSplitPane].histIndex + 1);
      const history = baseHistory.at(-1)?.path === target.path
        ? baseHistory
        : [...baseHistory, { path: target.path, viewId: deletedSplitPane }].slice(-100);
      panes[deletedSplitPane] = { path: target.path, tabId: tabKey(target), history, histIndex: history.length - 1 };
    } else {
      const homePath = 'home://' + crypto.randomUUID();
      const homeTab: Tab = { path: homePath, title: tabTitle(homePath), ...(closingTab ? restoreTabGrouping(closingTab) : {}) };
      const insertAt = closingIndex >= 0
        ? state.tabs.slice(0, closingIndex).filter(tab => map(tab.path) !== null).length
        : tabs.length;
      tabs.splice(insertAt, 0, homeTab);
      panes[deletedSplitPane] = { ...panes[deletedSplitPane], path: homePath, tabId: homePath };
    }
  } else if (!panes.main.path && state.panes.main.path) {
    if (panes.split.path) {
      panes.main = movePane(panes.split, 'main');
      panes.split = emptyPane;
    } else {
      const closingKey = paneTabKey(state, 'main');
      const closingIndex = closingKey ? state.tabs.findIndex(tab => tabKey(tab) === closingKey) : -1;
      const parkedKeys = new Set(parkedSplits.flatMap(splitMembers));
      const unparked = tabs.filter(tab => !parkedKeys.has(tabKey(tab)));
      if (unparked.length) {
        const beforeCount = closingIndex >= 0
          ? state.tabs.slice(0, closingIndex).filter(tab => map(tab.path) !== null && !parkedKeys.has(tabKey(tab))).length
          : unparked.length;
        const next = unparked[Math.min(beforeCount, unparked.length - 1)];
        panes.main = { ...panes.main, path: next.path, tabId: tabKey(next) };
        panes.split = emptyPane;
      } else if (parkedSplits.length) {
        const restored = parkedSplits.pop()!;
        panes.main = { ...(restored.panes?.main ?? emptyPane), path: restored.main, tabId: restored.mainId };
        panes.split = { ...(restored.panes?.split ?? emptyPane), path: restored.side, tabId: restored.sideId };
      } else {
        panes.main = { ...panes.main, path: null, tabId: null };
        panes.split = emptyPane;
      }
    }
  }
  return { tabs, rightTabs, floatingWindows, rememberedFloatBounds, panes, parkedSplits,
    viewOptions: Object.fromEntries(Object.entries(state.viewOptions).flatMap(([id, options]) => {
      const next = id.startsWith('sidebar:') ? id : isFloatingViewId(id) ? (liveFloatKeys.has(id) ? id : null) : remapId(id);
      return next === null ? [] : [[next, options]];
    })),
    tabPositions: Object.fromEntries(Object.entries(state.tabPositions).flatMap(([id, position]) => {
      const next = id.startsWith('sidebar:') ? id : isFloatingViewId(id) ? (liveFloatKeys.has(id) ? id : null) : remapId(id);
      if (next === null) return [];
      return [[next, remapTabPosition(position, map)]];
    })),
    selectedTabs: state.selectedTabs.flatMap(id => id.startsWith('sidebar:') ? [id] : remapId(id) ?? []),
    rightActiveId: rightTabs.some(tab => tab.id === state.rightActiveId) ? state.rightActiveId : null,
    leftActiveId: rightTabs.some(tab => tab.id === state.leftActiveId) ? state.leftActiveId : null,
    recent: list(state.recent), bookmarks: list(state.bookmarks), expanded: list(state.expanded), selected: list(state.selected),
    boardPapers: Object.fromEntries(Object.entries(state.boardPapers).flatMap(([path, paper]) => {
      const next = map(path);
      return next === null ? [] : [[next, paper]];
    })),
    boardCameras: Object.fromEntries(Object.entries(state.boardCameras).flatMap(([path, cam]) => {
      const next = map(path);
      return next === null ? [] : [[next, cam]];
    })),
    pdfDarkOverrides: Object.fromEntries(Object.entries(state.pdfDarkOverrides).flatMap(([path, dark]) => { const next = map(path); return next === null ? [] : [[next, dark]]; })),
    sidebarHistories: Object.fromEntries(Object.entries(state.sidebarHistories).map(([id, stack]) => [id, remapHistory(stack)])),
    renamingPath: map(state.renamingPath), selectAnchor: map(state.selectAnchor), versionHistoryPath: map(state.versionHistoryPath),
    clipboard: state.clipboard && map(state.clipboard.path) ? { ...state.clipboard, path: map(state.clipboard.path)! } : null,
    movePath: Array.isArray(state.movePath) ? list(state.movePath) : map(state.movePath) };
}

// ---- server-side workspace persistence (shared across browsers/devices) ----
export interface SplitGroup {
  main: string; side: string; mainId: string; sideId: string;
  direction: 'right' | 'down'; panes?: Record<PaneId, Pane>;
}
const splitMembers = (group: SplitGroup): [string, string] => [group.mainId, group.sideId];

// Commit both ends together, including a tab inside an inactive split. A normal
// showTab would restore that entire split and take the reader out of this pane.
function swapAgentSlots(s: AppState, source: string, from: string, target: string, to: string): Partial<AppState> {
  const changes = new Map([[source, to], [target, from]]);
  const central = s.tabs.filter(tab => changes.has(tabKey(tab)));
  const tabs = central.length === 2 ? arrangeTabUnits(s.tabs, [], [source], [target], 'swap')!
    : s.tabs.map(tab => {
      const path = changes.get(tabKey(tab));
      return path ? { ...tab, path, title: tabTitle(path) } : tab;
    });
  const rightTabs = central.length === 2 ? s.rightTabs : s.rightTabs.map(tab => {
    const file = changes.get(sidebarTabKey(tab));
    return file ? { ...tab, ...sidebarTab('markdown', { file }, tab.id) } : tab;
  });
  const keys = new Map(central.map(tab => [tabKey(tab), tabKey(tabs[s.tabs.indexOf(tab)])]));
  const replace = (pane: Pane, id: PaneId): Pane => {
    const key = pane.tabId ?? pane.path;
    if (!key || !keys.has(key)) return pane;
    const path = changes.get(key)!;
    const nextKey = keys.get(key)!;
    const opposite = s.panes[otherPane(id)];
    if (opposite.tabId === nextKey && opposite.path === path) return movePane(opposite, id);
    const history = [...pane.history.slice(0, pane.histIndex + 1), { path, viewId: id }].slice(-100);
    return { path, tabId: nextKey, history, histIndex: history.length - 1 };
  };
  const pair = (panes: Record<PaneId, Pane>) => ({
    main: replace(panes.main, 'main'), split: replace(panes.split, 'split'),
  });
  const parkedSplits = s.parkedSplits.map(group => {
    if (!splitMembers(group).some(key => keys.has(key))) return group;
    return { ...group, main: changes.get(group.mainId) ?? group.main, side: changes.get(group.sideId) ?? group.side,
      mainId: keys.get(group.mainId) ?? group.mainId, sideId: keys.get(group.sideId) ?? group.sideId,
      panes: group.panes && pair(group.panes) };
  });
  const viewOptions = { ...s.viewOptions };
  const tabPositions = { ...s.tabPositions };
  for (const key of keys.keys()) { delete viewOptions[key]; delete tabPositions[key]; }
  for (const [key, path] of changes) {
    const incoming = path === to ? target : source;
    const nextKey = keys.get(key) ?? key;
    viewOptions[nextKey] = { ...s.viewOptions[incoming], ...(path === to ? { mode: 'live' as const } : {}) };
    if (s.tabPositions[incoming]) tabPositions[nextKey] = s.tabPositions[incoming];
  }
  return { tabs, rightTabs, panes: pair(s.panes), parkedSplits, viewOptions, tabPositions, recent: recentFiles(s, to) };
}
function detachSidebar(s: AppState, tab: SidebarTab) {
  const id = tab.id;
  const siblings = s.rightTabs.filter(item => tabSide(item) === tabSide(tab));
  const { next: neighbor } = removeFromStrip(siblings, id, item => item.id);
  const rightTabs = s.rightTabs.filter(tab => tab.id !== id);
  const next = neighbor?.id ?? null;
  return { rightTabs, selectedTabs: s.selectedTabs.filter(key => key !== sidebarTabKey(tab)), rightActiveId: s.rightActiveId === id ? next : s.rightActiveId,
    leftActiveId: s.leftActiveId === id ? next : s.leftActiveId,
    sidebarHistories: Object.fromEntries(Object.entries(s.sidebarHistories).filter(([key]) => key !== 'sidebar:' + id)) };
}

function visibleSplit(s: AppState): [string, string] | null {
  return s.panes.split.path && s.panes.main.path ? [paneTabKey(s)!, paneTabKey(s, 'split')!] : null;
}

const PERSIST_KEYS = [
  'tabs', 'floatingWindows', 'defaultViewMode', 'viewOptions', 'tabPositions', 'expanded', 'splitDirection', 'parkedSplits',
  'recent', 'bookmarks', 'leftPanel', 'rightPanel', 'leftOpen', 'rightOpen', 'graphSettings',
  'treeSort', 'pdfDarkOverrides', 'boardPapers', 'boardCameras', 'boardZoomLocked',
  'rightTabs', 'rightActiveId', 'leftActiveId',
] as const;

function pickPersisted(s: AppState): Record<string, unknown> {
  // Keep temporary paths out of restore, recents and split/float history.
  const hidden = documents.temporaryPaths().map(from => ({ from }));
  if (hidden.length) {
    // Drop a temporary half of a split before remapping. Closing a live
    // split may synthesize a new Homepage UUID, which would never serialize
    // identically twice and would keep the workspace save loop running.
    const { main, split } = s.panes;
    if (split.path && documents.isTemporary(split.path)) s = { ...s, panes: { main, split: emptyPane } };
    else if (main.path && documents.isTemporary(main.path) && split.path)
      s = { ...s, panes: { main: movePane(split, 'main'), split: emptyPane } };
    s = { ...s, ...remapWorkspacePaths(s, hidden) };
    const live = new Set([...s.tabs.map(tabKey), ...s.rightTabs.map(sidebarTabKey),
      ...s.floatingWindows.map(w => floatingViewId(w.id))]);
    s.viewOptions = Object.fromEntries(Object.entries(s.viewOptions).filter(([key]) => live.has(key)));
    s.tabPositions = Object.fromEntries(Object.entries(s.tabPositions).filter(([key]) => live.has(key)));
  }
  const o: Record<string, unknown> = {};
  for (const k of PERSIST_KEYS) if (k !== 'defaultViewMode') o[k] = s[k];
  const { main, split } = s.panes;
  o.parkedSplits = s.parkedSplits.map(({ main, side, mainId, sideId, direction }) => ({ main, side, mainId, sideId, direction }));
  return { ...o, activePath: main.path, activeTabId: main.tabId, splitPath: split.path, splitTabId: split.tabId, viewMode: s.defaultViewMode };
}

/** Merge persisted graph settings over defaults. */
function restoreGraphSettings(gs: unknown): GraphSettings {
  return gs && typeof gs === 'object' ? { ...DEFAULT_GRAPH_SETTINGS, ...(gs as Partial<GraphSettings>) } : DEFAULT_GRAPH_SETTINGS;
}

function applyPersisted(s: any, set: (p: any) => void): void {
  claimPanes(paneIds);
  rightGenerations.clear();
  const rightTabs = restoreSidebarTabs(s.rightTabs, hasWebViewer());
  const floatingWindows = restoreFloatingWindows(s.floatingWindows, hasWebViewer());
  const seen = new Set<string>();
  const tabs: Tab[] = (Array.isArray(s.tabs) ? s.tabs : []).flatMap((tab: Tab) => {
    if (!tab || typeof tab.path !== 'string' || !tab.path || isWebViewerPath(tab.path) && (!hasWebViewer() || tab.webUrl && !parseWebViewerUrl(tab.webUrl))) return [];
    const id = typeof tab.id === 'string' && /^tab:[\w-]+$/.test(tab.id) ? tab.id : undefined;
    const key = id ?? tab.path;
    if (seen.has(key)) return [];
    seen.add(key);
    const fragment = typeof tab.initialTarget?.fragment === 'string' ? tab.initialTarget.fragment : undefined;
    const line = Number.isSafeInteger(tab.initialTarget?.line) ? tab.initialTarget?.line : undefined;
    return [{ ...(fragment || line !== undefined ? { initialTarget: { fragment, line } } : {}), path: tab.path, title: typeof tab.title === 'string' ? tab.title : tabTitle(tab.path),
      ...(id ? { id } : {}), ...(isWebViewerPath(tab.path) ? { webUrl: tab.webUrl ?? '' } : {}), ...restoreTabGrouping(tab) }];
  });
  const available = (path: unknown): path is string => typeof path === 'string' &&
    (!isWebViewerPath(path) || tabs.some(tab => tab.path === path));
  const activePath = available(s.activePath) ? s.activePath : null;
  const splitPath = available(s.splitPath) ? s.splitPath : null;
  const paths = { main: activePath ?? splitPath, split: activePath ? splitPath : null };
  const pane = (id: PaneId): Pane => ({ ...emptyPane, path: paths[id],
    tabId: resolveTabKey(tabs, paths[id], id === 'main' && activePath ? s.activeTabId : s.splitTabId) });
  const panes = { main: pane('main'), split: pane('split') };
  if (panes.main.tabId && panes.main.tabId === panes.split.tabId) {
    const tab = tabs.find(tab => tabKey(tab) === panes.main.tabId);
    if (tab && !isWebViewerPath(tab.path) && !isHomepagePath(tab.path)) {
      const copy = { path: tab.path, title: tab.title, id: `tab:${crypto.randomUUID()}` };
      tabs.push(copy);
      panes.split.tabId = copy.id;
    } else panes.split = emptyPane;
  }
  const grouped = new Set([panes.split.tabId, panes.split.path ? panes.main.tabId : null]);
  const parkedSplits: SplitGroup[] = [];
  for (const group of Array.isArray(s.parkedSplits) ? s.parkedSplits : []) {
    if (!group || !available(group.main) || !available(group.side)) continue;
    const mainId = resolveTabKey(tabs, group.main, group.mainId);
    const sideId = resolveTabKey(tabs, group.side, group.sideId);
    if (!mainId || !sideId || mainId === sideId || grouped.has(mainId) || grouped.has(sideId)) continue;
    grouped.add(mainId); grouped.add(sideId);
    parkedSplits.push({ main: group.main, side: group.side, mainId, sideId, direction: group.direction === 'down' ? 'down' : 'right' });
  }
  const viewOptions: AppState['viewOptions'] = Object.create(null);
  const openKeys = [...tabs.map(tabKey), ...rightTabs.map(sidebarTabKey), ...floatingWindows.map(win => floatingViewId(win.id))];
  for (const key of openKeys) {
    const value = s.viewOptions && Object.hasOwn(s.viewOptions, key) ? s.viewOptions[key] : undefined;
    if (!value || typeof value !== 'object') continue;
    if (['live', 'source', 'reading'].includes(value.mode)) viewOptions[key] = { mode: value.mode };
    if (typeof value.toolbarOpen === 'boolean') viewOptions[key] = { ...viewOptions[key], toolbarOpen: value.toolbarOpen };
  }
  const tabPositions = restoreTabPositions(s.tabPositions, openKeys);
  set({
    tabs, floatingWindows, panes, viewOptions, tabPositions, selectedTabs: [],
    defaultViewMode: ['live', 'source', 'reading'].includes(s.viewMode) ? s.viewMode : 'live',
    boardPapers: restoreBoardPapers(s.boardPapers),
    boardCameras: s.boardCameras && typeof s.boardCameras === 'object'
      ? Object.fromEntries(Object.entries(s.boardCameras).filter(([, v]: [string, any]) =>
          v && typeof v.x === 'number' && Number.isFinite(v.x) && typeof v.y === 'number' && Number.isFinite(v.y) &&
          typeof v.z === 'number' && Number.isFinite(v.z) && v.z >= 0.5 && v.z <= 64))
      : {},
    boardZoomLocked: s.boardZoomLocked === true,
    pdfDarkOverrides: restorePdfDarkPreferences(s),
    expanded: Array.isArray(s.expanded) ? s.expanded : [],
    treeSort: TREE_SORTS.includes(s.treeSort) ? s.treeSort : 'name-asc',
    splitDirection: s.splitDirection === 'down' ? 'down' : 'right',
    parkedSplits,
    recent: Array.isArray(s.recent) ? s.recent : [],
    bookmarks: Array.isArray(s.bookmarks) ? s.bookmarks : [],
    leftPanel: s.leftPanel === 'search' ? 'search' : 'files',
    rightPanel: ['properties', 'backlinks', 'outgoing', 'tags', 'outline', 'minimap', 'variables', 'mcp'].includes(s.rightPanel) ? s.rightPanel : 'backlinks',
    rightTabs,
    leftActiveId: rightTabs.some(tab => tab.side === 'left' && tab.id === s.leftActiveId) ? s.leftActiveId : null,
    rightActiveId: rightTabs.some(tab => tab.side !== 'left' && tab.id === s.rightActiveId) ? s.rightActiveId : null,
    leftOpen: s.leftOpen !== false,
    rightOpen: s.rightOpen !== false,
    graphSettings: restoreGraphSettings(s.graphSettings),
  });
}

export function viewKey(state: AppState, viewId: string): string | null {
  return isPaneId(viewId) ? paneTabKey(state, viewId) : viewId;
}
export function viewModeFor(state: AppState, viewId: string, key = viewKey(state, viewId)) {
  return (key ? state.viewOptions[key]?.mode : undefined) ?? state.defaultViewMode;
}
export function toolbarOpenFor(state: AppState, viewId: string, key = viewKey(state, viewId)) {
  return key ? state.viewOptions[key]?.toolbarOpen ?? false : false;
}

function historyFor(s: AppState, viewId: string) {
  return isPaneId(viewId) ? s.panes[viewId] : s.sidebarHistories[viewId] ?? emptyHistory;
}
function historyPatch(s: AppState, viewId: string, history: NavigationLocation[], histIndex: number) {
  const stack = { history, histIndex };
  return isPaneId(viewId) ? { panes: { ...s.panes, [viewId]: { ...s.panes[viewId], ...stack } } }
    : { sidebarHistories: { ...s.sidebarHistories, [viewId]: stack } };
}
function movePane(pane: Pane, viewId: PaneId): Pane {
  return { ...pane, history: pane.history.map(location => ({ ...location, viewId })) };
}
function pushHistory(s: AppState, path: string, record: boolean, viewId: string, before?: NavigationLocation): NavigationHistory {
  const { history, histIndex } = historyFor(s, viewId);
  if (!record || history[histIndex]?.path === path) return { history, histIndex };
  const prior = history.slice(0, histIndex + 1);
  if (before) { if (prior.length) prior[prior.length - 1] = before; else prior.push(before); }
  // A launcher is not a document to resurrect with Back.
  if (isHomepagePath(prior.at(-1)?.path ?? null)) prior.pop();
  const next = [...prior, { path, viewId }].slice(-100);
  return { history: next, histIndex: next.length - 1 };
}

function recentFiles(s: AppState, path: string) {
  const kind = workspaceContent(s.tree, path);
  return documents.isTemporary(path) || kind === 'home' || kind === 'graph' || kind === 'web' || kind === 'folder' ? s.recent
    : [path, ...s.recent.filter(p => p !== path)].slice(0, 20);
}

// Only start saving after the initial load; suppress while applying remote/initial state.
let canSave = false;
let suppressSave = false;
let saveTimer: number | undefined;
let lastSaved = '';
let desiredWorkspace = '';
let workspaceWrite: Promise<void> | undefined;
let workspaceDirty = false;
let workspaceSaveError = '';
let workspaceRetries = 0;
let remoteWorkspaceGeneration = 0;
let workspaceLoadGeneration = 0;

function scheduleSave(): void {
  window.clearTimeout(saveTimer);
  workspaceDirty = true;
  workspaceRetries = 0;
  saveTimer = window.setTimeout(() => { void flushWorkspaceState().catch(() => {}); }, 500);
}

export function workspaceHasUnsavedChanges(): boolean {
  return workspaceDirty || workspaceWrite !== undefined;
}

export async function flushWorkspaceState(): Promise<void> {
  flushTabPositions();
  window.clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!canSave) {
    if (workspaceDirty) throw new Error('工作区尚未成功读取，已保留当前布局；请重新读取后再保存');
    return;
  }
  desiredWorkspace = JSON.stringify(pickPersisted(useStore.getState()));
  workspaceDirty = desiredWorkspace !== lastSaved;
  if (workspaceWrite) return workspaceWrite;
  if (!workspaceDirty) return;
  const loadGen = workspaceLoadGeneration;
  workspaceWrite = (async () => {
    try {
      while (desiredWorkspace !== lastSaved) {
        if (loadGen !== workspaceLoadGeneration || !canSave || useStore.getState().vaultSessionStale) return;
        const sent = desiredWorkspace;
        await api.putUiState(JSON.parse(sent), CLIENT_ID);
        if (loadGen !== workspaceLoadGeneration || !canSave || useStore.getState().vaultSessionStale) return;
        lastSaved = sent;
        desiredWorkspace = JSON.stringify(pickPersisted(useStore.getState()));
        workspaceDirty = desiredWorkspace !== lastSaved;
      }
      workspaceRetries = 0;
      if (workspaceSaveError && useStore.getState().toast === workspaceSaveError) useStore.getState().notify('工作区已保存');
      workspaceSaveError = '';
    } catch (error) {
      workspaceDirty = true;
      workspaceSaveError = `工作区保存失败，当前布局已保留：${String(error)}`;
      useStore.getState().notify(workspaceSaveError, 0);
      if (workspaceRetries < 3 && !useStore.getState().vaultSessionStale) {
        const delay = 1000 * 2 ** workspaceRetries++;
        saveTimer = window.setTimeout(() => { void flushWorkspaceState().catch(() => {}); }, delay);
      }
      throw error;
    } finally {
      workspaceWrite = undefined;
    }
  })();
  return workspaceWrite;
}

export async function saveWorkspaceBeforeExit(): Promise<void> {
  if (!await flushPendingSettings()) throw new Error('设置尚未保存，请修正、重试或放弃未保存的设置更改后再关闭');
  await documents.pathsSettled();
  for (const snapshot of documents.snapshots()) {
    if (!snapshot.dirty && !snapshot.saving && !snapshot.conflict && !snapshot.locked) continue;
    if (useStore.getState().vaultSessionStale) throw new Error('Vault 已切换，旧会话仍有未保存内容，请处理后再关闭');
    await documents.saveLeaving(snapshot.id);
  }
  await flushWorkspaceState();
  const state = useStore.getState();
  if (workspaceHasUnsavedChanges() || pendingMutations() ||
      documents.snapshots().some(snapshot => snapshot.dirty || snapshot.saving || snapshot.conflict || snapshot.locked)) {
    const waiting = documents.snapshots().filter(snapshot => snapshot.conflict).map(snapshot => snapshot.id);
    throw new Error(waiting.length ? `这些笔记与磁盘版本不同，请先审阅后再关闭：${waiting.join('、')}` : '仍有未保存内容或写入请求，请稍后再关闭');
  }
}

export const useStore = create<AppState>()(
    (set, get) => {
      let dismissCurrentToast: (() => void) | undefined;
      type OpenOptions = NonNullable<Parameters<AppState['openFile']>[3]>;
      async function openPane(viewId: PaneId, incomingPath: string, record: boolean, options: OpenOptions = {}, direction?: 'right' | 'down', transfer?: { tab: SidebarTab; before?: string }) {
        flushTabPositions();
        const initial = get(), origin = initial.panes[viewId].path;
        if (!canOpenWorkspaceContent(incomingPath) || (viewId === 'split' && !initial.panes.main.path)) return false;
        const requested = options.tabId ?? (origin === incomingPath ? paneTabKey(initial, viewId) : null) ?? incomingPath;
        const restoring = viewId === 'main' ? initial.parkedSplits.find(group => splitMembers(group).includes(requested)) : undefined;
        const parking: SplitGroup | null = viewId === 'main' && (options.parkSplit || restoring) && initial.panes.main.path && initial.panes.split.path ? {
          main: initial.panes.main.path, side: initial.panes.split.path,
          mainId: paneTabKey(initial)!, sideId: paneTabKey(initial, 'split')!, direction: initial.splitDirection, panes: initial.panes,
        } : null;
        const path = restoring?.main ?? incomingPath;
        const before = origin ? captureLocation(origin, viewId) : undefined;
        const ids = restoring || parking || !initial.panes.split.path ? paneIds : [viewId];
        const current = claimPanes(ids);
        cancelNavigation(viewId, path);
        if (restoring || parking) cancelNavigation('split', restoring?.side);
        // Only explicit selection of a tab already in the strip is cache-warm;
        // any non-replacing open (including a new Homepage tab or split) keeps
        // the outgoing tab(s) alive, so a durable draft suffices instead of blocking
        // on a formal disk write while an Agent stream or autosave is active.
        const warmTarget = !transfer && !options.replaceCurrent && initial.tabs.some(tab => tabKey(tab) === requested);
        const keepOrigin = !transfer && !options.replaceCurrent;
        const prepareTarget = () => Promise.all([prepareWorkspaceDocument(get().tree, path, warmTarget),
          restoring ? prepareWorkspaceDocument(get().tree, restoring.side, warmTarget) : undefined]);
        try {
          if (keepOrigin) {
            // Read a cold target first: edits made while it loads must also be backed up.
            await prepareTarget();
            if (!current()) return false;
            const safe = await prepareRetainedDocuments(initial.tree, origin, parking?.side);
            // Recheck on the committing microtask (a live Agent answer can edit
            // again before this continuation, even without another click).
            if (!safe()) throw new Error('准备切换期间笔记又有修改，请稍后重试');
          } else {
            if (transfer) await saveLeavingDocument(initial.tree, sidebarFilePath(transfer.tab));
            await saveLeavingDocument(initial.tree, origin);
            if (parking && parking.side !== origin) await saveLeavingDocument(initial.tree, parking.side);
            if (!current()) return false;
            await prepareTarget();
          }
        } catch (error) {
          if (current()) get().notify(String(error));
          return false;
        }
        if (transfer && (!get().rightTabs.includes(transfer.tab) || rightGenerations.has(transfer.tab.id))) return false;
        if (!current() || (restoring && !get().parkedSplits.includes(restoring))) return false;
        set(s => {
          const previousKey = paneTabKey(s, viewId);
          const tabs = [...s.tabs];
          // Parking keeps both members alive. Every actual content replacement
          // consumes the placeholder, including selection of an existing tab.
          const consumeHome = isHomepagePath(origin) && (restoring || !isHomepagePath(path));
          const at = !parking && (options.replaceCurrent || consumeHome)
            ? tabs.findIndex(tab => tabKey(tab) === previousKey) : -1;
          const targetId = restoring ? restoring.mainId : options.tabId ?? (origin === path ? previousKey : null);
          const oppositeKey = paneTabKey(s, otherPane(viewId));
          const matches = tabs.filter(tab => tab.path === path);
          let target = matches.find(tab => tabKey(tab) === targetId) ?? matches.find(tab => tabKey(tab) !== oppositeKey) ?? matches[0];
          // Opening the same file in two panes creates two views of one document.
          if (transfer) {
            const { tab, before } = transfer;
            target = { path, title: tab.title, ...restoreTabGrouping(tab),
              ...(matches.length ? { id: requested } : {}),
              ...(tab.type === 'webviewer' ? { webUrl: tab.state.url ?? '' } : {}) };
            const index = tabs.findIndex(item => tabKey(item) === before);
            if (at >= 0) tabs.splice(at, 1, target);
            else tabs.splice(index < 0 ? tabs.length : index, 0, target);
          } else if (target && !restoring && (tabKey(target) === oppositeKey
            || (consumeHome && at >= 0 && tabs[at].groups && !options.tabId && !isWebViewerPath(path)))) {
            if (isWebViewerPath(path) || isHomepagePath(path)) return s;
            target = { path, title: target.title, id: `tab:${crypto.randomUUID()}`, ...(at >= 0 ? restoreTabGrouping(tabs[at]) : {}) };
            tabs.splice(at >= 0 ? at : tabs.findIndex(tab => tabKey(tab) === oppositeKey) + 1,
              at >= 0 ? 1 : 0, target);
          } else if (!target) {
            target = { path, title: tabTitle(path), ...(at >= 0 ? restoreTabGrouping(tabs[at]) : {}) };
            const atMain = viewId === 'split' ? tabs.findIndex(tab => tabKey(tab) === paneTabKey(s)) : -1;
            tabs.splice(at >= 0 ? at : atMain >= 0 ? atMain + 1 : tabs.length, at >= 0 ? 1 : 0, target);
          } else if (at >= 0 && tabs[at] !== target) tabs.splice(at, 1);
          const history = restoring?.panes?.main ?? pushHistory(s, path, record, viewId, before);
          const pane = { path, tabId: tabKey(target), history: history.history, histIndex: history.histIndex };
          const panes = { ...s.panes, [viewId]: pane };
          if (restoring) panes.split = { ...(restoring.panes?.split ?? emptyPane), path: restoring.side, tabId: restoring.sideId };
          else if (parking) panes.split = emptyPane;
          const parkedSplits = s.parkedSplits.filter(group => group !== restoring && !splitMembers(group).includes(tabKey(target)));
          if (parking) parkedSplits.push(parking);
          let moved: Partial<AppState> = {};
          if (transfer) {
            const key = sidebarTabKey(transfer.tab);
            const { [key]: previous, ...viewOptions } = s.viewOptions;
            if (previous) viewOptions[tabKey(target)] = previous;
            const { [key]: previousPosition, ...tabPositions } = s.tabPositions;
            if (previousPosition) tabPositions[tabKey(target)] = previousPosition;
            moved = { ...detachSidebar(s, transfer.tab), viewOptions, tabPositions };
          }
          return { ...moved, tabs: tabs.length === s.tabs.length && tabs.every((tab, i) => tab === s.tabs[i]) ? s.tabs : tabs,
            panes, recent: recentFiles(s, path), splitDirection: restoring?.direction ?? direction ?? s.splitDirection,
            parkedSplits: parkedSplits.length === s.parkedSplits.length && parkedSplits.every((group, i) => group === s.parkedSplits[i])
              ? s.parkedSplits : parkedSplits };
        });
        if (!current() || get().panes[viewId].path !== path) return false;
        activateNavigation(restoring && requested === restoring.sideId ? 'split' : viewId);
        return true;
      }

      function removeCentralTab(s: AppState, key: string) {
        const { remaining: tabs, next } = removeFromStrip(s.tabs, key, tabKey);
        return { tabs, next,
          parkedSplits: s.parkedSplits.filter(group => !splitMembers(group).includes(key)) };
      }

      async function closeCentral(viewId: PaneId, remove: boolean) {
        const initial = get(), pane = initial.panes[viewId];
        if (!pane.path) return;
        const current = claimPanes(paneIds);
        try { await saveLeavingDocument(initial.tree, pane.path); }
        catch (error) { if (current()) get().notify(String(error)); return; }
        if (!current() || get().panes[viewId].path !== pane.path || paneTabKey(get(), viewId) !== paneTabKey(initial, viewId)) return;
        const survivor = get().panes[otherPane(viewId)];
        const key = paneTabKey(initial, viewId)!;
        if (remove && survivor.path && !isHomepagePath(pane.path)) {
          // Leave the opposite pane and parked splits intact. Commit the
          // replacement and removal together, only after opening succeeds.
          const state = get();
          const reserved = new Set([...state.parkedSplits.flatMap(splitMembers), paneTabKey(state, otherPane(viewId))]);
          const available = state.tabs.filter(tab => !reserved.has(tabKey(tab)));
          const target = groupNeighbor(available, available.find(tab => tabKey(tab) === key), 1);
          await openPane(viewId, target?.path ?? 'home://' + crypto.randomUUID(), true,
            { replaceCurrent: true, tabId: target && tabKey(target) });
          return;
        }
        let next: string | null = null;
        set(s => {
          const closed = remove && key !== paneTabKey(s, otherPane(viewId)) ? removeCentralTab(s, key) : undefined;
          if (survivor.path) {
            const main = viewId === 'main' ? movePane(survivor, 'main') : survivor;
            cancelNavigation(viewId);
            return { ...(closed ? { tabs: closed.tabs, parkedSplits: closed.parkedSplits } : {}), panes: { main, split: emptyPane } };
          }
          next = closed?.next ? tabKey(closed.next) : null;
          return { tabs: closed?.tabs ?? s.tabs, parkedSplits: closed?.parkedSplits ?? s.parkedSplits,
            panes: { main: emptyPane, split: emptyPane } };
        });
        if (isPaneId(getActiveNavigationId())) activateNavigation('main');
        if (next) await get().showTab(next);
      }

      async function moveHistory(direction: -1 | 1) {
        const state = get(), viewId = state.currentViewId(), { history, histIndex } = historyFor(state, viewId);
        const target = history[histIndex + direction], current = history[histIndex];
        if (!target || !current) return;
        const captured = captureLocation(current.path, viewId);
        const updated = history.map((item, index) => index === histIndex && captured?.anchor !== undefined
          ? { ...captured, fragment: item.fragment } : item);
        set(s => historyPatch(s, viewId, updated, histIndex + direction));
        try { await get().navigate(target.path, { viewId, location: target, history: false }); }
        catch (error) { get().notify('恢复历史位置失败：' + String(error)); }
      }

      let backgroundQueue = Promise.resolve();
      async function followLink(target: string, origin: string, intent: LinkIntent, viewId: string) {
        if (get().vaultSessionStale) return;
        const background = intent.disposition === 'background';
        const generation = (linkGenerations.get(viewId) ?? 0) + 1;
        if (!background) linkGenerations.set(viewId, generation);
        try {
          const resolved = await resolveContentLink(target, origin);
          if (get().vaultSessionStale || (!background && linkGenerations.get(viewId) !== generation)) return;
          const { path } = resolved;
          if (resolved.status === 'ambiguous' || resolved.status === 'denied') {
            get().notify(resolved.status === 'ambiguous' ? '链接有歧义：' + target : '不允许打开该链接');
            return;
          }
          if (path) {
            const fragment = parseLinkTarget(target).fragment;
            await get().navigate(path, { ...intent, viewId, fragment });
          }
          else {
            if (isGlobalContentTarget(target)) { get().notify('未找到引用目标：' + target); return; }
            // Only append `.md` when the target has no extension at all — a target
            // like `Foo.canvas` must stay `Foo.canvas`, not become `Foo.canvas.md`.
            const destination = resolved.normalizedTarget ?? parseLinkTarget(target).path;
            const hasExt = /\.[^./]+$/.test(destination);
            const newPath = await newFilePath(hasExt ? destination : `${destination}.md`, origin);
            const { sharedApp } = await import('./plugins');
            await sharedApp.vault.create(newPath, `# ${target.replace(/\.md$/, '')}\n`, true);
            await get().navigate(newPath, { ...intent, viewId, fragment: parseLinkTarget(target).fragment });
          }
        } catch (error) {
          get().notify('打开链接失败：' + String(error));
        }
      }

      return ({
      tree: null,
      filePaths: [],
      lastFileChange: null,
      applyFileStat: (path, stat) => {
        const tree = patchFileStat(get().tree, path, stat);
        if (!tree) return false;
        set({ tree, lastFileChange: { path, stat } });
        return true;
      },
      loadTree: async () => {
        let tree: TreeNode, generation: number;
        do {
          await documents.pathsSettled();
          generation = documents.pathVersion;
          tree = await api.tree();
        } while (generation !== documents.pathVersion || generation % 2 !== 0);
        const paths = filePaths(tree), prior = get().filePaths;
        publishVirtualDocuments(tree);
        set({ tree, filePaths: paths.length === prior.length && paths.every((path, i) => path === prior[i]) ? prior : paths });
      },

      tabs: [], floatingWindows: [], rememberedFloatBounds: {}, panes: { main: emptyPane, split: emptyPane }, viewOptions: {}, tabPositions: {}, sidebarHistories: {},
      openFloatingWindow: async (path, options = {}) => {
        if (!canOpenWorkspaceContent(path)) return null;
        flushTabPositions();
        const ephemeral = isHomepagePath(path) || isWebViewerPath(path);
        const existing = !ephemeral
          ? get().floatingWindows.find(win => win.path === path)
          : undefined;
        if (existing) {
          if (options.bounds) get().updateFloatingWindowBounds(existing.id, options.bounds);
          get().focusFloatingWindow(existing.id);
          return existing.id;
        }
        await prepareWorkspaceDocument(get().tree, path);
        if (get().vaultSessionStale) return null;
        const state = get();
        // Re-check after async prepare to avoid duplicate windows on rapid double-click.
        const created = !ephemeral ? state.floatingWindows.find(win => win.path === path) : undefined;
        if (created) {
          if (options.bounds) get().updateFloatingWindowBounds(created.id, options.bounds);
          get().focusFloatingWindow(created.id);
          return created.id;
        }
        const viewport = currentFloatingViewport();
        const bounds = options.bounds
          ? clampFloatingBounds(options.bounds, viewport)
          : placeNewFloatingWindow(state.floatingWindows, viewport, options.anchor, state.rememberedFloatBounds[path]);
        const id = crypto.randomUUID();
        const win: FloatingWindow = {
          id,
          path,
          title: options.title ?? tabTitle(path),
          ...(options.group ? { groups: { [options.group]: nextGroupOrder([...state.tabs, ...state.floatingWindows], options.group) } } : {}),
          ...bounds,
          ...(isWebViewerPath(path) ? { webUrl: options.webUrl ?? '' } : {}),
        };
        set(s => ({
          floatingWindows: [...s.floatingWindows, win],
          ...(!ephemeral ? { rememberedFloatBounds: { ...s.rememberedFloatBounds, [path]: bounds } } : {}),
          recent: recentFiles(s, path),
        }));
        activateNavigation(floatingViewId(id));
        return id;
      },
      openFloatingAgent: async (options = {}) => {
        const pin = options.pin;
        const invalid = pin && pinError(pin);
        if (invalid) throw Error(invalid);
        if (get().vaultSessionStale) throw Error('仓库已切换，请重新加载应用后再试。');
        const active = pin?.path ?? get().currentPath() ?? '';
        const kind = workspaceContent(get().tree, active);
        const source = kind === 'folder' || kind === 'virtual' ? `${active}/_` : active;
        const base = (options.dir ?? await newFileFolder(source, true)).replace(/\/+$/, '');
        return openNewAgent(base, pin, path => get().openFloatingWindow(path, { anchor: options.anchor }));
      },
      floatTab: async (key, options = {}) => {
        flushTabPositions();
        const initial = get();
        const viewport = currentFloatingViewport();
        if (key.startsWith('sidebar:')) {
          const tab = initial.rightTabs.find(item => sidebarTabKey(item) === key);
          if (!tab) return null;
          const path = sidebarFilePath(tab) ?? (tab.type === 'graph' ? GRAPH_PATH
            : tab.type === 'empty' ? 'home://' + crypto.randomUUID()
            : tab.type === 'webviewer' ? 'webviewer://' + crypto.randomUUID() : null);
          if (!path || !canOpenWorkspaceContent(path)) return null;
          await prepareWorkspaceDocument(get().tree, path);
          const s = get();
          if (!s.rightTabs.some(item => item.id === tab.id)) return null;
          const existing = !isHomepagePath(path) && !isWebViewerPath(path)
            ? s.floatingWindows.find(win => win.path === path)
            : undefined;
          const id = existing?.id ?? crypto.randomUUID();
          const fKey = floatingViewId(id);
          const remembered = s.rememberedFloatBounds[key] ?? s.rememberedFloatBounds[path];
          const bounds = options.bounds
            ? clampFloatingBounds(options.bounds, viewport)
            : placeNewFloatingWindow(s.floatingWindows, viewport, options.anchor, remembered);
          const win: FloatingWindow = existing ? { ...existing, ...bounds } : {
            id,
            path,
            title: tab.title,
            ...bounds,
            ...(tab.type === 'webviewer' ? { webUrl: tab.state.url ?? '' } : {}),
            ...restoreTabGrouping(tab),
          };
          set(state => {
            const { [key]: prevView, ...viewOptions } = state.viewOptions;
            if (prevView) viewOptions[fKey] = prevView;
            const { [key]: prevPos, ...tabPositions } = state.tabPositions;
            if (prevPos) tabPositions[fKey] = prevPos;
            const floatingWindows = existing
              ? [...state.floatingWindows.filter(w => w.id !== existing.id), win]
              : [...state.floatingWindows, win];
            return {
              ...detachSidebar(state, tab),
              floatingWindows,
              rememberedFloatBounds: { ...state.rememberedFloatBounds, [path]: bounds },
              viewOptions,
              tabPositions,
            };
          });
          cancelNavigation(key);
          activateNavigation(fKey);
          return id;
        }
        const tab = initial.tabs.find(item => tabKey(item) === key);
        if (!tab || !canOpenWorkspaceContent(tab.path)) return null;
        await prepareWorkspaceDocument(get().tree, tab.path);
        const s = get();
        const currentTab = s.tabs.find(item => tabKey(item) === key);
        if (!currentTab) return null;
        const path = currentTab.path;
        const existing = !isHomepagePath(path) && !isWebViewerPath(path)
          ? s.floatingWindows.find(win => win.path === path)
          : undefined;
        const id = existing?.id ?? crypto.randomUUID();
        const fKey = floatingViewId(id);
        const remembered = s.rememberedFloatBounds[key] ?? s.rememberedFloatBounds[path];
        const bounds = options.bounds
          ? clampFloatingBounds(options.bounds, viewport)
          : placeNewFloatingWindow(s.floatingWindows, viewport, options.anchor, remembered);
        const win: FloatingWindow = existing ? { ...existing, ...bounds } : {
          id,
          path,
          title: currentTab.title,
          ...bounds,
          ...(isWebViewerPath(path) ? { webUrl: currentTab.webUrl ?? '' } : {}),
          ...restoreTabGrouping(currentTab),
        };
        let nextCentralKey: string | null = null;
        set(state => {
          const { tabs, next, parkedSplits } = removeCentralTab(state, key);
          const { [key]: prevView, ...viewOptions } = state.viewOptions;
          if (prevView) viewOptions[fKey] = prevView;
          const { [key]: prevPos, ...tabPositions } = state.tabPositions;
          if (prevPos) tabPositions[fKey] = prevPos;
          const inMain = paneTabKey(state, 'main') === key;
          const inSplit = paneTabKey(state, 'split') === key;
          let panes = state.panes;
          if (inMain && state.panes.split.path) {
            panes = { main: movePane(state.panes.split, 'main'), split: emptyPane };
          } else if (inSplit) {
            panes = { main: state.panes.main, split: emptyPane };
          } else if (inMain) {
            panes = { main: emptyPane, split: emptyPane };
            nextCentralKey = next ? tabKey(next) : null;
          }
          const floatingWindows = existing
            ? [...state.floatingWindows.filter(w => w.id !== existing.id), win]
            : [...state.floatingWindows, win];
          return {
            tabs,
            parkedSplits,
            panes,
            floatingWindows,
            ...(!isHomepagePath(path) && !isWebViewerPath(path) ? { rememberedFloatBounds: { ...state.rememberedFloatBounds, [path]: bounds } } : {}),
            viewOptions,
            tabPositions,
            selectedTabs: state.selectedTabs.filter(item => item !== key),
          };
        });
        if (nextCentralKey) {
          await get().showTab(nextCentralKey);
        }
        if (get().floatingWindows.some(item => item.id === id)) activateNavigation(fKey);
        return id;
      },
      dockFloatingWindow: async (id, options = {}) => {
        flushTabPositions();
        const s = get();
        const win = s.floatingWindows.find(item => item.id === id);
        if (!win) return null;
        const fKey = floatingViewId(id);
        const savedBounds: FloatingBounds = { x: win.x, y: win.y, width: win.width, height: win.height };
        let targetKey = '';
        set(state => {
          const current = state.floatingWindows.find(item => item.id === id);
          if (!current) return {};
          const floatingWindows = state.floatingWindows.filter(item => item.id !== id);
          const tabs = [...state.tabs];
          const existing = !isHomepagePath(current.path) && !isWebViewerPath(current.path)
            ? tabs.find(tab => tab.path === current.path)
            : undefined;
          let targetTab: Tab;
          if (existing) {
            targetTab = existing;
            if (options.before && tabKey(existing) !== options.before) {
              const fromIdx = tabs.indexOf(existing);
              if (fromIdx >= 0) {
                tabs.splice(fromIdx, 1);
                const toIdx = tabs.findIndex(tab => tabKey(tab) === options.before);
                tabs.splice(toIdx < 0 ? tabs.length : toIdx, 0, existing);
              }
            }
          } else {
            targetTab = {
              path: current.path,
              title: current.title,
              ...(isWebViewerPath(current.path) ? { webUrl: current.webUrl ?? '' } : {}),
              ...restoreTabGrouping(current),
            };
            const toIdx = options.before ? tabs.findIndex(tab => tabKey(tab) === options.before) : -1;
            tabs.splice(toIdx < 0 ? tabs.length : toIdx, 0, targetTab);
          }
          targetKey = tabKey(targetTab);
          const { [fKey]: prevView, ...viewOptions } = state.viewOptions;
          if (prevView) viewOptions[targetKey] = prevView;
          const { [fKey]: prevPos, ...tabPositions } = state.tabPositions;
          if (prevPos) tabPositions[targetKey] = prevPos;
          const { [fKey]: _, ...sidebarHistories } = state.sidebarHistories;
          return {
            tabs,
            floatingWindows,
            rememberedFloatBounds: { ...state.rememberedFloatBounds, [current.path]: savedBounds, [targetKey]: savedBounds },
            viewOptions,
            tabPositions,
            sidebarHistories,
          };
        });
        if (!targetKey) return null;
        cancelNavigation(fKey);
        if (options.activate) {
          await get().showTab(targetKey);
        } else {
          if (getActiveNavigationId() === fKey) {
            const top = get().floatingWindows.at(-1);
            activateNavigation(top ? floatingViewId(top.id) : 'main');
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('shale-tab-docked', { detail: { key: targetKey } }));
          }
        }
        return targetKey;
      },
      focusFloatingWindow: (id) => {
        const s = get();
        const win = s.floatingWindows.find(item => item.id === id);
        if (!win) return;
        if (s.floatingWindows.at(-1)?.id !== id) {
          set(state => ({
            floatingWindows: [...state.floatingWindows.filter(item => item.id !== id), win],
          }));
        }
        activateNavigation(floatingViewId(id));
      },
      updateFloatingWindowBounds: (id, bounds, options) => {
        const viewport = currentFloatingViewport();
        const clamped = clampFloatingBounds(bounds, viewport);
        const remember = options?.remember !== false;
        set(state => {
          const win = state.floatingWindows.find(item => item.id === id);
          if (!win) return {};
          if (win.x === clamped.x && win.y === clamped.y && win.width === clamped.width && win.height === clamped.height) return {};
          return {
            floatingWindows: state.floatingWindows.map(item => item.id === id ? { ...item, ...clamped } : item),
            ...(remember && !isHomepagePath(win.path) && !isWebViewerPath(win.path)
              ? { rememberedFloatBounds: { ...state.rememberedFloatBounds, [win.path]: clamped } }
              : {}),
          };
        });
      },
      closeFloatingWindow: async (id) => {
        const win = get().floatingWindows.find(item => item.id === id);
        if (!win) return;
        const closingPath = win.path;
        flushTabPositions();
        try { await saveLeavingDocument(get().tree, closingPath); }
        catch (error) { get().notify(String(error)); return; }
        const fKey = floatingViewId(id);
        cancelNavigation(fKey);
        set(state => {
          const current = state.floatingWindows.find(item => item.id === id);
          if (!current || current.path !== closingPath) return {};
          const floatingWindows = state.floatingWindows.filter(item => item.id !== id);
          const { [fKey]: _v, ...viewOptions } = state.viewOptions;
          const { [fKey]: _p, ...tabPositions } = state.tabPositions;
          const { [fKey]: _h, ...sidebarHistories } = state.sidebarHistories;
          return { floatingWindows, viewOptions, tabPositions, sidebarHistories };
        });
        if (getActiveNavigationId() === fKey) {
          const next = get().floatingWindows.at(-1);
          activateNavigation(next ? floatingViewId(next.id) : 'main');
        }
      },
      setTabPosition: (key, position) => {
        if (!key) return;
        const clean = position ? sanitizeTabPosition(position) : undefined;
        set(s => {
          const open = key.startsWith('sidebar:')
            ? s.rightTabs.some(tab => sidebarTabKey(tab) === key)
            : isFloatingViewId(key)
              ? s.floatingWindows.some(win => floatingViewId(win.id) === key)
              : s.tabs.some(tab => tabKey(tab) === key);
          if (!open) return s;
          const current = Object.hasOwn(s.tabPositions, key) ? s.tabPositions[key] : undefined;
          if (tabPositionsEqual(current, clean)) return s;
          if (!clean) {
            const { [key]: _, ...rest } = s.tabPositions;
            return { tabPositions: rest };
          }
          return { tabPositions: { ...s.tabPositions, [key]: clean } };
        });
      },
      addGroupMember: async (view, color, floating = false) => {
        const source = viewKey(get(), view);
        if (!source) return;
        const strip = tabStripFor(get(), source);
        const origin = get().currentPath(view);
        const current = () => viewKey(get(), view) === source && get().currentPath(view) === origin;
        const publish = async (path: string) => {
          if (floating) {
            await get().openFloatingWindow(path, { group: color });
          } else if (strip === 'center') {
            if (!isPaneId(view) || !await openPane(view, path, true)) return;
            if (color) get().setTabGroup([path], color);
          } else {
            const home = isHomepagePath(path);
            const id = await get().openSidebarTab(strip, home ? 'empty' : 'markdown', home ? {} : { file: path });
            if (id && color) get().setTabGroup(['sidebar:' + id], color);
          }
        };
        if (origin && isChat(origin)) {
          const folder = origin.slice(0, Math.max(0, origin.lastIndexOf('/')));
          await openNewAgent(folder, undefined, publish, current);
        } else await publish('home://' + crypto.randomUUID());
      },
      reorderGroup: (from, to, color) => set(s => {
        const strip = tabStripFor(s, from);
        if (strip === 'center') return { tabs: moveGroupMember(s.tabs, tabKey, color, from, to) };
        const tabs = moveGroupMember(s.rightTabs.filter(t => tabSide(t) === strip), sidebarTabKey, color, from, to);
        let index = 0;
        return { rightTabs: s.rightTabs.map(tab => tabSide(tab) === strip ? tabs[index++] : tab) };
      }),
      selectedTabs: [],
      setSelectedTabs: selectedTabs => set(s => selectedTabs.length === s.selectedTabs.length && selectedTabs.every((key, i) => key === s.selectedTabs[i]) ? s : { selectedTabs }),
      setTabGroup: (keys, color, remove) => set(s => ({
        tabs: groupTabs(s.tabs, keys, tabKey, color, remove),
        rightTabs: (['left', 'right'] as const).flatMap(side => groupTabs(s.rightTabs.filter(tab => (tab.side ?? 'right') === side), keys, tab => 'sidebar:' + tab.id, color, remove)),
      })),
      selectTabGroup: (key, color) => set(s => {
        const strip = tabStripFor(s, key);
        const tab: TabProperties | undefined = tabStrip(s, strip).find(entry => entry.key === key)?.tab;
        if (tab?.groups?.[color] === undefined || visibleGroup(tab)?.id === color) return s;
        const select = <T extends TabProperties>(item: T) => item === tab ? { ...item, activeGroup: color } : item;
        return strip === 'center' ? { tabs: s.tabs.map(select) } : { rightTabs: s.rightTabs.map(select) };
      }),
      swapGroupedTab: async direction => {
        const state = get(), view = state.currentViewId();
        const key = viewKey(state, view);
        if (!key) return;
        const strip = tabStrip(state, tabStripFor(state, key));
        const current = strip.find(entry => entry.key === key);
        const target = groupNeighbor(strip.map(entry => entry.tab), current?.tab, direction);
        const entry = strip.find(item => item.tab === target);
        if (!entry || !current) return;
        await state.showGroupMember(view, entry.key, visibleGroup(current.tab)?.id);
      },
      showGroupMember: async (view, key, color) => {
        const state = get();
        if (viewKey(state, view) === key) return;
        if (isPaneId(view) && state.panes.split.path) await state.replacePane(view, key);
        else await state.showTab(key);
        if (color) state.selectTabGroup(key, color);
      },
      duplicateTab: async key => {
        if (key.startsWith('sidebar:')) {
          const source = get().rightTabs.find(tab => 'sidebar:' + tab.id === key);
          if (!source) return;
          const id = await get().openSidebarTab(source.side ?? 'right', source.type, structuredClone(source.state));
          if (!id) return;
          set(s => { const copy = s.rightTabs.find(tab => tab.id === id); if (!copy) return {};
            const tabs = s.rightTabs.filter(tab => tab.id !== id), at = tabs.findIndex(tab => tab.id === source.id);
            tabs.splice(at + 1, 0, { ...copy, title: source.title, icon: source.icon }); return { rightTabs: tabs }; });
          activateNavigation('sidebar:' + id);
          return;
        }
        const source = get().tabs.find(tab => tabKey(tab) === key);
        if (!source) return;
        await saveLeavingDocument(get().tree, get().panes.main.path);
        if (!get().tabs.some(tab => tabKey(tab) === key && tab.path === source.path)) return;
        const path = isWebViewerPath(source.path) ? `webviewer://${crypto.randomUUID()}` : isHomepagePath(source.path) ? `home://${crypto.randomUUID()}` : source.path;
        const copy: Tab = { path, title: source.title, ...(source.webUrl === undefined ? {} : { webUrl: source.webUrl }),
          ...(path === source.path ? { id: `tab:${crypto.randomUUID()}` } : {}) };
        set(s => { const tabs = [...s.tabs], at = tabs.findIndex(tab => tabKey(tab) === key); tabs.splice(at + 1, 0, copy); return { tabs }; });
        await get().showTab(tabKey(copy));
      },
      currentViewId: () => {
        const id = getActiveNavigationId(), s = get();
        if (id === 'split') return s.panes.split.path ? id : 'main';
        if (isFloatingViewId(id)) {
          return s.floatingWindows.some(win => floatingViewId(win.id) === id) ? id : 'main';
        }
        if (id.startsWith('sidebar:')) {
          const tab = s.rightTabs.find(tab => 'sidebar:' + tab.id === id);
          return tab && ((tab.side === 'left' ? s.leftOpen && s.leftActiveId === tab.id : s.rightOpen && s.rightActiveId === tab.id)) ? id : 'main';
        }
        return 'main';
      },
      currentPath: (viewId) => {
        const s = get(), id = viewId ?? s.currentViewId();
        if (isPaneId(id)) return s.panes[id].path;
        if (isFloatingViewId(id)) return s.floatingWindows.find(win => floatingViewId(win.id) === id)?.path ?? null;
        return s.rightTabs.find(tab => 'sidebar:' + tab.id === id)?.state.file ?? null;
      },
      recordNavigation: (before, after) => {
        if (before.viewId !== after.viewId) before = { path: after.path, viewId: after.viewId };
        set(state => {
          const stack = historyFor(state, after.viewId);
          const history = stack.history.slice(0, stack.histIndex + 1);
          const current = history.at(-1);
          if (current?.path === after.path && current.viewId === after.viewId && current.anchor === undefined
            && (before.path !== after.path || before.viewId !== after.viewId)) history[history.length - 1] = after;
          else {
            if (isHomepagePath(before.path)) {
              if (history.at(-1)?.path === before.path) history.pop();
            } else if (history.length) history[history.length - 1] = before; else history.push(before);
            if (before.path !== after.path || before.viewId !== after.viewId || before.anchor !== after.anchor || before.head !== after.head) history.push(after);
          }
          return historyPatch(state, after.viewId, history.slice(-100), Math.min(history.length, 100) - 1);
        });
      },
      navigate: async (path, request = {}) => {
        if (request.disposition === 'background') {
          if (!canOpenWorkspaceContent(path)) return;
          const { fragment, line } = request;
          const tab: Tab = { path, title: tabTitle(path), id: 'tab:' + crypto.randomUUID() };
          if ((/\.(md|markdown)$/i.test(path) && (fragment || line !== undefined)) || parsePagedReference(path, fragment ?? '')) tab.initialTarget = { fragment, line };
          set(state => ({ tabs: [...state.tabs, tab] }));
          return;
        }
        const source = request.source;
        let viewId = request.viewId ?? (source ? contextOf(source).navigationId : undefined) ?? get().currentViewId();
        const origin = source ? contextOf(source).sourcePath : get().currentPath(viewId) ?? path;
        const before = captureLocation(origin, viewId, source);
        if (request.disposition === 'side') viewId = viewId === 'split' || !get().panes.main.path ? 'main' : 'split';
        if (isFloatingViewId(viewId) && request.disposition !== 'sidebar') {
          const win = get().floatingWindows.find(item => floatingViewId(item.id) === viewId);
          if (!win) {
            viewId = 'main';
            if (!await openPane('main', path, false)) return;
          } else if (win.path === path) {
            get().focusFloatingWindow(win.id);
          } else {
            if (isChat(win.path)) {
              // Citations clicked inside a floating Agent chat open in the workspace behind it.
              viewId = 'main';
              if (!await openPane('main', path, false)) return;
            } else {
              await get().openFile(path, false, viewId);
              if (get().currentPath(viewId) !== path) return;
            }
          }
        } else if (isPaneId(viewId) && request.disposition !== 'sidebar') {
          if (!await openPane(viewId, path, false)) return;
        } else {
          const tab = get().rightTabs.find(tab => 'sidebar:' + tab.id === viewId);
          const id = await get().openSidebarTab(tab?.side ?? 'right', sidebarFileType(path), { file: path },
            request.disposition === 'sidebar' ? undefined : tab?.id);
          if (!id) return;
          viewId = 'sidebar:' + id;
          activateNavigation(viewId);
        }
        if (request.location?.mode) get().setViewMode(request.location.mode, viewId);
        if (!/\.(md|markdown)$/i.test(path) && !parsePagedReference(path, request.fragment ?? request.location?.fragment ?? '')) {
          if (request.history !== false) get().recordNavigation(before, { path, viewId });
          return;
        }
        const result = await navigateTo(path, { ...request, viewId, history: false });
        if (result.status === 'opened' && request.history !== false) get().recordNavigation(before, result.location);
      },
      goBack: () => moveHistory(-1),
      goForward: () => moveHistory(1),
      vaultSessionStale: false,
      defaultViewMode: 'live',
      setViewMode: (mode, viewId = get().currentViewId(), key = viewKey(get(), viewId) ?? undefined) => set(s => key
        ? { viewOptions: { ...s.viewOptions, [key]: { ...s.viewOptions[key], mode } } }
        : { defaultViewMode: mode }),
      setPdfToolbarOpen: (toolbarOpen, viewId = get().currentViewId(), key = viewKey(get(), viewId) ?? undefined) => set(s => {
        return key ? { viewOptions: { ...s.viewOptions, [key]: { ...s.viewOptions[key], toolbarOpen } } } : {};
      }),
      togglePdfToolbar: (viewId = get().currentViewId()) => get().setPdfToolbarOpen(!toolbarOpenFor(get(), viewId), viewId),
      boardPapers: {},
      rememberBoardPaper: (path, paper) => set(state => {
        const old = state.boardPapers[path] ?? initialPaper;
        if (old.width >= paper.width && old.height >= paper.height) return state;
        const width = Math.max(old.width, paper.width), height = Math.max(old.height, paper.height);
        return { boardPapers: { ...state.boardPapers, [path]: { width, height } } };
      }),
      boardCameras: {},
      rememberBoardCamera: (path, camera) => set(state => {
        const old = state.boardCameras[path];
        if (old && old.x === camera.x && old.y === camera.y && old.z === camera.z) return state;
        return { boardCameras: { ...state.boardCameras, [path]: camera } };
      }),
      boardZoomLocked: false,
      setBoardZoomLocked: (boardZoomLocked) => set(state => state.boardZoomLocked === boardZoomLocked ? state : { boardZoomLocked }),
      pdfDarkOverrides: {},
      setPdfDark: (path, dark) => set(state => Object.hasOwn(state.pdfDarkOverrides, path) && state.pdfDarkOverrides[path] === dark ? state
        : { pdfDarkOverrides: { ...state.pdfDarkOverrides, [path]: dark } }),

      expanded: [],
      toggleFolder: (path) =>
        set((s) => ({
          expanded: s.expanded.includes(path)
            ? s.expanded.filter((p) => p !== path)
            : [...s.expanded, path],
        })),
      setExpanded: (paths) => set({ expanded: paths }),
      treeSort: 'name-asc',
      setTreeSort: (treeSort) => set({ treeSort }),

      splitDirection: 'right',
      openToSide: async (key, direction) => {
        const state = get(), tab = state.tabs.find(item => tabKey(item) === key);
        if (direction && paneTabKey(state, 'split') === key) { set({ splitDirection: direction }); return; }
        await openPane(state.panes.main.path ? 'split' : 'main', tab?.path ?? key, true, { tabId: tab && key }, direction);
      },
      closeSplit: () => closeCentral('split', false),
      splitWithHomepage: async (key, direction) => {
        if (key && key !== paneTabKey(get())) {
          await get().showTab(key);
          if (paneTabKey(get()) !== key) return;
        }
        if (direction) set({ splitDirection: direction });
        await get().openHomepage('split');
      },
      parkedSplits: [],
      showTab: async key => {
        const s = get();
        if (key.startsWith('sidebar:')) { s.selectRightTab(key.slice(8)); return; }
        if (isFloatingViewId(key)) { s.focusFloatingWindow(floatingIdFromView(key)); return; }
        const tab = s.tabs.find(tab => tabKey(tab) === key), path = tab?.path ?? key;
        if (s.panes.split.path && (key === paneTabKey(s) || key === paneTabKey(s, 'split'))) {
          claimPanes(paneIds);
          activateNavigation(key === paneTabKey(s) ? 'main' : 'split'); return;
        }
        await s.openFile(path, true, 'main', { tabId: tab ? key : undefined, parkSplit: !!s.panes.split.path });
      },
      replacePane: async (viewId, key) => {
        const s = get(), opposite = otherPane(viewId), old = paneTabKey(s, viewId), other = paneTabKey(s, opposite);
        const target = s.tabs.find(tab => tabKey(tab) === key);
        if (!s.panes.split.path || !old || !other || old === key || !target || !canOpenWorkspaceContent(target.path)) return;
        const reorder = (state: AppState) => {
          const tabs = arrangeTabUnits(state.tabs, [], [key], [old], 'swap');
          return tabs ? { tabs } : {};
        };
        if (key === other) {
          claimPanes(paneIds);
          cancelNavigation(viewId); cancelNavigation(opposite);
          set(st => ({ ...reorder(st), panes: { ...st.panes, [viewId]: movePane(st.panes[opposite], viewId),
            [opposite]: movePane(st.panes[viewId], opposite) } }));
        } else {
          if (!await openPane(viewId, target.path, true, { tabId: key })) return;
          set(reorder);
        }
        activateNavigation(viewId);
      },
      swapTabs: async (source, target) => {
        if (source === target) return;
        let s = get();
        const visible = visibleSplit(s);
        const parked = s.parkedSplits.find(group => splitMembers(group).some(key => key === source || key === target));
        const pair = visible?.some(key => key === source || key === target) ? visible : parked ? splitMembers(parked) : null;
        const member = pair?.includes(source) ? source : pair?.includes(target) ? target : null;
        const other = member === source ? target : source;
        if (s.parkedSplits.some(group => (!parked || group !== parked || visible === pair) && splitMembers(group).includes(other))) return;
        if (member && parked && pair !== visible) {
          await get().showTab(member); s = get();
          if (paneTabKey(s) !== parked.mainId || paneTabKey(s, 'split') !== parked.sideId) return;
        }
        if (s.panes.split.path && member) {
          const view = member === paneTabKey(s) ? 'main' : 'split';
          await get().replacePane(view, member === source ? target : source);
        } else get().arrangeTabs([source], [target], 'swap');
      },
      arrangeTabs: (source, target, mode) => set(s => {
        const visible = visibleSplit(s);
        const pairs = [...(visible ? [visible] : []), ...s.parkedSplits.map(splitMembers)];
        const tabs = arrangeTabUnits(s.tabs, pairs, source, target, mode);
        return tabs ? { tabs } : {};
      }),
      moveSidebarToCenter: async (key, target, before) => {
        const s = get(), tab = s.rightTabs.find(item => sidebarTabKey(item) === key);
        if (!tab) return;
        const path = sidebarFilePath(tab) ?? (tab.type === 'graph' ? GRAPH_PATH
          : tab.type === 'empty' ? 'home://' + crypto.randomUUID()
          : tab.type === 'webviewer' ? 'webviewer://' + crypto.randomUUID() : null);
        if (!path) return;
        const direction = target === 'right' || target === 'down' ? target : undefined;
        const pane = s.panes.main.path && (direction || target === 'split') ? 'split' : 'main';
        const tabId = s.tabs.some(t => t.path === path) ? 'tab:' + crypto.randomUUID() : path;
        const current = paneTabKey(s, pane);
        const insert = before ?? (s.panes.split.path && target !== 'tabs' ? current ?? undefined : undefined);
        if (await openPane(pane, path, true, { tabId, parkSplit: target === 'tabs' },
          direction, { tab, before: insert })) cancelNavigation(key);
      },
      arrangeSidebarTabs: (side, source, target, mode) => set(s => {
        const old = s.rightTabs.filter(tab => tabSide(tab) === side);
        const tabs = arrangeTabUnits(old, [], [source], target ? [target] : null, mode, sidebarTabKey);
        if (!tabs) return {};
        let index = 0;
        return { rightTabs: s.rightTabs.map(tab => tabSide(tab) === side ? tabs[index++] : tab) };
      }),
      closePane: viewId => closeCentral(viewId, true),

      recent: [],
      removeRecent: (path) => set((s) => ({ recent: s.recent.filter((p) => p !== path) })),
      movePath: null,
      setMovePath: (path) => set({ movePath: path }),

      selected: [],
      setSelected: (selected) => set({ selected }),
      selectAnchor: null,
      setSelectAnchor: (selectAnchor) => set({ selectAnchor }),
      clipboard: null,
      setClipboard: (c) => set({ clipboard: c }),
      bookmarks: [],
      toggleBookmark: (path) =>
        set((s) => ({
          bookmarks: s.bookmarks.includes(path)
            ? s.bookmarks.filter((p) => p !== path)
            : [...s.bookmarks, path],
        })),

      leftPanel: 'files',
      setLeftPanel: (p) => set({ leftPanel: p, leftActiveId: null, leftOpen: true }),
      rightPanel: 'backlinks',
      setRightPanel: (p) => set({ rightPanel: p, rightActiveId: null, rightOpen: true }),
      rightTabs: [],
      rightActiveId: null,
      leftActiveId: null,
      openRightTab: (type, state = {}, id) => get().openSidebarTab(get().rightTabs.find(tab => tab.id === id)?.side ?? 'right', type, state, id),
      openSidebarTab: async (side, type, state = {}, id) => {
        const tab = { ...sidebarTab(type, state, id), side, ...restoreTabGrouping(get().rightTabs.find(tab => tab.id === id) ?? {}) };
        cancelNavigation('sidebar:' + tab.id, state.file);
        const generation = ++rightGeneration;
        rightGenerations.set(tab.id, generation);
        const previous = get().rightTabs.find(item => item.id === tab.id);
        try {
          if (type !== previous?.type || state.file !== previous?.state.file) await saveLeavingDocument(get().tree, previous && sidebarFilePath(previous));
          const path = sidebarFilePath(tab);
          if (path && !canOpenWorkspaceContent(path)) throw new Error('当前宿主无法打开此内容');
          if (path) await prepareWorkspaceDocument(get().tree, path);
        } catch (error) {
          if (rightGenerations.get(tab.id) === generation) {
            rightGenerations.delete(tab.id);
            get().notify(String(error));
          }
          return null;
        }
        if (rightGenerations.get(tab.id) !== generation) return null;
        set(s => ({ rightTabs: s.rightTabs.some(item => item.id === tab.id)
          ? s.rightTabs.map(item => item.id === tab.id ? tab : item) : [...s.rightTabs, tab],
          ...(side === 'left' ? { leftActiveId: tab.id, leftOpen: true } : { rightActiveId: tab.id, rightOpen: true }) }));
        rightGenerations.delete(tab.id);
        activateNavigation('sidebar:' + tab.id);
        return tab.id;
      },
      updateRightTab: (id, patch) => set(s => ({ rightTabs: s.rightTabs.map(tab => tab.id === id ? { ...tab, ...patch } : tab) })),
      selectRightTab: (id) => {
        flushTabPositions();
        set(s => {
          const tab = s.rightTabs.find(tab => tab.id === id);
          if (tab) activateNavigation('sidebar:' + id);
          return !tab ? {} : tab.side === 'left' ? { leftActiveId: id, leftOpen: true } : { rightActiveId: id, rightOpen: true };
        });
      },
      closeRightTab: async (id) => {
        const generation = ++rightGeneration;
        rightGenerations.set(id, generation);
        const tab = get().rightTabs.find(tab => tab.id === id);
        try { await saveLeavingDocument(get().tree, tab && sidebarFilePath(tab)); }
        catch (error) {
          if (rightGenerations.get(id) === generation) rightGenerations.delete(id);
          get().notify(String(error)); return;
        }
        if (rightGenerations.get(id) !== generation) return;
        set(s => {
          const current = s.rightTabs.find(tab => tab.id === id);
          if (current?.type !== tab?.type || current?.state.file !== tab?.state.file) return {};
          if (!tab) return {};
          const patch = detachSidebar(s, tab);
          const next = tab.side === 'left' ? patch.leftActiveId : patch.rightActiveId;
          if (getActiveNavigationId() === 'sidebar:' + id) activateNavigation(next ? 'sidebar:' + next : 'main');
          return patch;
        });
        rightGenerations.delete(id);
      },
      searchQuery: '',
      searchFor: (q) => set({ searchQuery: q, leftPanel: 'search', leftActiveId: null, leftOpen: true }),
      leftOpen: true,
      rightOpen: true,
      toggleLeft: () => set((s) => ({ leftOpen: !s.leftOpen })),
      toggleRight: () => set((s) => ({ rightOpen: !s.rightOpen })),
      mobileDrawer: null,
      setMobileDrawer: (d) => set({ mobileDrawer: d }),

      paletteOpen: false,
      paletteMode: 'all',
      paletteRightTab: null,
      pickRightNote: (id) => set({ paletteOpen: true, paletteMode: 'files', paletteRightTab: id }),
      setPalette: (v, mode = 'all') => set({ paletteOpen: v, paletteMode: mode, paletteRightTab: null }),
      settingsOpen: false,
      setSettings: (v) => set({ settingsOpen: v }),
      trashOpen: false,
      setTrash: (v) => set({ trashOpen: v }),
      setGraph: (v) => {
        if (v) {
          const state = get(), viewId = state.currentViewId();
          void (viewId === 'main' && !isHomepagePath(state.panes.main.path) ? state.showTab(GRAPH_PATH) : state.openFile(GRAPH_PATH, true, viewId))
            .catch(error => state.notify(String(error)));
        }
        else get().closeTab(GRAPH_PATH);
      },
      graphSettings: DEFAULT_GRAPH_SETTINGS,
      setGraphSettings: (patch) =>
        set((s) => ({ graphSettings: { ...s.graphSettings, ...patch } })),
      resetGraphSettings: () => set({ graphSettings: DEFAULT_GRAPH_SETTINGS }),

      contextMenu: null,
      openContextMenu: (m) => set({ contextMenu: m }),
      closeContextMenu: () => set({ contextMenu: null }),

      versionHistoryPath: null,
      setVersionHistory: (path) => set({ versionHistoryPath: path }),
      revealInTree: (path) => {
        // Expand every ancestor folder so the file's row is rendered, open the
        // Files panel, then let FileTree scroll the now-visible row into view.
        const segs = path.split('/');
        segs.pop();
        const ancestors: string[] = [];
        let acc = '';
        for (const s of segs) {
          acc = acc ? `${acc}/${s}` : s;
          ancestors.push(acc);
        }
        set((st) => ({
          expanded: Array.from(new Set([...st.expanded, ...ancestors])),
          leftPanel: 'files',
          leftActiveId: null,
          leftOpen: true,
        }));
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('wo-reveal-file', { detail: { path } }));
        }, 60);
      },

      toast: '',
      toastBusy: false,
      toastPersistent: false,
      dismissToast: () => dismissCurrentToast?.(),
      notify: (msg, ms = 2500, options) => {
        const dismiss = () => {
          if (dismissCurrentToast !== dismiss) return;
          dismissCurrentToast = undefined;
          set({ toast: '', toastBusy: false, toastPersistent: false });
        };
        dismissCurrentToast = dismiss;
        set({ toast: msg, toastBusy: Boolean(options?.busy), toastPersistent: ms === 0 && !options?.busy });
        if (ms > 0) window.setTimeout(dismiss, ms);
        return dismiss;
      },

      // A central new tab is shown alone and leaves a split group intact, like selecting another tab;
      // only splitWithHomepage asks for a Homepage inside the split.
      openHomepage: async (viewId, floating = false) => {
        const path = `home://${crypto.randomUUID()}`;
        if (floating) {
          await get().openFloatingWindow(path);
          return;
        }
        const id = viewId ?? get().currentViewId();
        return id.startsWith('sidebar:') || isFloatingViewId(id) || viewId === 'split' ? get().openFile(path, true, id) : get().showTab(path);
      },
      openFile: async (path, recordHistory = true, viewId = get().currentViewId(), options) => {
        if (isPaneId(viewId)) { await openPane(viewId, path, recordHistory, options); return; }
        if (!canOpenWorkspaceContent(path)) return;
        if (isFloatingViewId(viewId)) {
          const win = get().floatingWindows.find(item => floatingViewId(item.id) === viewId);
          if (!win) return;
          const origin = win.path, before = origin ? captureLocation(origin, viewId) : undefined;
          if (origin !== path) {
            try {
              await saveLeavingDocument(get().tree, origin);
              await prepareWorkspaceDocument(get().tree, path);
            } catch (error) {
              get().notify(String(error));
              return;
            }
          }
          set(s => {
            if (!s.floatingWindows.some(item => item.id === win.id)) return {};
            const { history, histIndex } = pushHistory(s, path, recordHistory, viewId, before);
            return {
              floatingWindows: s.floatingWindows.map(item => item.id === win.id
                ? { ...item, path, title: tabTitle(path), ...(isWebViewerPath(path) ? { webUrl: '' } : { webUrl: undefined }) }
                : item),
              recent: recentFiles(s, path),
              ...historyPatch(s, viewId, history, histIndex),
            };
          });
          activateNavigation(viewId);
          return;
        }
        const origin = get().currentPath(viewId), before = origin ? captureLocation(origin, viewId) : undefined;
        const tab = get().rightTabs.find(tab => 'sidebar:' + tab.id === viewId);
        if (!tab) return;
        const type = isHomepagePath(path) ? 'empty' : path === GRAPH_PATH ? 'graph' : sidebarFileType(path);
        if (!await get().openSidebarTab(tab.side ?? 'right', type, { file: path }, tab.id)) return;
        activateNavigation(viewId);
        set(s => {
          const { history, histIndex } = pushHistory(s, path, recordHistory, viewId, before);
          return { recent: recentFiles(s, path), ...historyPatch(s, viewId, history, histIndex) };
        });
      },

      openWikilink: (target, sourcePath, intent = {}) => {
        const viewId = intent.viewId ?? (intent.source ? contextOf(intent.source).navigationId : undefined) ?? get().currentViewId();
        const origin = sourcePath ?? get().currentPath(viewId) ?? '';
        const open = () => followLink(target, origin, intent, viewId);
        if (intent.disposition !== 'background') return open();
        // A later click must neither cancel an earlier append nor overtake it.
        backgroundQueue = backgroundQueue.then(open, open);
        return backgroundQueue;
      },

      closeTab: async key => {
        if (key.startsWith('sidebar:')) return get().closeRightTab(key.slice(8));
        if (isFloatingViewId(key)) return get().closeFloatingWindow(floatingIdFromView(key));
        const s = get(), tab = s.tabs.find(tab => tabKey(tab) === key);
        if (!tab) return;
        const pane = paneIds.find(id => paneTabKey(s, id) === key);
        if (pane) return closeCentral(pane, true);
        try { await saveLeavingDocument(s.tree, tab.path); }
        catch (error) { get().notify(String(error)); return; }
        const current = get();
        if (!current.tabs.some(item => tabKey(item) === key && item.path === tab.path)) return;
        const visible = paneIds.find(id => paneTabKey(current, id) === key);
        if (visible) return closeCentral(visible, true);
        const { tabs, parkedSplits } = removeCentralTab(current, key);
        set({ tabs, parkedSplits });
      },

      renamePath: async (from, requested, expectedRevision, virtualDocument) => {
        const to = normalizeTaskName(requested.replace(/\\/g, '/'));
        if (from === to) return;
        if (!to || to.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('请输入有效的仓库相对路径');
        if (to.startsWith(from + '/')) throw new Error('不能将文件夹移入自身');
        claimPanes(paneIds);
        const validate = expectedRevision === undefined ? undefined : () => {
          const snapshot = documents.get(from)?.snapshot;
          if (snapshot && (snapshot.dirty || snapshot.saving || snapshot.conflict || snapshot.revision !== expectedRevision))
            throw new Error('源笔记已改变，请重新提交重命名候选');
        };
        const temporary = documents.isTemporary(from);
        const previous = taskName(to)?.[1] ? taskFiles(get().tree, parentFolder(to))
          .filter(path => path !== from && path !== to && taskName(path)?.[1]) : [];
        if (previous.length && findNode(get().tree, to)) throw Error('目标任务已存在。');
        const demoted: [string, string][] = [];
        try {
          for (const path of previous) {
            const next = parentFolder(path) + '/Task ' + taskName(path)![2] + '.md';
            await get().renamePath(path, next);
            demoted.push([path, next]);
          }
          await documents.changePath(from, to, async () => {
            if (temporary) await documents.keepTemporary(from, to);
            else await api.rename(from, to, expectedRevision, virtualDocument);
          }, () => {
            window.dispatchEvent(new CustomEvent('file-path-changed', { detail: { from, to } }));
            set(state => remapWorkspacePaths(state, [{ from, to }]));
          }, validate);
        } catch (error) {
          for (const [path, next] of demoted.reverse()) await get().renamePath(next, path).catch(documents.onError);
          throw error;
        }
        await get().loadTree();
        if (get().filePaths.some(path => taskName(path)))
          await refreshTaskPages([], [{ from, to }]).catch(documents.onError);
      },
      movePaths: async (items) => {
        const valid: { from: string; to: string }[] = [];
        const failed: { from: string; to: string; error: string }[] = [];
        for (const item of items) {
          const from = item.from.replace(/\\/g, '/');
          const to = normalizeTaskName(item.to.replace(/\\/g, '/'));
          if (!from || from === to) continue;
          if (!to || to.split('/').some(part => !part || part === '.' || part === '..')) {
            failed.push({ from, to, error: '请输入有效的仓库相对路径' });
            continue;
          }
          if (to.startsWith(from + '/')) {
            failed.push({ from, to, error: '不能将文件夹移入自身' });
            continue;
          }
          valid.push({ from, to });
        }
        // Route pinned moves through the same single-default rename operation.
        const pinnedMoves = valid.filter(move => taskName(move.to)?.[1]);
        const pinnedDone: typeof valid = [];
        for (const move of pinnedMoves) {
          valid.splice(valid.indexOf(move), 1);
          try { await get().renamePath(move.from, move.to); pinnedDone.push(move); }
          catch (e) { failed.push({ ...move, error: e instanceof Error ? e.message : String(e) }); }
        }
        if (!valid.length) return { moved: pinnedDone, failed };
        claimPanes(paneIds);
        const { result, blocked } = await documents.changePaths(
          valid,
          async (ready) => {
            const response = await api.renameBatch(ready);
            return { result: response, applied: response.moved };
          },
          (applied) => {
            if (!applied.length) return;
            window.dispatchEvent(new CustomEvent('file-path-changed', {
              detail: applied.length === 1
                ? { from: applied[0].from, to: applied[0].to, moves: applied }
                : { moves: applied },
            }));
            set(state => remapWorkspacePaths(state, applied));
          },
        );
        const moved = result?.moved ?? [];
        const allFailed = [...failed, ...blocked, ...(result?.failed ?? [])];
        if (moved.length) {
          await get().loadTree();
          if (get().filePaths.some(path => taskName(path))) await refreshTaskPages([], moved).catch(documents.onError);
        }
        return { moved: [...pinnedDone, ...moved], failed: allFailed };
      },
      removePath: async (path) => {
        claimPanes(paneIds);
        const under = (p: string | null) => !!p && (p === path || p.startsWith(path + '/'));
        const initial = get();
        const deletedPane: PaneId | null =
          under(initial.panes.main.path) && !under(initial.panes.split.path) && initial.panes.split.path ? 'main'
          : under(initial.panes.split.path) && !under(initial.panes.main.path) && initial.panes.main.path ? 'split'
          : null;
        let replacement: string | null = null;
        const taskLinks = initial.filePaths.some(file => taskName(file))
          ? await api.agentTaskLinks(await vaultRequestIdentity()) : [];
        const result = await documents.changePath(path, undefined, () => api.remove(path), () => {
          set(state => {
            const patch = remapWorkspacePaths(state, [{ from: path }]);
            if (deletedPane && patch.panes?.[deletedPane]?.path) replacement = patch.panes[deletedPane].path;
            return patch;
          });
        });
        await get().loadTree();
        if (taskLinks.length || taskName(path)) {
          const files = taskLinks.filter(row => under(row.page)).flatMap(row => row.tasks).filter(file => !under(file));
          await refreshTaskPages(files, [{ from: path }]).catch(documents.onError);
        }
        if (replacement && !isHomepagePath(replacement)) {
          await Promise.resolve(prepareWorkspaceDocument(get().tree, replacement)).catch(() => undefined);
        }
        return result;
      },

      setContent: (content) => {
        const path = get().panes.main.path;
        const doc = path ? documents.get(path) : undefined;
        if (!doc) return;
        doc.setRawText(content);
      },

      save: async (cause = 'manual') => {
        const editor = cause === 'manual' ? getActiveEditor() : null;
        const path = editor ? contextOf(editor).sourcePath : get().currentPath();
        if (path && TEXT_EXT_RE.test(path)) {
          if (cause === 'manual' && documents.isTemporary(path)) await documents.keepTemporary(path);
          else if (cause === 'manual') await manualSave(path);
          else await documents.get(path)?.save();
        }
      },

      createNote: async (path, body, applyTemplate = true, viewId = get().currentViewId()) => {
        const { sharedApp } = await import('./plugins');
        if (!isBoard(body ?? '')) path = normalizeTaskName(path);
        await sharedApp.vault.create(path, body ?? '', applyTemplate);
        await get().openFile(path, true, viewId);
      },

      newNote: async (dir, viewId = get().currentViewId(), pageKind) => {
        const board = pageKind === 'board';
        const active = get().currentPath(viewId) ?? '';
        const pin = typeof pageKind === 'object' ? pageKind.ask : undefined;
        // A launcher's own New Chat action replaces the homepage in this same window.
        if (isFloatingViewId(viewId) && (pin || (pageKind === 'agent' && !isHomepagePath(active)))) {
          await get().openFloatingAgent({ dir, pin });
          return;
        }
        const sourceKey = viewKey(get(), viewId);
        const invalid = pin && pinError(pin);
        if (invalid) throw Error(invalid);
        const kind = workspaceContent(get().tree, active);
        const source = kind === 'folder' || kind === 'virtual' ? `${active}/_` : active;
        const base = (dir ?? await newFileFolder(source, !!pageKind && !board)).replace(/\/+$/, '');
        if (pin) {
          if (!pin.selection && !isBoardPin(pin)) {
            const sourceDoc = documents.get(active);
            if (!sourceDoc || !pin.agentId || agentPage(sourceDoc.analysis)?.id !== pin.agentId || sourceDoc.snapshot.text !== pin.text)
              throw Error('来源对话已改变，请重新执行 /dive。');
          }
          const current = () => {
            const source = documents.get(pin.path);
            if (!source || get().vaultSessionStale || get().currentPath(viewId) !== pin.path ||
                viewKey(get(), viewId) !== sourceKey) return false;
            return pin.selection && pin.agentId ? agentPage(source.analysis)?.id === pin.agentId
              : source.snapshot.version === pin.version;
          };
          await saveLeavingDocument(get().tree, active);
          if (!sourceKey || active !== pin.path || !current()) throw Error('来源页面已改变，请重新选择。');
          return openNewAgent(base, pin, async path => {
            // Publish the added tab and the swap together so the other split stays visible.
            const state = get(), strip = tabStripFor(state, sourceKey);
            cancelNavigation(viewId);
            if (strip === 'center') {
              const tabs = [...state.tabs, { path, title: tabTitle(path) }];
              set(swapAgentSlots({ ...state, tabs }, sourceKey, active, path, path));
            } else {
              const tab = { ...sidebarTab('markdown', { file: path }), side: strip };
              const rightTabs = [...state.rightTabs, tab];
              set(swapAgentSlots({ ...state, rightTabs }, sourceKey, active, sidebarTabKey(tab), path));
            }
            activateNavigation(viewId);
          }, current);
        }
        const reveal = (path: string) => {
          const state = get();
          if (base && !viewId.startsWith('sidebar:') && state.leftOpen && !state.leftActiveId && state.leftPanel === 'files')
            state.revealInTree(path);
        };
        if (pageKind && !board) return openNewAgent(base, undefined, async path => {
          await get().openFile(path, true, viewId);
        });
        const path = newPath(base, board ? '新建白板' : taskFolder(base) ? 'Task 新建任务' : '新建笔记', board ? '.board' : '.md');
        await get().createNote(path, board ? boardHeader : '', !board, viewId);
        reveal(path);
      },

      renamingPath: null,
      setRenamingPath: (path) => set({ renamingPath: path }),

      newFolder: async (dir) => {
        const base = (dir ?? '').replace(/\/+$/, '');
        const path = newPath(base, '新建文件夹', '');
        await api.createFolder(path);
        await get().loadTree();
        // Make sure the new row is rendered (expand ancestors + open the Files panel)…
        if (base) {
          const segs = base.split('/');
          const ancestors: string[] = [];
          let acc = '';
          for (const s of segs) { acc = acc ? `${acc}/${s}` : s; ancestors.push(acc); }
          set((st) => ({ expanded: Array.from(new Set([...st.expanded, ...ancestors])) }));
        }
        set({ leftPanel: 'files', leftActiveId: null, leftOpen: true, renamingPath: path });
      },

      hydrate: async () => {
        const initial = get(), current = claimPanes(paneIds);
        const failed = (await Promise.all(paneIds.map(async id => {
          const { path } = initial.panes[id];
          if (!path || workspaceContent(initial.tree, path) !== 'text') return;
          try { await documents.refresh(path); }
          catch (error) {
            if (current()) get().notify(String(error));
            return error instanceof ApiError && error.status === 404 ? id : undefined;
          }
        }))).filter((id): id is PaneId => !!id);
        const failedFloating = (await Promise.all(initial.floatingWindows.map(async win => {
          if (workspaceContent(initial.tree, win.path) !== 'text') return;
          try { await documents.refresh(win.path); }
          catch (error) {
            if (current()) get().notify(String(error));
            return error instanceof ApiError && error.status === 404 ? win.id : undefined;
          }
        }))).filter((id): id is string => !!id);
        if (!current() || (!failed.length && !failedFloating.length)) return;
        set(s => {
          const keys = new Set(failed.map(id => paneTabKey(s, id)));
          const tabs = s.tabs.filter(tab => !keys.has(tabKey(tab)));
          const survivor = paneIds.find(id => !failed.includes(id) && s.panes[id].path);
          const main = failed.length ? (survivor ? movePane(s.panes[survivor], 'main') : emptyPane) : s.panes.main;
          const panes = failed.length ? { main, split: emptyPane } : s.panes;
          const floatingWindows = failedFloating.length
            ? s.floatingWindows.filter(win => !failedFloating.includes(win.id))
            : s.floatingWindows;
          return { tabs, panes, floatingWindows };
        });
        if (failed.length && isPaneId(getActiveNavigationId())) activateNavigation('main');
        const fallback = get().tabs.at(-1);
        if (!get().panes.main.path && fallback) await get().showTab(tabKey(fallback));
      },

      loadUiState: async () => {
        const generation = ++workspaceLoadGeneration;
        canSave = false;
        try {
          const s = await api.getUiState();
          if (generation !== workspaceLoadGeneration) return;
          suppressSave = true;
          applyPersisted(s, set);
          lastSaved = JSON.stringify(pickPersisted(get()));
          desiredWorkspace = lastSaved;
          workspaceDirty = false;
          workspaceRetries = 0;
          canSave = true;
        } catch (error) {
          if (generation !== workspaceLoadGeneration) return;
          get().notify(`工作区读取失败，已暂停布局保存：${String(error)}`, 0);
          throw error;
        } finally {
          suppressSave = false;
        }
        await get().hydrate();
      },

      applyRemoteState: async (state, originId) => {
        const loadGen = workspaceLoadGeneration;
        if (originId === CLIENT_ID) return; // ignore echo of our own change
        const generation = ++remoteWorkspaceGeneration;
        if (!canSave || workspaceHasUnsavedChanges() || get().vaultSessionStale) return;
        const prevActive = get().panes.main.path;
        const prevSplit = get().panes.split.path;
        await saveLeavingDocument(get().tree, get().panes.main.path);
        await saveLeavingDocument(get().tree, prevSplit);
        const incoming = restoreSidebarTabs(state.rightTabs, hasWebViewer());
        for (const tab of get().rightTabs) {
          const next = incoming.find(next => next.id === tab.id);
          if (!tab.state.file || next?.state.file === tab.state.file) continue;
          await saveLeavingDocument(get().tree, tab && sidebarFilePath(tab));
        }
        const incomingFloating = restoreFloatingWindows(state.floatingWindows, hasWebViewer());
        for (const win of get().floatingWindows) {
          const next = incomingFloating.find(item => item.id === win.id);
          if (next?.path === win.path) continue;
          await saveLeavingDocument(get().tree, win.path);
        }
        if (generation !== remoteWorkspaceGeneration || loadGen !== workspaceLoadGeneration || !canSave || get().vaultSessionStale || workspaceHasUnsavedChanges()) return;
        suppressSave = true;
        try {
          applyPersisted(state, set);
          lastSaved = JSON.stringify(pickPersisted(get()));
          desiredWorkspace = lastSaved;
        } finally { suppressSave = false; }
        if (get().panes.main.path !== prevActive || get().panes.split.path !== prevSplit) {
          await get().hydrate();
        }
      },
      });
    },
);

// Save durable workspace state to the server (debounced) whenever it changes.
useStore.subscribe((state, prev) => {
  if (state.panes !== prev.panes || state.floatingWindows !== prev.floatingWindows || state.leftOpen !== prev.leftOpen || state.rightOpen !== prev.rightOpen
    || state.leftActiveId !== prev.leftActiveId || state.rightActiveId !== prev.rightActiveId || state.viewOptions !== prev.viewOptions) {
    documents.refreshRecoveryNotices();
  }
  if (state.panes !== prev.panes) {
    for (const viewId of paneIds) {
      const key = paneTabKey(state, viewId);
      if (!key || key === paneTabKey(prev, viewId)) continue;
      const tab = state.tabs.find(item => tabKey(item) === key);
      if (!tab?.initialTarget) continue;
      const { initialTarget, ...shown } = tab;
      useStore.setState(s => ({ tabs: s.tabs.map(item => item === tab ? shown : item) }));
      void navigateTo(tab.path, { ...initialTarget, viewId, history: false });
    }
  }
  if (state.tabs !== prev.tabs || state.rightTabs !== prev.rightTabs || state.floatingWindows !== prev.floatingWindows) {
    const closed = documents.temporaryPaths().filter(path => !pendingAgentPaths.has(path)
      && hasChatView(prev, path) && !hasChatView(state, path));
    if (closed.length) {
      const discarded = closed.filter(path => documents.discardTemporary(path));
      const drafts = closed.filter(path => documents.isTemporary(path));
      useStore.setState(s => {
        const patch = remapWorkspacePaths(s, discarded.map(from => ({ from })));
        if (drafts.length) patch.recent = [...new Set([...drafts, ...(patch.recent ?? s.recent)])];
        return patch;
      });
    }
    const keys = new Set([
      ...state.tabs.map(tabKey),
      ...state.rightTabs.map(tab => 'sidebar:' + tab.id),
      ...state.floatingWindows.map(win => floatingViewId(win.id)),
    ]);
    const selectedTabs = state.selectedTabs.filter(key => keys.has(key));
    const viewOptions = Object.fromEntries(Object.entries(state.viewOptions).filter(([key]) => keys.has(key)));
    const tabPositions = Object.fromEntries(Object.entries(state.tabPositions).filter(([key]) => keys.has(key)));
    if (selectedTabs.length !== state.selectedTabs.length
      || Object.keys(viewOptions).length !== Object.keys(state.viewOptions).length
      || Object.keys(tabPositions).length !== Object.keys(state.tabPositions).length) {
      useStore.setState({ selectedTabs, viewOptions, tabPositions });
    }
  }
  if (suppressSave) return;
  if (PERSIST_KEYS.some(key => state[key] !== prev[key]) || paneIds.some(id =>
    state.panes[id].path !== prev.panes[id].path || state.panes[id].tabId !== prev.panes[id].tabId)) {
    workspaceDirty = true;
    if (canSave) scheduleSave();
  }
});

documents.onError = error => useStore.getState().notify(error instanceof Error ? error.message : String(error));
documents.onNotice = (message, sticky) => useStore.getState().notify(message, sticky ? 0 : 6000);
documents.onCreated = path => {
  const doc = documents.get(path);
  const tasks = doc && agentPage(doc.analysis)?.tasks;
  if (tasks?.length) void refreshTaskPages(tasks).catch(documents.onError);
  useStore.setState(s => ({ recent: recentFiles(s, path) }));
  void useStore.getState().loadTree().then(async () => {
    const { sharedApp } = await import('./plugins');
    const file = sharedApp.vault.getFileByPath(path);
    if (file) sharedApp.vault.trigger('create', file);
  }).catch(error => documents.onError(error));
};
documents.isOpen = path => hasChatView(useStore.getState(), path)
  || [...document.querySelectorAll<HTMLElement>('[data-document-id]')].some(element => element.dataset.documentId === path);
documents.canRefresh = () => !useStore.getState().vaultSessionStale;
documents.hasInlineDiskReview = path => document.visibilityState !== 'hidden'
  && [...document.querySelectorAll<HTMLElement>('[data-disk-review-path]')].some(element => element.dataset.diskReviewPath === path
    && !element.closest('[hidden], [aria-hidden="true"]')
    && (element.checkVisibility?.({ visibilityProperty: true }) ?? element.getClientRects().length > 0));
