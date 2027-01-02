import { karabinerVim, windowsVim } from './vimShortcuts';
import { execFileSync } from 'node:child_process';
import { ImeHistory, type MacContext } from './imeMonitor';
import { InputMethodService, inputMethodBackend } from './inputMethod';
import { performDesktopAction } from './nativeActions';
import { performNativeEdit } from './editShortcuts';
import { RemoteMcpService } from './agentRemote';
import { pdfClient } from './agentVisual';
import { installAgentHost } from './agentHost';
import { app, session, BrowserWindow, Menu, dialog, ipcMain, shell, safeStorage, clipboard, webContents, systemPreferences, type IpcMainEvent, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from 'electron';
import { configureWebViewer } from './webViewer';
import { UserscriptService } from './userscripts/service';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { effectiveVaultPath, openExistingPath, revealVaultItem } from './paths';
import { writeJson } from './files';
import { watchRenderer } from './rendererRecovery';
import { ServerProcess } from './serverProcess';
import { type DesktopCommand } from './bridge';
import { startupLoaderCss, startupLoaderMarkup } from './startupLoader';
import { createAgentSecureStorage } from './agentSecureStorage';
import { exportHtmlToPdf } from './pdfExport';

// ---------------------------------------------------------------------------
// Paths & persisted desktop config
// ---------------------------------------------------------------------------
// Everything user-specific lives under Electron's per-user userData dir:
//   <userData>/desktop-config.json  — startup Vault hint and trusted-plugin option
//   <userData>/server-data/         — the server's DATA_DIR (settings.json, index)
//   <userData>/logs/server.log      — server child stdout/stderr (debugging)
app.setName('Shale');
const customProfile = app.commandLine.getSwitchValue('user-data-dir');
// Isolated automation can exercise DOM and guest lifetimes without activating the user's desktop.
const backgroundTest = !!customProfile && app.commandLine.hasSwitch('use-mock-keychain') && app.commandLine.hasSwitch('shale-test-background');
if (backgroundTest && process.platform === 'darwin') app.setActivationPolicy('accessory');
app.setPath('userData', customProfile ? path.resolve(customProfile) : path.join(app.getPath('appData'), 'Shale'));
app.setPath('sessionData', app.getPath('userData'));
if (process.platform === 'win32') {
  app.setAppUserModelId('io.github.alexbeatsz.shale');
  // Expose the WebViewer document tree through the native Windows UIA provider.
  const enabled = app.commandLine.getSwitchValue('enable-features').split(',').filter(Boolean);
  if (!enabled.includes('UiaProvider')) app.commandLine.appendSwitch('enable-features', [...enabled, 'UiaProvider'].join(','));
}

const CONFIG_FILE = () => path.join(app.getPath('userData'), 'desktop-config.json');
const DATA_DIR = () => path.join(app.getPath('userData'), 'server-data');
const LOG_FILE = () => path.join(app.getPath('userData'), 'logs', 'server.log');
const DEVELOPMENT_ICON = path.join(__dirname, '..', 'buildResources',
  process.platform === 'darwin' ? 'icon-macos.png' : process.platform === 'win32' ? 'icon-windows.ico' : 'icon.png');

interface DesktopConfig {
  vaultPath?: string;
  trustedPlugins?: boolean;
}

let serverProcess: ServerProcess | undefined;
let serverReady = false;
let shuttingDown = false;
const restartAttempts: number[] = [];
const renderers = new WeakMap<BrowserWindow, ReturnType<typeof watchRenderer>>();
let workspaceEnabled = false;
function resumeWorkspace() {
  if (workspaceEnabled && serverReady && mainWindow) renderers.get(mainWindow)?.serviceReady();
}
const rendererReady = new WeakSet<BrowserWindow>();
let serverPort = 0;
let mainWindow: BrowserWindow | null = null;
let desktopConfig: DesktopConfig | undefined;
let remoteMcp: RemoteMcpService | undefined;
let userscripts: UserscriptService | undefined;
let inputMethodService: InputMethodService | undefined;
const imeHistory = new ImeHistory();
let macContext: MacContext | undefined;
function bindIme(contents: Electron.WebContents, area: 'editor' | 'web') {
  if (macContext) imeHistory.attach(contents, area, macContext,
    () => !!mainWindow?.isFocused(), () => inputMethodService?.compositionStarted());
}
async function saveImeHistory() {
  const file = path.join(app.getPath('userData'), 'logs', 'ime.json');
  await writeJson(file, { version: app.getVersion(), events: imeHistory.snapshot() });
  return file;
}
let initialVaultChoice: string | undefined;
let finishingQuit = false;
let quitRequest: Promise<void> | undefined;
let quitRequested = false;
const forcedClosures = new WeakSet<BrowserWindow>();
const approvedClosures = new WeakSet<BrowserWindow>();
let pendingClose: { window: BrowserWindow; token: string; resolve: () => void; reject: (error: Error) => void } | undefined;

function prepareWindowClose(window: BrowserWindow): Promise<void> {
  if (window.isDestroyed()) return Promise.resolve();
  if (window.webContents.isCrashed()) return confirmUnresponsiveClose(window);
  if (!rendererReady.has(window)) return Promise.resolve();
  try {
    if (new URL(window.webContents.getURL()).origin !== baseUrl(serverPort)) return Promise.resolve();
  } catch { return Promise.resolve(); }
  return new Promise<void>((resolve, reject) => {
    const token = randomUUID();
    const timeout = setTimeout(() => {
      void confirmUnresponsiveClose(window).then(() => finish(), error => finish(error));
    }, 30_000);
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      if (pendingClose?.token === token) pendingClose = undefined;
      if (error) {
        if (!window.isDestroyed()) window.webContents.send('desktop:close-cancelled', token);
        reject(error);
      } else resolve();
    };
    pendingClose = { window, token, resolve: () => finish(), reject: error => finish(error) };
    window.webContents.send('desktop:prepare-close', token);
  });
}

