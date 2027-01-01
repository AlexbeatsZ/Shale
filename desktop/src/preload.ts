import { installPdfClient } from './agentVisualPreload';
import type { AgentEvent } from './agentTypes';
import { installDesktopIme } from './imePreload';
// Preload supplies native chrome; React shares the compact workspace tab row.
import { contextBridge, ipcRenderer } from 'electron';
import { installTitleBar } from './titlebar';
import type { DesktopBridge } from './bridge';
import type { RemoteMcpConfigInput } from './agentRemote';

const nativeArg = process.argv.find(arg => arg.startsWith('--shale-native-vault='));
const desktopApi: DesktopBridge = {
  isDesktop: true,
  inputMethod: {
    supported: process.platform === 'darwin' || process.platform === 'win32',
    list: () => ipcRenderer.invoke('desktop:input-method-list'),
    update: request => ipcRenderer.invoke('desktop:input-method-update', request),
  },
  platform: process.platform,
  themeColors: () => ipcRenderer.invoke('desktop:theme-colors'),
  version: process.argv.find(arg => arg.startsWith('--shale-version='))?.split('=')[1] ?? '',
  nativePlugins: !!nativeArg,
  runAction: action => ipcRenderer.invoke('desktop:action', action),
  runEditAction: action => ipcRenderer.invoke('desktop:edit', action),
  webViewer: {
    onOpenTab: listener => {
      const handler = (_event: unknown, target: { guestId: number; url: string }) => listener(target);
      ipcRenderer.on('webviewer:open-tab', handler);
      return () => ipcRenderer.removeListener('webviewer:open-tab', handler);
    },
    setHotkeys: signatures => ipcRenderer.send('webviewer:hotkeys', signatures),
    setExcerpt: (guestId, epoch, label, keys) => ipcRenderer.send('webviewer:excerpt-config', guestId, epoch, label, keys),
    onExcerpt: listener => {
      const handler = (_event: unknown, value: Parameters<typeof listener>[0]) => listener(value);
      ipcRenderer.on('webviewer:excerpt', handler);
      return () => ipcRenderer.removeListener('webviewer:excerpt', handler);
    },
    onHotkey: listener => {
      const handler = (_event: unknown, key: Parameters<typeof listener>[0]) => listener(key);
      ipcRenderer.on('webviewer:hotkey', handler);
      return () => ipcRenderer.removeListener('webviewer:hotkey', handler);
    },
  },
  userscripts: {
    request: (action, payload) => ipcRenderer.invoke('userscripts:manage', action, payload ?? {}),
    subscribe: listener => {
      const handler = () => listener();
      ipcRenderer.on('userscripts:changed', handler);
      return () => ipcRenderer.removeListener('userscripts:changed', handler);
    },
  },
  agent: {
    onPdf: installPdfClient,
    respond: (token, answers) => ipcRenderer.invoke('agent:respond', token, answers),
    onInteraction: listener => {
      const run = (_: Electron.IpcRendererEvent, id: string, event: AgentEvent) => listener(id, event);
      ipcRenderer.on('agent:interaction', run);
      return () => ipcRenderer.removeListener('agent:interaction', run);
    },
    outputs: (key, figures) => ipcRenderer.invoke('agent:outputs', key, figures),
    localImage: path => ipcRenderer.invoke('agent:local-image', path),
    localDocument: path => ipcRenderer.invoke('agent:local-document', path),
    openLocal: path => ipcRenderer.invoke('agent:open-local', path),
    importLocal: path => ipcRenderer.invoke('agent:import-local', path),
    studyTask: (key, file, change) => ipcRenderer.invoke('agent:study-task', key, file, change),
    pageInfo: (key, value) => ipcRenderer.invoke('agent:page-info', key, value),
    modelTest: request => ipcRenderer.invoke('agent:model-test', request),
    accountManage: request => ipcRenderer.invoke('agent:account-manage', request),
    quotas: () => ipcRenderer.invoke('agent:quotas'),
    access: (vault, change) => ipcRenderer.invoke('agent:access', vault, change),
    prompts: (vault, action) => ipcRenderer.invoke('agent:prompts', vault, action),
    memory: (vault, action) => ipcRenderer.invoke('agent:memory', vault, action),
    backupAnswer: (id, body) => ipcRenderer.invoke('agent:backup-answer', id, body),
    retireAnswerBackup: (id, expected) => ipcRenderer.invoke('agent:retire-answer-backup', id, expected),
    showAnswerBackup: id => ipcRenderer.invoke('agent:show-answer-backup', id),
    memorySaved: (turnId, questionId) => ipcRenderer.invoke('agent:memory-saved', turnId, questionId),
    onAccessChange: listener => {
      const run = () => listener();
      ipcRenderer.on('agent:access-change', run);
      return () => ipcRenderer.removeListener('agent:access-change', run);
    },
    skills: (vault, pagePath) => ipcRenderer.invoke('agent:skills', vault, pagePath),
    accounts: () => ipcRenderer.invoke('agent:accounts'),
    login: id => ipcRenderer.invoke('agent:login', id),
    importFile: () => ipcRenderer.invoke('agent:import'),
    remove: id => ipcRenderer.invoke('agent:remove', id),
    models: id => ipcRenderer.invoke('agent:models', id),
    importFragment: (key, consumed) => ipcRenderer.invoke('agent:importFragment', key, consumed),
    start: (turn, page) => ipcRenderer.invoke('agent:start', turn, page),
    onCompacting: listener => {
      const handler = (_event: unknown, id: string) => listener(id);
      ipcRenderer.on('agent:compacting', handler);
      return () => ipcRenderer.removeListener('agent:compacting', handler);
    },
    stop: id => ipcRenderer.invoke('agent:stop', id),
    subscribe: listener => {
      const onDelta = (_event: unknown, id: string, text: string, topP?: number) => listener(id, text, topP);
      ipcRenderer.on('agent:delta', onDelta);
      return () => ipcRenderer.removeListener('agent:delta', onDelta);
    },
  },
  mcp: {
    subscribe: listener => {
      const handler = () => listener();
      ipcRenderer.on('desktop:mcp-changed', handler);
      return () => ipcRenderer.removeListener('desktop:mcp-changed', handler);
    },
    inspect: () => ipcRenderer.invoke('desktop:mcp-inspect'),
    setEnabled: (enabled: boolean) => ipcRenderer.invoke('desktop:mcp-enabled', enabled),
    configure: (input: RemoteMcpConfigInput) => ipcRenderer.invoke('desktop:mcp-configure', input),
    copyLocalConfig: () => ipcRenderer.invoke('desktop:mcp-copy-local'),
    copyRemoteUrl: () => ipcRenderer.invoke('desktop:mcp-copy-remote'),
    createInvite: () => ipcRenderer.invoke('desktop:mcp-invite'),
    revoke: (id: string) => ipcRenderer.invoke('desktop:mcp-revoke', id),
    resetLocalToken: () => ipcRenderer.invoke('desktop:mcp-reset-local'),
  },
  openVaultPath: (path: string): Promise<void> => ipcRenderer.invoke('desktop:open-vault-path', path),
  revealVaultPath: (path: string): Promise<void> => ipcRenderer.invoke('desktop:reveal-vault-path', path),
  exportPdf: input => ipcRenderer.invoke('desktop:export-pdf', input),
  setChrome: (dark, workspace) => {
    document.documentElement.dataset.nativeDark = String(dark);
    document.documentElement.dataset.nativeWorkspace = String(workspace);
    window.dispatchEvent(new Event('desktop:chrome'));
  },
  onBeforeClose: (listener: () => Promise<void>) => {
    const handler = (_event: unknown, token: string) => {
      void Promise.resolve().then(listener).then(
        () => ipcRenderer.send('desktop:close-result', token, { ok: true }),
        error => ipcRenderer.send('desktop:close-result', token, { ok: false, error: String(error) }),
      );
    };
    ipcRenderer.on('desktop:prepare-close', handler);
    ipcRenderer.send('desktop:renderer-ready', true);
    return () => {
      ipcRenderer.removeListener('desktop:prepare-close', handler);
      ipcRenderer.send('desktop:renderer-ready', false);
    };
  },
  vaultPath: nativeArg ? decodeURIComponent(nativeArg.slice('--shale-native-vault='.length)) : undefined,
};
if (process.isMainFrame) {
  if (process.contextIsolated) contextBridge.exposeInMainWorld('shaleDesktop', desktopApi);
  else {
    Object.defineProperty(window, 'shaleDesktop', { value: desktopApi });
    // Only present in the explicitly trusted, local desktop renderer.
    Object.defineProperty(window, 'shaleNativeRequire', { value: require });
  }
}

if (process.isMainFrame) {
  ipcRenderer.on('desktop:command', (_event, command: string) => {
    window.dispatchEvent(new CustomEvent('desktop-command', { detail: command }));
  });
  ipcRenderer.on('desktop:renderer-recovered', () => window.dispatchEvent(new Event('shale-renderer-recovered')));
  ipcRenderer.on('desktop:server-stopped', () => window.dispatchEvent(new Event('shale-server-stopped')));
  ipcRenderer.on('desktop:close-cancelled', () => window.dispatchEvent(new Event('desktop-close-cancelled')));
  window.addEventListener('DOMContentLoaded', () => void installTitleBar(), { once: true });
}

installDesktopIme(true);
