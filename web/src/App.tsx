import { installPointerActions } from './lib/pointerActions';
import { flushPendingSettings, hasPendingSettings } from './lib/settingsAutosave';
import { useMaterialTheme, usePrefersDark, themeClass } from './lib/materialTheme';
import { host, handleBack } from './lib/host';
import { dispatchNativeEdit } from './lib/nativeEditShortcuts';
import { desktopCommands } from '../../desktop/src/bridge';
import { ensureWriting, writingFileChanged, watchExternalWritingSources } from './lib/writing/config';
import { bindWritingNavigation } from './lib/writing/commands';
import { refreshSearch, refreshHotkeys, searchSettings } from './lib/search';
import { clearSyncConflicts, refreshSyncConflicts, syncProblem } from './lib/syncConflicts';
import { useEffect, useLayoutEffect, useState } from 'react';
import { api, invalidateVaultRequests } from './lib/api';
import { useStore, flushWorkspaceState, saveWorkspaceBeforeExit, workspaceHasUnsavedChanges } from './lib/store';
import { markdownSyntaxChanged, MARKDOWN_SYNTAX_PATH } from './lib/markdownSyntax';
import Ribbon from './components/Ribbon';
import Sidebar from './components/Sidebar';
import RightSidebar from './components/RightSidebar';
import SidebarDock from './components/SidebarDock';
import Workspace from './components/Workspace';
import WorkspaceTabs from './components/WorkspaceTabs';
import FloatingLayer from './components/FloatingLayer';
import CommandPalette from './components/CommandPalette';
import Settings from './components/Settings';
import VersionHistory from './components/VersionHistory';
import TrashView from './components/TrashView';
import ContextMenu from './components/ContextMenu';
import FolderPicker from './components/FolderPicker';
import LoadingIndicator from './components/LoadingIndicator';
import Snackbar from './components/Snackbar';
import { loadPlugins, sharedApp } from './lib/plugins';
import { useIsMobile } from './lib/useIsMobile';
import { notifyIndexChanged } from './lib/indexEvents';
import { bindVaultMaintenance } from './lib/vaultMaintenance';
import { initializeNativeMenus, readNativeFeatures } from './lib/nativeFeatures';
import { notifyMenuConfigurationFileChanged } from './lib/configuredMenus/controller';
import TagOperationsHost from './components/TagOperationsHost';
import ReviewHost from './components/ReviewHost';
import { bindOperationWorkspace } from './lib/review/client';
import { clearNativeFeaturePreferences } from './lib/nativeFeaturePreferences';
import { documents } from './lib/documents';
import { initializePropertyTypes } from './lib/propertyTypes';
import { initializeCalloutConfiguration } from './lib/calloutConfiguration';
import { configureDebug, debugEnabled, recordDebug } from './lib/debug';
import { defaultUiSettings, type UiSettings } from '../../server/src/contracts/uiSettings';
import { configureMarkdownWheelZoom, type DocumentFontPreview } from './lib/markdownWheelZoom';
import { installTypingPointerGuard } from './lib/typingPointerGuard';
import { formatUserError } from './lib/userError';