function requestWindowClose(window: BrowserWindow, quit: boolean): Promise<void> {
  quitRequested ||= quit;
  if (quitRequest) return quitRequest;
  quitRequest = (async () => {
    try {
      await prepareWindowClose(window);
      await inputMethodService?.releaseAll();
      // beforeunload may still veto the close after the save acknowledgement.
      // Keep HTTP/WS, script IPC and browser helpers alive until it really closes.
      if (!await closePreparedWindow(window)) return;
      if (quitRequested) {
        shuttingDown = true;
        remoteMcp?.stop();
        const helpers = await Promise.allSettled([userscripts?.stop()]);
        for (const helper of helpers) if (helper.status === 'rejected') console.error('[desktop shutdown]', helper.reason);
        try { await serverProcess?.stop(); } catch (error) { console.error('[desktop shutdown]', error); }
        finishingQuit = true;
        app.quit();
      }
    } catch (error) {
      approvedClosures.delete(window);
      if (!window.isDestroyed()) {
        window.webContents.send('desktop:close-cancelled');
        window.show();
        dialog.showErrorBox('无法关闭 Shale', String(error));
      }
    } finally { quitRequested = false; quitRequest = undefined; }
  })();
  return quitRequest;
}

function closePreparedWindow(window: BrowserWindow): Promise<boolean> {
  if (window.isDestroyed()) return Promise.resolve(true);
  const contents = window.webContents;
  return new Promise(resolve => {
    const finish = (closed: boolean) => {
      window.removeListener('closed', closedWindow);
      contents.removeListener('will-prevent-unload', vetoed);
      resolve(closed);
    };
    const closedWindow = () => finish(true);
    const vetoed = () => { if (!forcedClosures.has(window)) finish(false); };
    window.once('closed', closedWindow);
    contents.on('will-prevent-unload', vetoed);
    approvedClosures.add(window);
    window.close();
  });
}

async function confirmUnresponsiveClose(window: BrowserWindow): Promise<void> {
  const result = await dialog.showMessageBox(window, {
    type: 'warning', title: '页面未响应',
    message: '页面无法确认保存结果。关闭可能丢失尚未保存的编辑。',
    buttons: ['继续编辑或等待', '关闭窗口'], defaultId: 0, cancelId: 0,
  });
  if (result.response !== 1) throw new Error('关闭已取消');
  forcedClosures.add(window);
}

async function readConfig(): Promise<DesktopConfig> {
  try {
    const raw = await fs.readFile(CONFIG_FILE(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<DesktopConfig>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as DesktopConfig;
    }
    throw new Error('桌面配置格式无效，请检查 desktop-config.json');
  } catch (error: any) {
    if (error.code !== 'ENOENT') throw error;
  }
  return {};
}

async function writeConfig(cfg: DesktopConfig): Promise<void> {
  await writeJson(CONFIG_FILE(), cfg);
}

// ---------------------------------------------------------------------------
// Server entry / runtime layout
// ---------------------------------------------------------------------------
// Packaged: extraResources puts the bundle at <resources>/server/dist/index.mjs.
// Dev (electron dist/main.js): it lives at <desktop>/.gen/server/dist/index.mjs.
function serverEntry(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'server', 'dist', 'index.mjs');
  }
  return path.join(__dirname, '..', '.gen', 'server', 'dist', 'index.mjs');
}

// GUI-launched apps (esp. macOS Finder) inherit a minimal PATH, so `git` (needed
// by the optional vault-sync feature) is often not found. Prepend the usual spots.
function augmentedPath(): string {
  const extra = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const current = process.env.PATH ?? '';
  const parts = current.split(path.delimiter).filter(Boolean);
  for (const p of extra) if (!parts.includes(p)) parts.push(p);
  return parts.join(path.delimiter);
}

function createServerProcess(cfg: DesktopConfig, initialVault?: string): ServerProcess {
  const instance = new ServerProcess({
    executable: process.execPath, entry: serverEntry(), dataDir: DATA_DIR(), logFile: LOG_FILE(),
    env: {
      ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production',
      DATA_DIR: DATA_DIR(), VAULT_PATH: cfg.vaultPath,
      SHALE_INITIAL_VAULT: initialVault,
      SHALE_REQUIRE_VAULT: '1',
      ALLOWED_ROOTS_JSON: JSON.stringify([os.homedir(), cfg.vaultPath].filter(Boolean)),
      PATH: augmentedPath(),
    },
    onExit: (error: Error) => {
      if (serverProcess !== instance || shuttingDown) return;
      serverReady = false;
      remoteMcp?.stop();
      void recoverServer(cfg, instance, error).catch(failure => {
        if (shuttingDown) return;
        dialog.showErrorBox('本地服务已停止', `${failure.message}\n自动恢复失败，请先复制未保存的编辑，再重新启动 Shale。`);
        mainWindow?.webContents.send('desktop:server-stopped');
      });
    },
  });
  return instance;
}

// A loaded editor owns this origin. Let its WebSocket reconnect and its
// existing CAS writer retry in place. Never navigate it or replay agent work.
async function recoverServer(cfg: DesktopConfig, failed: ServerProcess, error: Error) {
  await failed.stop();
  while (!shuttingDown) {
    const now = Date.now();
    while (restartAttempts.length && now - restartAttempts[0] >= 300_000) restartAttempts.shift();
    if (restartAttempts.length >= 2) throw error;
    restartAttempts.push(now);
    await new Promise(resolve => setTimeout(resolve, restartAttempts.length * 750));
    if (shuttingDown) return;
    // Omit the one-shot Vault choice. settings.json owns the current Vault.
    const replacement = serverProcess = createServerProcess(cfg);
    try {
      await replacement.start(serverPort);
    } catch (failure) {
      await replacement.stop();
      error = failure instanceof Error ? failure : new Error(String(failure));
      continue;
    }
    if (shuttingDown) return;
    serverReady = true;
    replacement.record('server recovered on original port');
    resumeWorkspace();
    void remoteMcp?.start().catch(console.error);
    return;
  }
}

async function startServer(cfg: DesktopConfig): Promise<void> {
  serverProcess = createServerProcess(cfg, initialVaultChoice);
  try {
    serverPort = await serverProcess.start();
  } catch (error) {
    await serverProcess.stop();
    if (quitRequested || finishingQuit || quitRequest) throw error;
    serverProcess = createServerProcess(cfg, initialVaultChoice);
    serverPort = await serverProcess.start();
  }
  serverReady = true;
}

function baseUrl(port: number): string {
  return `http://127.0.0.1:${port}`;
}