export default function App() {
  const loadTree = useStore((s) => s.loadTree);
  const leftOpen = useStore((s) => s.leftOpen);
  const rightOpen = useStore((s) => s.rightOpen);
  const mobileDrawer = useStore((s) => s.mobileDrawer);
  const setMobileDrawer = useStore((s) => s.setMobileDrawer);
  const activePath = useStore((s) => s.panes.main.path);
  const isMobile = useIsMobile();
  const setPalette = useStore((s) => s.setPalette);
  const save = useStore((s) => s.save);
  const toast = useStore((s) => s.toast);
  const toastBusy = useStore((s) => s.toastBusy);
  const toastPersistent = useStore((s) => s.toastPersistent);
  const dismissToast = useStore((s) => s.dismissToast);
  const [ui, setUi] = useState<UiSettings>(defaultUiSettings);
  const [fontPreview, setFontPreview] = useState<number | null>(null);
  useMaterialTheme(ui);
  const theme = themeClass(ui.theme, usePrefersDark());

  useEffect(() => {
    let active = true, changed = false;
    const apply = (settings: { ui: UiSettings }) => {
      const next = { ...defaultUiSettings, ...settings.ui };
      configureMarkdownWheelZoom(next); setUi(next);
    };
    let revision = 0;
    const update = (event: Event) => {
      changed = true;
      revision++;
      apply((event as CustomEvent<{ ui: UiSettings }>).detail);
    };
    const reload = (event: Event) => {
      if ((event as CustomEvent).detail?.path !== '.shale/ui.jsonc') return;
      const request = ++revision;
      void api.getSettings().then(settings => {
        if (!active || request !== revision || useStore.getState().vaultSessionStale) return;
        window.dispatchEvent(new CustomEvent('settings-changed', {detail:settings}));
        if (settings.ui.defaultView) useStore.setState({defaultViewMode:settings.ui.defaultView});
      }).catch(error => { if (active && request === revision) useStore.getState().notify(formatUserError(error)); });
    };
    window.addEventListener('vault-configuration-changed', reload);
    window.addEventListener('settings-changed', update);
    void api.getSettings().then(settings => { if (active && !changed) apply(settings); }).catch(() => {});
    return () => { active = false; window.removeEventListener('settings-changed', update); window.removeEventListener('vault-configuration-changed', reload); };
  }, []);

  useEffect(() => {
    const update = (event: Event) => setFontPreview((event as CustomEvent<DocumentFontPreview>).detail.fontTextSize);
    window.addEventListener('document-font-preview', update);
    return () => window.removeEventListener('document-font-preview', update);
  }, []);

  useEffect(() => { host.setChrome(theme === 'theme-dark', true);
    return () => host.setChrome(theme === 'theme-dark', false);
  }, [theme]);

  useEffect(() => { configureDebug(ui.debugRecording, ui.debugSource); }, [ui.debugRecording, ui.debugSource]);

  useEffect(() => ui.typingPointerGuard ? installTypingPointerGuard(window, ui.typingPointerGuardMs) : undefined,
    [ui.typingPointerGuard, ui.typingPointerGuardMs]);

  useLayoutEffect(() => {
    const body = document.body;
    const size = body.style.getPropertyValue('--font-text-size'), width = body.style.getPropertyValue('--file-line-width');
    body.style.setProperty('--font-text-size', `${fontPreview ?? ui.fontTextSize}px`);
    body.style.setProperty('--file-line-width', `${ui.fileLineWidth}px`);
    return () => {
      if (size) body.style.setProperty('--font-text-size', size); else body.style.removeProperty('--font-text-size');
      if (width) body.style.setProperty('--file-line-width', width); else body.style.removeProperty('--file-line-width');
    };
  }, [ui.fontTextSize, ui.fileLineWidth, fontPreview]);

  useEffect(() => documents.subscribe(snapshot => {
    if (debugEnabled()) recordDebug('document.state', { path: snapshot.id, version: snapshot.version,
      dirty: snapshot.dirty, saving: snapshot.saving, locked: snapshot.locked, conflict: Boolean(snapshot.conflict), revision: snapshot.revision });
  }), []);

  useLayoutEffect(() => {
    // Plugin modals/notices/suggesters mount outside React's theme wrapper.
    const body = document.body;
    const previous = ['theme-light', 'theme-dark'].filter(name => body.classList.contains(name));
    body.classList.remove('theme-light', 'theme-dark');
    body.classList.add(theme);
    return () => {
      body.classList.remove('theme-light', 'theme-dark');
      body.classList.add(...previous);
    };
  }, [theme]);

  useEffect(() => {
    let disposed = false;
    let stopMenus = initializeNativeMenus();
    loadTree();
    void refreshSearch().catch(console.error);
    const stopWritingFiles=watchExternalWritingSources();
    const stopWritingNavigation=bindWritingNavigation();
    void ensureWriting().catch(error=>useStore.getState().notify(formatUserError(error)));
    useStore
      .getState()
      .loadUiState() // restore workspace from server + open note(s)
      .catch(() => {});
    loadPlugins().catch(() => {});
    // websocket live updates
    const stopPropertyTypes = initializePropertyTypes(error => useStore.getState().notify(formatUserError(error)));
    const stopCallouts = initializeCalloutConfiguration(error => useStore.getState().notify('Callout 配置：' + formatUserError(error)));
    let treeTimer: number | undefined;
    let indexTimer: number | undefined;
    let syncSeen: { conflict: string; problem: string } | undefined;
    const receive = async (ev: MessageEvent) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'fs') {
          // A deleted-then-recreated or renamed-in file arrives as `add`; the open session must follow it too.
          // Skip redundant self-write echoes when the open session already holds this exact revision cleanly.
          if (msg.event === 'unlink' || msg.event === 'unlinkDir') documents.markDeleted(msg.path, msg.event === 'unlinkDir');
          const openSession = documents.get(msg.path);
          const selfEcho = Boolean(msg.event === 'change' && msg.revision && openSession && !openSession.snapshot.dirty && openSession.baseRevision === msg.revision);
          if ((msg.event === 'change' || msg.event === 'add') && openSession && !selfEcho) {
            try { await documents.refreshQuietly(msg.path); }
            catch (error) { useStore.getState().notify(formatUserError(error)); }
          }
          writingFileChanged(msg.path);
          notifyMenuConfigurationFileChanged(msg.path);
          // Content saves update one stat; structure/unknown paths refresh the tree.
          if (!(
            msg.event === 'change' &&
            msg.stat &&
            useStore.getState().applyFileStat(msg.path, msg.stat)
          )) {
            window.clearTimeout(treeTimer);
            treeTimer = window.setTimeout(() => loadTree(), 800);
          }
        } else if (msg.type === 'vault-changed') {
          invalidateVaultRequests();
          useStore.setState({ vaultSessionStale: true });
          useStore.getState().notify('仓库已切换，请重新加载应用后继续编辑；当前未保存的编辑仍保留在页面中。', 0);
          clearNativeFeaturePreferences();
          stopMenus();
          stopMenus = initializeNativeMenus();
          window.dispatchEvent(new Event('vault-changed'));
          void window.shaleDesktop?.userscripts?.request('list').catch(console.error);
          loadTree();
          notifyIndexChanged();
        } else if (msg.type === 'native-features-changed') {
          void readNativeFeatures().catch(error => useStore.getState().notify(formatUserError(error)));
          notifyIndexChanged();
        } else if (msg.type === 'automation-changed') {
          void sharedApp.automation.reload().catch(error => useStore.getState().notify(formatUserError(error)));
        } else if (msg.type === 'vault-configuration-changed') {
          if (msg.path === '.shale/hotkeys.jsonc') void refreshHotkeys();
          if (msg.path === MARKDOWN_SYNTAX_PATH) void markdownSyntaxChanged(useStore.getState().notify);
          writingFileChanged(msg.path);
          if (msg.path === '.shale/automation.jsonc')
            void sharedApp.automation.reload().catch(error => useStore.getState().notify(formatUserError(error)));
          window.dispatchEvent(new CustomEvent('vault-configuration-changed', { detail: { path: msg.path, event: msg.event } }));
        } else if (msg.type === 'index') {
          window.clearTimeout(indexTimer);
          indexTimer = window.setTimeout(notifyIndexChanged, 800);
        } else if (msg.type === 'index-error') {
          useStore.getState().notify(`文件索引失败：${msg.path}；已保存内容保留。${formatUserError(msg.error, '')}`, 0);
        } else if (msg.type === 'file-sync') {
          window.dispatchEvent(new CustomEvent('file-sync-status', { detail: msg }));
          // Ordinary updates stay in sync history. Announce new conflicts once.
          const conflict = msg.phase === 'conflict' ? `${msg.conflictDirectory ?? ''}:${msg.conflictCount}` : '';
          if (conflict !== (syncSeen?.conflict ?? '')) void (conflict ? refreshSyncConflicts() : (clearSyncConflicts(), Promise.resolve()));
          if (conflict && conflict.split(':')[0] !== syncSeen?.conflict.split(':')[0])
            useStore.getState().notify(`同步冲突 ${msg.conflictCount} 个，已在文件列表标出`, 8000);
          // Background failures must be visible: announce each new problem once; the status bar keeps showing it.
          // Transient typing/streaming overlaps (first deferredPaths pass or editor waiting to save) stay in the status bar without error toast spam.
          const waitingForEditor = msg.phase === 'recovery' && typeof msg.message === 'string' && msg.message.includes('正在等待有关联的文档保存后继续');
          const problem = msg.transientDeferred || waitingForEditor ? '' : syncProblem(msg);
          if (problem && problem !== syncSeen?.problem) useStore.getState().notify(`同步未完成：${problem}`, 10000);
          syncSeen = { conflict, problem: msg.phase === 'syncing' ? syncSeen?.problem ?? '' : problem };
        } else if (msg.type === 'uistate') {
          // another tab/device changed the workspace → sync live
          void useStore.getState().applyRemoteState(msg.state, msg.originId).catch(() => {});
        }
      } catch {
        /* ignore */
      }
    };
    // The socket is also how this window confirms its editing state to background sync. Android/WebView and
    // sleeping desktops drop it silently, so it must reconnect; otherwise sync stalls and live updates stop.
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws: WebSocket;
    let unbindSocket = () => {};
    let opened = false;
    let retryTimer: number | undefined;
    let retryDelay = 500;
    const resynchronize = () => {
      // Filesystem events sent while disconnected were lost: reread the tree and every open document.
      loadTree();
      for (const snapshot of documents.snapshots())
        void documents.refreshQuietly(snapshot.id).catch(error => useStore.getState().notify(formatUserError(error)));
      notifyIndexChanged();
      void refreshSyncConflicts().catch(() => {});
    };
    let boardPulseUntil = 0;
    const sendBoardPulse = () => {
      if (!document.hidden && ws.readyState === WebSocket.OPEN && Date.now() < boardPulseUntil)
        ws.send(JSON.stringify({ type: 'shale-board-active' }));
    };
    const boardActive = () => {
      boardPulseUntil = Date.now() + 5000;
      sendBoardPulse();
    };
    const connect = () => {
      window.clearTimeout(retryTimer); retryTimer = undefined;
      unbindSocket();
      const socket = ws = new WebSocket(`${proto}://${location.host}/ws`);
      const stopMaintenance = bindVaultMaintenance(socket);
      const stopOperations = bindOperationWorkspace(socket);
      unbindSocket = () => { stopMaintenance(); stopOperations(); unbindSocket = () => {}; };
      socket.onmessage = receive;
      socket.onopen = () => { retryDelay = 500; if (opened) resynchronize(); opened = true; sendBoardPulse(); };
      socket.onclose = () => {
        if (disposed || ws !== socket) return;
        unbindSocket();
        retryTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 10000);
      };
    };
    let lastForegroundRefresh = 0;
    const revive = () => {
      if (disposed) return;
      documents.refreshRecoveryNotices();
      if (document.visibilityState === 'hidden') return;
      // Events sent while the window slept are gone; reread open notes so a stale save base is never kept.
      if (Date.now() - lastForegroundRefresh > 5000) {
        lastForegroundRefresh = Date.now();
        for (const snapshot of documents.snapshots())
          void documents.refreshQuietly(snapshot.id).catch(error => useStore.getState().notify(String(error)));
      }
      // Only the socket is revived. Sync keeps its own interval; switching apps or unlocking starts no extra pass.
      if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) { retryDelay = 500; connect(); }
    };
    connect();
    window.addEventListener('shale-board-active', boardActive);
    document.addEventListener('visibilitychange', revive);
    window.addEventListener('online', revive);
    window.addEventListener('pageshow', revive);
    return () => {
      disposed = true;
      window.clearTimeout(retryTimer);
      window.removeEventListener('shale-board-active', boardActive);
      document.removeEventListener('visibilitychange', revive);
      window.removeEventListener('online', revive);
      window.removeEventListener('pageshow', revive);
      window.clearTimeout(treeTimer);
      window.clearTimeout(indexTimer);
      ws.close();
      unbindSocket();
      stopPropertyTypes();
      stopCallouts();
      stopMenus();
      clearNativeFeaturePreferences();
      stopWritingFiles();
      stopWritingNavigation();
    };
  }, [loadTree]);

  useEffect(() => {
    const stopPointer = installPointerActions();
    const onKey = (e: KeyboardEvent) => {
      if (!sharedApp.commands.dispatchHotkey(e) && !dispatchNativeEdit(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    // Keys from a focused web page guest arrive here instead of the DOM listener.
    const stopGuest = window.shaleDesktop?.webViewer?.onHotkey?.(key => {
      // A key forwarded by a guest that has just been replaced must not act
      // on a different editor or on the opposite side of a split.
      const guest = document.activeElement as import('electron').WebviewTag | null;
      if (guest?.tagName !== 'WEBVIEW' || guest.closest('[hidden], [inert]')) return;
      try { if (guest.getWebContentsId() !== key.guestId) return; } catch { return; }
      sharedApp.commands.dispatchHotkey(new KeyboardEvent('keydown', { ...key, bubbles: true, cancelable: true }));
    });
    return () => { window.removeEventListener('keydown', onKey, true); stopGuest?.(); stopPointer(); };
  }, []);

  useEffect(() => {
    const command = (event: Event) => {
      const id = (event as CustomEvent<unknown>).detail;
      if (typeof id === 'string' && (desktopCommands as readonly string[]).includes(id)) sharedApp.commands.executeCommandById(id);
    };
    let backgroundSave: Promise<unknown> | undefined;
    const save = () => {
      if (backgroundSave) return;
      const saves: Promise<unknown>[] = [];
      for (const snapshot of documents.snapshots()) {
        if (snapshot.conflict) saves.push(documents.retryConflictDraft(snapshot.id));
        else if (snapshot.dirty && !snapshot.locked) saves.push(documents.saveLeaving(snapshot.id).catch(error => useStore.getState().notify(formatUserError(error))));
      }
      saves.push(flushPendingSettings().then(saved => { if (!saved) useStore.getState().notify('设置尚未保存，请修正、重试或放弃未保存的更改。', 0); }));
      saves.push(flushWorkspaceState().catch(() => {}));
      backgroundSave = Promise.all(saves).finally(() => { backgroundSave = undefined; });
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const state = useStore.getState();
      if (workspaceHasUnsavedChanges() || hasPendingSettings() ||
          documents.snapshots().some(snapshot => snapshot.dirty || snapshot.saving || snapshot.conflict || snapshot.locked)) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    let closeGeneration = 0;
    let releaseClose: (() => void) | undefined;
    const cancelClose = () => { closeGeneration++; releaseClose?.(); releaseClose = undefined; };
    const stopClose = host.onBeforeClose(async () => {
      const generation = ++closeGeneration;
      const root = document.getElementById('root');
      const previousInert = root?.inert ?? false;
      if (root) root.inert = true;
      releaseClose = () => { if (root) root.inert = previousInert; };
      try {
        const { flushAgentAnswers } = await import('./lib/agentConversation');
        await flushAgentAnswers();
        await saveWorkspaceBeforeExit();
        if (generation !== closeGeneration) throw new Error('关闭请求已取消');
      } catch (error) {
        if (generation === closeGeneration) {
          cancelClose();
          useStore.getState().notify(`关闭已取消：${formatUserError(error)}`, 0);
        }
        throw error;
      }
    });
    const back = (event: Event) => {
      const state = useStore.getState();
      if (state.contextMenu) { state.closeContextMenu(); event.preventDefault(); return; }
      if (state.paletteOpen) { state.setPalette(false); event.preventDefault(); return; }
      if (handleBack()) { event.preventDefault(); return; }
      if (state.movePath) state.setMovePath(null);

      else if (state.mobileDrawer) state.setMobileDrawer(null);
      else return;
      event.preventDefault();
    };
    const recovered = () => useStore.getState().notify('工作区已重新打开。请检查最近的编辑，未保存的内容可能丢失。', 0);
    const serverStopped = () => useStore.getState().notify('本地服务已停止，请重新启动应用。当前未保存的编辑仍保留在页面中。', 0);
    window.addEventListener('shale-back', back);
    window.addEventListener('shale-server-stopped', serverStopped);
    window.addEventListener('shale-renderer-recovered', recovered);
    const hidden = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('desktop-command', command);
    window.addEventListener('shale-background', save);
    window.addEventListener('pagehide', save);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('desktop-close-cancelled', cancelClose);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('shale-back', back);
      window.removeEventListener('shale-server-stopped', serverStopped);
      window.removeEventListener('shale-renderer-recovered', recovered);
      window.removeEventListener('desktop-command', command);
      window.removeEventListener('shale-background', save);
      window.removeEventListener('pagehide', save);
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('desktop-close-cancelled', cancelClose);
      stopClose?.();
      cancelClose();
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);

  // Mobile: close the overlay drawer once a note is opened (tap note → read it).
  useEffect(() => {
    if (isMobile && useStore.getState().mobileDrawer) setMobileDrawer(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePath]);

  // Mobile: edge-swipe to open/close the drawers (Shale Mobile gesture).
  useEffect(() => {
    if (!isMobile) return;
    let gesture: { id: number; x: number; y: number; time: number; open: 'left' | 'right' | null; edge: 'left' | 'right' | null; horizontal: boolean } | undefined;
    const cancel = () => { gesture = undefined; };
    const onStart = (e: TouchEvent) => {
      cancel();
      if (e.defaultPrevented || e.touches.length !== 1) return;
      const t = e.touches[0];
      const target = e.target instanceof Element ? e.target : null;
      const open = useStore.getState().mobileDrawer;
      const edge = t.clientX <= 28 ? 'left' : t.clientX >= window.innerWidth - 28 ? 'right' : null;
      if ((!open && !edge) || target?.closest('.floating-window') || target?.closest('input, textarea, select, [contenteditable="true"]') && !edge) return;
      if (!window.getSelection()?.isCollapsed) return;
      // Horizontal tables/code/tab strips keep their native scrolling.
      for (let node = target; node && node !== document.body; node = node.parentElement) {
        if (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return;
      }
      if (open && !target?.closest('.sidebar-dock, .drawer-backdrop')) return;
      gesture = { id: t.identifier, x: t.clientX, y: t.clientY, time: performance.now(), open, edge, horizontal: false };
    };
    const onMove = (e: TouchEvent) => {
      if (!gesture) return;
      if (e.touches.length !== 1) { cancel(); return; }
      const t = e.touches[0];
      const dx = t.clientX - gesture.x, dy = t.clientY - gesture.y;
      if (!gesture.horizontal) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { cancel(); return; }
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        const side = gesture.open ?? gesture.edge;
        if ((side === 'left' && (gesture.open ? dx > 0 : dx < 0)) || (side === 'right' && (gesture.open ? dx < 0 : dx > 0))) { cancel(); return; }
        gesture.horizontal = true;
      }
      if (e.cancelable) e.preventDefault();
    };
    const onEnd = (e: TouchEvent) => {
      const current = gesture; cancel();
      if (!current || e.touches.length || performance.now() - current.time > 900) return;
      const t = Array.from(e.changedTouches).find(touch => touch.identifier === current.id);
      if (!t) return;
      const dx = t.clientX - current.x, dy = t.clientY - current.y;
      if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy) * 1.3 || useStore.getState().mobileDrawer !== current.open) return;
      if (current.open === 'left' && dx < 0 || current.open === 'right' && dx > 0) setMobileDrawer(null);
      else if (!current.open && (current.edge === 'left' && dx > 0 || current.edge === 'right' && dx < 0)) setMobileDrawer(current.edge);
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', cancel);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', cancel);
    };
  }, [isMobile, setMobileDrawer]);

  // Both sidebars float; mobile visibility stays device-local. Keep guest hosts
  // mounted when hidden so changing panels doesn't restart a web page.
  const showLeft = isMobile ? mobileDrawer === 'left' : leftOpen;
  const showRight = isMobile ? mobileDrawer === 'right' : rightOpen;
  const appCls = [
    'app',
    leftOpen ? '' : 'left-closed',
    rightOpen ? '' : 'right-closed',
    isMobile ? 'mobile' : '',
    isMobile && mobileDrawer === 'left' ? 'drawer-left-open' : '',
    isMobile && mobileDrawer === 'right' ? 'drawer-right-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={theme}>
      <div className={appCls}>
        <WorkspaceTabs />
        <SidebarDock side="left" open={showLeft} rail={<Ribbon />}>
          {presented => <Sidebar open={presented} />}
        </SidebarDock>
        <Workspace />
        <RightSidebar open={showRight} />
        <FloatingLayer />
        {isMobile && mobileDrawer && (
          <div className="drawer-backdrop" onClick={() => setMobileDrawer(null)} />
        )}
      </div>
      <CommandPalette />
      <Settings />
      <VersionHistory />
      <TrashView />
      <TagOperationsHost />
      <ReviewHost />
      <ContextMenu />
      <FolderPicker />
      <Snackbar open={!!toast} busy={toastBusy} onDismiss={toastPersistent ? dismissToast : undefined}>
        {toastBusy && <LoadingIndicator size="inline" label={toast} />}{toast}
      </Snackbar>
    </div>
  );
}