// ---------------------------------------------------------------------------
// Vault selection
// ---------------------------------------------------------------------------
async function ensureVault(cfg: DesktopConfig): Promise<DesktopConfig | undefined> {
  const persisted = await fs.stat(path.join(DATA_DIR(), 'settings.json')).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  const current = persisted ? await effectiveVaultPath(DATA_DIR()) : cfg.vaultPath;
  if (current) {
    try {
      const st = await fs.stat(current);
      if (st.isDirectory()) return { ...cfg, vaultPath: current };
    } catch (error: any) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  const picked = await pickVaultDialog();
  if (!picked) return undefined;
  cfg.vaultPath = picked;
  initialVaultChoice = picked;
  await writeConfig(cfg);
  return cfg;
}

async function pickVaultDialog(): Promise<string | undefined> {
  const result = await dialog.showOpenDialog({
    title: "选择仓库文件夹",
    message: '选择用作 Shale 仓库的文件夹',
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: '使用此文件夹',
  });
  return result.canceled ? undefined : result.filePaths[0];
}

// ---------------------------------------------------------------------------
// Window + menu
// ---------------------------------------------------------------------------
function createWindow(starting = false): void {
  mainWindow = new BrowserWindow({
    ...(backgroundTest ? { show: false } : {}),
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 480,
    backgroundColor: '#1e1e1e',
    title: 'Shale',
    icon: app.isPackaged ? undefined : DEVELOPMENT_ICON,
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? {
      trafficLightPosition: { x: 12, y: 9 },
    } : {
      titleBarOverlay: { color: starting ? '#1e1e1e' : '#f6f6f6', symbolColor: starting ? '#dddddd' : '#333333', height: 32 },
    }),
    webPreferences: {
      ...(backgroundTest ? { backgroundThrottling: false } : {}),
      preload: path.join(__dirname, 'preload.js'),
      // Native Shale plugins have the same machine access as the user.
      // Keep the restricted host by default; trust is a per-install choice.
      contextIsolation: !desktopConfig?.trustedPlugins,
      nodeIntegration: !!desktopConfig?.trustedPlugins,
      nodeIntegrationInSubFrames: false,
      sandbox: !desktopConfig?.trustedPlugins,
      webviewTag: true,
      additionalArguments: [`--shale-version=${app.getVersion()}`, ...(desktopConfig?.trustedPlugins ? [`--shale-native-vault=${encodeURIComponent(desktopConfig.vaultPath ?? '')}`] : [])],
    },
  });
  mainWindow.webContents.setUserAgent(`${mainWindow.webContents.getUserAgent()} ShaleDesktop`);
  bindIme(mainWindow.webContents, 'editor');
  if (['darwin', 'win32'].includes(process.platform) && !customProfile && app.isPackaged) {
    const window = mainWindow;
    const layer = process.platform === 'win32' ? windowsVim(app.getPath('userData')) : karabinerVim(app.getPath('home'));
    let command = false;
    const sync = () => layer.set(command && window.isFocused());
    window.webContents.ipc.on('ime:vim-command', (event, value: unknown) => {
      if (!desktopWindow(event)) return;
      command = value === true;
      sync();
    });
    window.on('focus', sync);
    window.on('blur', () => layer.set(false));
    window.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
      if (main && !inPlace) { command = false; layer.set(false); }
    });
    window.webContents.on('render-process-gone', () => { command = false; layer.set(false); });
    window.once('closed', () => layer.close());
  }
  configureWebViewer(mainWindow.webContents, () => serverPort, guest => {
    bindIme(guest, 'web');
    userscripts?.attach(guest);
    guest.on('focus', () => {
      void inputMethodService?.releaseAll(() => !guest.isDestroyed() && guest.isFocused())
        .catch(error => console.warn('释放 Vim 输入法请求失败', error));
    });
  });

  // Retain menu access behind F10, without a visible menu row or native accelerators.
  if (process.platform !== 'darwin') mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.on('will-navigate', (event, url) => {
    let target: URL;
    try { target = new URL(url); } catch { event.preventDefault(); return; }
    if (target.origin !== baseUrl(serverPort) || target.pathname !== '/') {
      event.preventDefault();
      if (target.origin !== baseUrl(serverPort) && /^https?:/.test(url)) void shell.openExternal(url);
    }
  });
  mainWindow.webContents.on('will-redirect', (event, url) => {
    let target: URL;
    try { target = new URL(url); } catch { event.preventDefault(); return; }
    if (target.origin !== baseUrl(serverPort) || target.pathname !== '/') event.preventDefault();
  });

  // Open external links (http/https not on our origin) in the system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      if (/^https?:/.test(url) && new URL(url).origin !== baseUrl(serverPort)) void shell.openExternal(url);
    } catch { /* Deny malformed URLs cleanly. */ }
    return { action: 'deny' };
  });

  const syncFullscreen = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const fullscreen = mainWindow.isFullScreen();
    // AppKit normally moves these buttons into a separate hover title bar.
    // In full screen the tab row supplies the controls, including after reload.
    if (process.platform === 'darwin') mainWindow.setWindowButtonVisibility(!fullscreen);
    mainWindow.webContents.send('desktop:fullscreen', fullscreen);
  };
  mainWindow.on('enter-full-screen', syncFullscreen);
  mainWindow.on('leave-full-screen', syncFullscreen);
  mainWindow.webContents.on('did-finish-load', syncFullscreen);
  mainWindow.on('maximize', syncFullscreen);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  const window = mainWindow;
  window.on('close', event => {
    if (finishingQuit || approvedClosures.has(window)) return;
    event.preventDefault();
    void requestWindowClose(window, process.platform !== 'darwin');
  });
  window.webContents.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) rendererReady.delete(window);
  });
  const renderer = watchRenderer(window, {
    available: () => workspaceEnabled && serverReady,
    closing: () => shuttingDown || finishingQuit || approvedClosures.has(window),
    pendingClose: () => quitRequest,
    ready: () => rendererReady.has(window),
    url: () => baseUrl(serverPort),
    record: event => serverProcess?.record(event),
    lost() {
      rendererReady.delete(window);
      void inputMethodService?.releaseAll().catch(() => {});
      if (pendingClose?.window === window) pendingClose.reject(new Error('页面已退出，无法确认保存结果。'));
    },
    async retry(signal, stalled) {
      const result = await dialog.showMessageBox(window, {
        type: 'warning', title: 'Shale', signal,
        message: stalled ? '工作区尚未响应。' : '无法自动恢复工作区。',
        detail: '重新打开会恢复上次保存的标签和内容。尚未保存的编辑可能丢失。',
        buttons: ['重新打开工作区', stalled ? '继续等待' : '稍后再试'],
        defaultId: stalled ? 1 : 0, cancelId: 1,
      });
      return result.response === 0;
    },
  });
  renderers.set(window, renderer);
  window.webContents.on('will-prevent-unload', event => {
    if (forcedClosures.has(window)) { event.preventDefault(); return; }
    approvedClosures.delete(window);
    finishingQuit = false;
    window.webContents.send('desktop:close-cancelled');
    dialog.showErrorBox('关闭已取消', '页面仍有未保存内容，请处理后再关闭');
  });

  // Show a real window before cold Vault indexing. A second click must focus
  // this window rather than looking as though the first launch did nothing.
  renderer.open();
  if (starting) void window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Shale</title>
<style>html{color-scheme:dark}body{margin:0;background:#1e1e1e;color:#91d5ad;display:grid;place-content:center;height:100vh}.drag{-webkit-app-region:drag;position:fixed;inset:0 140px auto 0;height:32px}[role=status]{animation:appear 200ms cubic-bezier(.2,0,0,1) 150ms both}@keyframes appear{from{opacity:0}}@media(prefers-reduced-motion:reduce){[role=status]{animation:none}}${startupLoaderCss}</style></head>
<body><div class="drag"></div><div role="status" aria-label="正在打开笔记库">${startupLoaderMarkup}</div></body></html>`)}`).catch(() => {
    // Workspace navigation can supersede the splash before it finishes.
  });
}

function remoteMenu() {
  const service = remoteMcp;
  if (!service || !mainWindow) return;
  const state = service.inspect();
  const actions: MenuItemConstructorOptions[] = [
    {
      label: state.enabled ? '停用学习助手 MCP' : '启用学习助手 MCP',
      click: () => { void service.setEnabled(!state.enabled).then(() => buildMenu()); },
    },
    ...(state.running ? [
      { type: 'separator' as const },
      { label: '复制本机直连配置（127.0.0.1）', click: () => { if (state.localConfig) clipboard.writeText(state.localConfig); } },
      { label: '重置本机令牌', click: () => { service.resetLocalToken(); } },
      ...(state.remoteUrl ? [
        { type: 'separator' as const },
        { label: '复制公网 MCP 地址', click: () => clipboard.writeText(state.remoteUrl) },
        { label: '复制一次性配对码（10 分钟）', click: () => { clipboard.writeText(service.createInvite()); } },
        { type: 'separator' as const },
        { label: '已授权的公网连接（' + state.connections.length + '）', enabled: false },
        ...state.connections.map(({ label, id }) => ({ label: '撤销 ' + label + ' · ' + id.slice(0, 6), click: () => { service.revoke(id); } })),
      ] : []),
    ] : []),
  ];
  Menu.buildFromTemplate(actions).popup({ window: mainWindow });
}

function buildMenu(): void {
  const isMac = process.platform === 'darwin';
  // Native menus dispatch the same registered commands as the palette/hotkeys.
  const command = (id: DesktopCommand) => () => {
    const window = mainWindow;
    if (!window) return;
    if ((id === 'app:reload' || id === 'app:force-reload') && renderers.get(window)?.retryFailed()) return;
    if (!rendererReady.has(window)) {
      if (id === 'app:quit') { app.quit(); return; }
      if (id === 'workspace:close-window') { window.close(); return; }
    }
    window.webContents.send('desktop:command', id);
  };
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ label: 'Shale', submenu: [
      { role: 'about' as const, label: '关于 Shale' },
      { type: 'separator' as const },
      { label: '设置…', click: command('settings') },
      { type: 'separator' as const },
      { role: 'services' as const, label: '服务' },
      { type: 'separator' as const },
      { role: 'hide' as const, label: '隐藏 Shale' },
      { role: 'hideOthers' as const, label: '隐藏其他' },
      { role: 'unhide' as const, label: '全部显示' },
      { type: 'separator' as const },
      { role: 'quit' as const, label: '退出 Shale' },
    ] }] : []),
    {
      label: "文件",
      submenu: [
        { label: '新建笔记', click: command('new') },
        { label: '打开笔记…', click: command('files') },
        { label: '保存', click: command('save') },
        { label: '导出为 PDF…', click: command('workspace:export-pdf') },
        { type: 'separator' },
        { label: "信任原生插件 (下次启动生效)", type: 'checkbox', checked: !!desktopConfig?.trustedPlugins,
          click: async (item) => { const cfg = await readConfig(); cfg.trustedPlugins = item.checked; await writeConfig(cfg); } },
        { label: "切换仓库…", click: command('vault-switch') },
        {
          label: "打开仓库文件夹",
          click: async () => {
            try { await openExistingPath(await effectiveVaultPath(DATA_DIR(), desktopConfig?.vaultPath)); }
            catch (error) { dialog.showErrorBox('无法打开笔记库', String(error)); }
          },
        },
        { type: 'separator' },
        ...(remoteMcp ? [{ label: '远程学习助手', click: remoteMenu }] : []),
        { label: "打开数据文件夹", click: () => shell.openPath(DATA_DIR()) },
        { label: "打开日志", click: () => shell.openPath(LOG_FILE()) },
        ...(isMac ? [{ label: '保存输入法诊断', click: async () => {
          try { shell.showItemInFolder(await saveImeHistory()); }
          catch (error) { dialog.showErrorBox('无法保存输入法诊断', String(error)); }
        } }] : []),
        { type: 'separator' },
        isMac ? { role: 'close', label: '关闭窗口' } : { role: 'quit', label: '退出' },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'pasteAndMatchStyle', label: '粘贴并匹配样式' },
        { role: 'delete', label: '删除' },
        { role: 'selectAll', label: '全选' },
        ...(isMac ? [{ type: 'separator' as const }, { role: 'startSpeaking' as const, label: '开始朗读' },
          { role: 'stopSpeaking' as const, label: '停止朗读' }] : []),
      ],
    },
    {
      label: "显示",
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
      ],
    },
    {
      label: "窗口",
      submenu: [
        { role: 'minimize', label: '最小化' },
        ...(isMac ? [{ role: 'zoom' as const, label: '缩放' }, { role: 'close' as const, label: '关闭窗口' },
          { type: 'separator' as const }, { role: 'front' as const, label: '全部置于顶层' },
          { role: 'window' as const, label: '窗口' }] : [{ role: 'close' as const, label: '关闭窗口' }]),
      ],
    },
    {
      role: 'help',
      submenu: [
        {
          label: "GitHub 上的 Shale",
          click: () => shell.openExternal('https://github.com/AlexbeatsZ/shale'),
        },
      ],
    },
  ];
  const roleCommands: Partial<Record<NonNullable<MenuItemConstructorOptions['role']>, DesktopCommand>> = {
    undo: 'editor:undo', redo: 'editor:redo', cut: 'native:cut', copy: 'native:copy', paste: 'native:paste',
    pasteAndMatchStyle: 'native:paste-plain', delete: 'native:delete', selectAll: 'native:select-all',
    reload: 'app:reload', forceReload: 'app:force-reload', toggleDevTools: 'app:toggle-devtools',
    resetZoom: 'app:reset-zoom', zoomIn: 'app:zoom-in', zoomOut: 'app:zoom-out', togglefullscreen: 'app:toggle-fullscreen',
    minimize: 'app:minimize', zoom: 'app:zoom-window', close: 'workspace:close-window', quit: 'app:quit',
    hide: 'app:hide', hideOthers: 'app:hide-others', unhide: 'app:unhide', front: 'app:bring-to-front',
    startSpeaking: 'native:start-speaking', stopSpeaking: 'native:stop-speaking',
  };
  const withoutShortcuts = (items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] => items.map(item => {
    const id = item.role ? roleCommands[item.role] : undefined;
    const next = { ...item, accelerator: '' };
    // A native role's selector can execute before click on Mac; remove it for catalog actions.
    if (id) { delete next.role; next.id = id; next.click = command(id); }
    if (Array.isArray(item.submenu)) next.submenu = withoutShortcuts(item.submenu);
    return next;
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(withoutShortcuts(template)));
}

// Only the local app's top-level frame may operate native desktop chrome.
function desktopWindow(event: IpcMainEvent | IpcMainInvokeEvent): BrowserWindow | null {
  const frame = event.senderFrame;
  if (!mainWindow || !frame || event.sender !== mainWindow.webContents || frame !== event.sender.mainFrame) return null;
  try {
    return new URL(frame.url).origin === baseUrl(serverPort) ? mainWindow : null;
  } catch {
    return null;
  }
}

function registerTitleBar(): void {
  ipcMain.handle('desktop:open-application-menu', (event) => {
    const win = desktopWindow(event);
    const menu = Menu.getApplicationMenu();
    if (!win || !menu) return;
    return new Promise<void>((resolve) => menu.popup({
      window: win,
      x: 0,
      y: 32,
      callback: resolve,
    }));
  });
  ipcMain.on('desktop:titlebar-theme', (event, dark: boolean) => {
    const win = desktopWindow(event);
    if (win && process.platform !== 'darwin' && typeof dark === 'boolean') win.setTitleBarOverlay({
      color: dark ? '#262626' : '#f6f6f6',
      symbolColor: dark ? '#dadada' : '#333333',
    });
  });
}

// ---------------------------------------------------------------------------
// App lifecycle
// ---------------------------------------------------------------------------
function registerDesktopRequests(): RemoteMcpService {
  ipcMain.handle('desktop:theme-colors', event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    if (process.platform !== 'darwin' && process.platform !== 'win32') return { label: '当前桌面未提供系统主题色' };
    const accent = systemPreferences.getAccentColor();
    return /^[0-9a-f]{8}$/i.test(accent) ? { seed: `#${accent.slice(0, 6)}`, label: '系统强调色' } : { label: '系统未提供可用强调色' };
  });
  const macismPath = process.platform === 'darwin' ? path.join(app.getPath('home'), '.local', 'bin', 'macism') : undefined;
  const inputMethod = inputMethodService = new InputMethodService(inputMethodBackend(path.join(
    app.isPackaged ? path.join(process.resourcesPath, 'input-method') : path.join(__dirname, '..', '.gen', 'input-method', process.arch),
    process.platform === 'win32' ? 'im-select.exe' : 'im-select'), process.pid,
    macismPath && existsSync(macismPath) ? macismPath : undefined),
    () => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused(),
    owner => {
      // A <webview> guest reports the root window's focus (Chromium
      // CrossProcessFrameConnector::HasFocus), so getFocusedWebContents()
      // names the guest even while the Markdown editor has focus. Ask the
      // host DOM, which knows whether its <webview> element holds focus.
      const host = mainWindow?.webContents;
      if (!host || host.isDestroyed()) return false;
      return host.executeJavaScript(`(() => {
        const active = document.activeElement;
        return document.hasFocus() && !active?.closest('[hidden], [inert]') &&
          active?.matches('.cm-content, .cm-vim-panel *') &&
          active.closest('.cm-editor')?.dataset.vimOwner === ${JSON.stringify(owner)};
      })()`)
        .then(Boolean, () => false);
    }, macContext && {
      source: macContext.source,
      marked: () => macContext?.inspect() === 'marked',
      trace: event => imeHistory.record('editor', event),
    });
  ipcMain.handle('desktop:input-method-list', event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    return inputMethod.list();
  });
  ipcMain.handle('desktop:input-method-update', (event, request: unknown) => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    return inputMethod.update(request);
  });
  ipcMain.handle('desktop:action', (event, action: unknown) => {
    const window = desktopWindow(event);
    if (!window) throw new Error('Local application frame required');
    performDesktopAction(window, action);
  });
  ipcMain.handle('desktop:edit', (event, action: unknown) => {
    const window = desktopWindow(event);
    if (!window) throw new Error('Local application frame required');
    performNativeEdit(window.webContents, action);
  });

  const keychainHelper = process.platform === 'darwin' && app.isPackaged && !(customProfile && app.commandLine.hasSwitch('use-mock-keychain'))
    ? path.join(process.resourcesPath, 'mcp-tunnel', 'mcp-keychain') : undefined;
  const agentSecureStorage = createAgentSecureStorage(keychainHelper);
  installAgentHost(desktopWindow, DATA_DIR(), baseUrl(serverPort), agentSecureStorage);
  const remote = remoteMcp = new RemoteMcpService({
    dataDir: DATA_DIR(),
    server: baseUrl(serverPort),
    pdf: async (request, signal) => {
      const contents = mainWindow?.webContents;
      if (!contents || contents.isDestroyed() || new URL(contents.getURL()).origin !== baseUrl(serverPort))
        throw Error('请打开 Shale 窗口。');
      return pdfClient(contents)(request, signal);
    },
    approve: async (detail, signal) => {
      if (!mainWindow) return false;
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'question', message: '允许本次远程操作？',
        detail, buttons: ['取消', '允许一次'], defaultId: 0, cancelId: 0, signal,
      });
      return answer.response === 1;
    },
    changed: () => {
      mainWindow?.webContents.send('desktop:mcp-changed');
      buildMenu();
    },
    log: event => serverProcess?.record(event),
  });
  ipcMain.handle('desktop:mcp-inspect', async event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    return remote.inspect();
  });
  ipcMain.handle('desktop:mcp-enabled', async (event, enabled) => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    return remote.setEnabled(enabled === true);
  });
  ipcMain.handle('desktop:mcp-configure', async (event, input) => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    return remote.configure(input && typeof input === 'object' ? input : {});
  });
  ipcMain.handle('desktop:mcp-copy-local', async event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    const cfg = remote.inspect().localConfig;
    if (!cfg) throw new Error('请先启用学习助手 MCP。');
    clipboard.writeText(cfg);
  });
  ipcMain.handle('desktop:mcp-copy-remote', async event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    const url = remote.inspect().remoteUrl;
    if (!url) throw new Error('尚未配置公网 HTTPS 域名。');
    clipboard.writeText(url);
  });
  ipcMain.handle('desktop:mcp-invite', async event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    const code = remote.createInvite();
    clipboard.writeText(code);
    return code;
  });
  ipcMain.handle('desktop:mcp-revoke', async (event, id) => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    if (typeof id !== 'string' || !id) throw new Error('无效的连接标识。');
    return remote.revoke(id);
  });
  ipcMain.handle('desktop:mcp-reset-local', async event => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    return remote.resetLocalToken();
  });
  ipcMain.on('desktop:renderer-ready', (event, ready: unknown) => {
    const window = desktopWindow(event);
    if (!window) return;
    if (ready === true) {
      rendererReady.add(window);
      renderers.get(window)?.mounted();
    } else if (rendererReady.delete(window)) renderers.get(window)?.unmounted();
  });
  ipcMain.on('desktop:close-result', (event, token: unknown, result: unknown) => {
    const window = desktopWindow(event);
    if (!window || !pendingClose || pendingClose.window !== window || pendingClose.token !== token) return;
    const answer = result as { ok?: unknown; error?: unknown } | null;
    if (answer?.ok === true) pendingClose.resolve();
    else pendingClose.reject(new Error(typeof answer?.error === 'string' ? answer.error : '保存未完成'));
  });
  ipcMain.handle('desktop:open-vault-path', async (event, requested: unknown) => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    if (typeof requested !== 'string' || !requested.trim() || requested.length > 32768 || requested.includes('\0')) throw new Error('文件路径无效');
    if (path.isAbsolute(requested) || requested.startsWith('~/')) throw new Error('只允许打开当前笔记库内的相对路径');
    const vault = await effectiveVaultPath(DATA_DIR(), desktopConfig?.vaultPath);
    const target = path.resolve(vault, requested);
    const relative = path.relative(vault, target);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('相对路径必须位于当前笔记库内');
    const [realVault, realTarget] = await Promise.all([fs.realpath(vault), fs.realpath(target)]);
    const realRel = path.relative(realVault, realTarget);
    if (!realRel || realRel === '..' || realRel.startsWith('..' + path.sep) || path.isAbsolute(realRel)) throw new Error('目标路径超出当前笔记库范围');
    await openExistingPath(realTarget);
  });
  ipcMain.handle('desktop:reveal-vault-path', async (event, requested: unknown) => {
    if (!desktopWindow(event)) throw new Error('Local application frame required');
    if (typeof requested !== 'string') throw new Error('文件路径无效');
    await revealVaultItem(DATA_DIR(), requested, desktopConfig?.vaultPath);
  });
  ipcMain.handle('desktop:export-pdf', async (event, request: unknown) => {
    const window = desktopWindow(event);
    if (!window) throw new Error('Local application frame required');
    return exportHtmlToPdf({ parent: window, serverUrl: baseUrl(serverPort), request });
  });
  return remote;
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && desktopConfig) createWindow(!serverReady || !workspaceEnabled);
  });

  app.whenReady().then(async () => {
    try {
      if (!app.isPackaged && process.platform === 'darwin') app.dock?.setIcon(DEVELOPMENT_ICON);
      const cfg = await ensureVault(await readConfig());
      if (!cfg) { app.quit(); return; }
      desktopConfig = cfg;
      await writeConfig(cfg);
      if (process.platform === 'darwin') {
        const base = app.isPackaged ? path.join(process.resourcesPath, 'input-method')
          : path.join(__dirname, '..', '.gen', 'input-method', process.arch);
        macContext = require(path.join(base, 'im-select-context.node')) as MacContext;
        systemPreferences.subscribeNotification(macContext.notification, () => {
          if (!mainWindow?.isFocused()) return;
          // Distributed notifications can arrive after a subsequent Normal
          // command. Only the synchronous source comparison can veto it.
          imeHistory.record('system', macContext!.kind());
        });
        // Local on-demand snapshot, even after switching away to report an incident.
        process.on('SIGUSR2', () => { void saveImeHistory().catch(() => console.warn('无法保存输入法诊断')); });
      }
      registerTitleBar();
      createWindow(true);
      await startServer(cfg);
      buildMenu();
      const remote = registerDesktopRequests();
      buildMenu();
      userscripts = new UserscriptService({ dataDir: DATA_DIR(), fallbackVault: cfg.vaultPath,
        window: () => mainWindow, hostAllowed: event => !!desktopWindow(event) });
      await userscripts.start();
      workspaceEnabled = true;
      resumeWorkspace();
      if (serverReady) await remote.start();
    } catch (err) {
      shuttingDown = true;
      remoteMcp?.stop();
      await userscripts?.stop().catch(() => {});
      await serverProcess?.stop();
      if (!quitRequested && !finishingQuit) dialog.showErrorBox('Shale failed to start', String(err instanceof Error ? err.stack ?? err.message : err));
      finishingQuit = true;
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', (event) => {
    if (!finishingQuit && mainWindow && !mainWindow.isDestroyed()) {
      event.preventDefault();
      void requestWindowClose(mainWindow, true);
      return;
    }
    if (!finishingQuit && (remoteMcp || serverProcess || userscripts)) {
      event.preventDefault();
      if (!quitRequest) quitRequest = Promise.resolve().then(async () => {
        shuttingDown = true;
        remoteMcp?.stop();
        await Promise.all([userscripts?.stop()]);
        await serverProcess?.stop();
        finishingQuit = true;
        app.quit();
      })
        .catch(error => { shuttingDown = false; dialog.showErrorBox('无法退出 Shale', String(error)); }).finally(() => { quitRequest = undefined; });
      return;
    }
  });
}
