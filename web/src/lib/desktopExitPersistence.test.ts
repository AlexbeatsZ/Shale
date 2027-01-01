import { AgentQuestions } from '../../../desktop/src/agentInteraction';
import { PageSessionCache, PrefixTracker } from '../../../desktop/src/agentSessionCache';
import { karabinerVim } from '../../../desktop/src/vimShortcuts';
import { ImeHistory } from '../../../desktop/src/imeMonitor';
import { InputMethodService } from '../../../desktop/src/inputMethod';
import { desktopActions } from '../../../desktop/src/bridge';
import { performNativeEdit } from '../../../desktop/src/editShortcuts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';
import { writeJson } from '../../../desktop/src/files';
import * as rendererRecovery from '../../../desktop/src/rendererRecovery';
import * as startupLoader from '../../../desktop/src/startupLoader';

const sourceFile = fileURLToPath(new URL('../../../desktop/src/main.ts', import.meta.url));
const nativeRequire = createRequire(import.meta.url);
const compiled = transpileModule(readFileSync(sourceFile, 'utf8'), {
  compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

function fixture(platform = 'win32', switches: string[] = []) {
  vi.useFakeTimers();
  const application = Object.assign(new EventEmitter(), {
    requestSingleInstanceLock: () => true,
    whenReady: () => new Promise<void>(() => {}),
    quit: vi.fn(),
    isPackaged: false,
    getPath: () => 'C:/fixture/profile', setPath: vi.fn(), setName: vi.fn(), setAppUserModelId: vi.fn(),
    commandLine: {
      getSwitchValue: (name: string) => name === 'user-data-dir' ? 'C:/fixture/profile' : '',
      hasSwitch: (name: string) => switches.includes(name),
      appendSwitch: vi.fn(),
    },
    setActivationPolicy: vi.fn(),
    getVersion: () => '0.1.67',
  });
  const ipc = Object.assign(new EventEmitter(), { handle: vi.fn() });
  const launcher = { stop: vi.fn(), inspect: vi.fn(() => ({ enabled: false, running: false, port: 18749, origin: '', localUrl: '', remoteUrl: '', localConfig: '', connections: [], vaultMismatch: false, error: '' })), setEnabled: vi.fn(), configure: vi.fn(), createInvite: vi.fn(), revoke: vi.fn(), resetLocalToken: vi.fn() };
  const inputBackend = { list: vi.fn().mockResolvedValue([{ id: 'english', label: 'English', english: true }]),
    select: vi.fn().mockResolvedValue(undefined) };
  const server = { record: vi.fn(), start: vi.fn().mockResolvedValue(8787), stop: vi.fn().mockResolvedValue(undefined) };
  const showErrorBox = vi.fn();
  const showMessageBox = vi.fn().mockResolvedValue({ response: 0 });
  const openExternal = vi.fn().mockResolvedValue(undefined);
  let window!: FakeWindow;
  class FakeWindow extends EventEmitter {
    vetoUnload = false;
    destroyed = false;
    url = 'http://127.0.0.1:8787/';
    webContents = Object.assign(new EventEmitter(), {
      mainFrame: { url: this.url },
      getURL: () => this.url,
      isCrashed: vi.fn(() => false),
      isDestroyed: vi.fn(() => false),
      executeJavaScript: vi.fn().mockResolvedValue(true),
      getUserAgent: () => 'Electron',
      setUserAgent: vi.fn(),
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      reload: vi.fn(),
      paste: vi.fn(),
    });
    close = vi.fn(() => {
      const event = { preventDefault: vi.fn() };
      this.emit('close', event);
      if (event.preventDefault.mock.calls.length) return;
      if (this.vetoUnload) { this.webContents.emit('will-prevent-unload'); return; }
      this.destroyed = true;
      this.emit('closed');
    });
    show = vi.fn();
    constructor(public options: Record<string, any>) { super(); window = this; }
    isDestroyed() { return this.destroyed; }
    isFocused() { return true; }
    setMenuBarVisibility() {}
    isFullScreen() { return false; }
    loadURL(url: string) { this.url = url; this.webContents.mainFrame.url = url; return Promise.resolve(); }
  }
  const moduleExports: Record<string, any> = {};
  const electron = { app: application, BrowserWindow: FakeWindow, ipcMain: ipc, dialog: { showErrorBox, showMessageBox }, shell: { openExternal },
    webContents: { getFocusedWebContents: () => window.webContents } };
  const agentExports = {};
  const agentStorage = { createAgentSecureStorage: () => ({ encrypt: vi.fn(), decrypt: vi.fn() }) };
  const agentSource = fileURLToPath(new URL('../../../desktop/src/agentHost.ts', import.meta.url));
  runInNewContext(transpileModule(readFileSync(agentSource, 'utf8'), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022, esModuleInterop: true } }).outputText, {
    exports: agentExports, require: (id: string) => id === 'electron' ? electron : id === './agentAccess' ? { accessStore: () => ({ access: vi.fn() }) }
      : id === './paths' ? { effectiveVaultPath: vi.fn(), openExistingPath: vi.fn() }
      : id === './agentPromptLibrary' ? { promptLibrary: () => ({ view: vi.fn(), capture: vi.fn() }) }
      : id === './agentMemoryQueue' ? { memoryQueue: () => ({ action: vi.fn(), saved: vi.fn(), reset: vi.fn(), wake: vi.fn() }) }
      : id === './agentSessionCache' ? { PageSessionCache, PrefixTracker }
      : id === './agentInteraction' ? { AgentQuestions } : id.startsWith('./agent') ? {} : nativeRequire(id),
  });
  const actionExports: Record<string, any> = {};
  const actionSource = fileURLToPath(new URL('../../../desktop/src/nativeActions.ts', import.meta.url));
  runInNewContext(transpileModule(readFileSync(actionSource, 'utf8'), { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText, {
    exports: actionExports, require: (id: string) => id === 'electron' ? electron : { desktopActions }, process: { platform },
  });
  runInNewContext(compiled + '\nexports.fixture = { startServer, createWindow, requestWindowClose, initialize: (launcher, server) => { serverPort = 8787; serverReady = workspaceEnabled = true; serverProcess = server; registerDesktopRequests(); remoteMcp = launcher; } };', {
    exports: moduleExports,
    require: (id: string) => id === './pdfExport' ? { exportHtmlToPdf: vi.fn() } : id === './agentSecureStorage' ? agentStorage : id === './agentRemote' ? { RemoteMcpService: class { constructor() { return launcher; } } } : id === './agentVisual' ? { pdfClient: vi.fn() } : id === './vimShortcuts' ? { karabinerVim } : id === './agentHost' ? agentExports : id === './imeMonitor' ? { ImeHistory } : id === './rendererRecovery' ? rendererRecovery : id === './startupLoader' ? startupLoader : id === './editShortcuts' ? { performNativeEdit } : id === 'electron' ? electron : id === './inputMethod' ? { InputMethodService, inputMethodBackend: () => inputBackend } : id === './nativeActions' ? actionExports : id === './paths' ? {} : id === './files' ? { writeJson } : id === './serverProcess' ? { ServerProcess: class { start = server.start; stop = server.stop; } } : id === './userscripts/service' ? {} : id === './webViewer' ? { configureWebViewer: () => {} } : nativeRequire(id),
    process: { platform, arch: 'x64', execPath: 'Shale', env: {} },
    __dirname: fileURLToPath(new URL('../../../desktop/src', import.meta.url)),
    URL, Buffer, setTimeout, clearTimeout, console,
  });
  moduleExports.fixture.initialize(launcher, server);
  moduleExports.fixture.createWindow();
  ipc.emit('desktop:renderer-ready', { sender: window.webContents, senderFrame: window.webContents.mainFrame }, true);
  const token = () => window.webContents.send.mock.calls.filter(call => call[0] === 'desktop:prepare-close').at(-1)![1];
  const reply = (result: { ok: boolean; error?: string }, requestedToken = token(), guest = false) => {
    const sender = guest ? { mainFrame: window.webContents.mainFrame } : window.webContents;
    ipc.emit('desktop:close-result', { sender, senderFrame: window.webContents.mainFrame }, requestedToken, result);
  };
  return { application, window, launcher, server, inputBackend, showErrorBox, showMessageBox,
    boot: () => moduleExports.fixture.startServer({ vaultPath: "vault" }) as Promise<void>,
    markReady: (ready: boolean) => ipc.emit('desktop:renderer-ready', { sender: window.webContents, senderFrame: window.webContents.mainFrame }, ready), openExternal, token, reply,
    invoke: (channel: string, event: unknown, ...args: unknown[]) => ipc.handle.mock.calls.find(call => call[0] === channel)![1](event, ...args),
    close: (quit: boolean) => moduleExports.fixture.requestWindowClose(window, quit) as Promise<void> };
}

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('desktop close coordinator against the production main implementation', () => {
  it('keeps background automation hidden only when both isolated testing switches are supplied', () => {
    const background = fixture('darwin', ['use-mock-keychain', 'shale-test-background']);
    expect(background.application.setActivationPolicy).toHaveBeenCalledWith('accessory');
    expect(background.window.options.show).toBe(false);
    expect(background.window.options.webPreferences.backgroundThrottling).toBe(false);
    const regular = fixture('darwin', ['shale-test-background']);
    expect(regular.application.setActivationPolicy).not.toHaveBeenCalled();
    expect(regular.window.options.show).toBeUndefined();
  });
  it('allows only enumerated desktop actions from the local main frame', () => {
    const host = fixture('darwin'), frame = host.window.webContents.mainFrame;
    for (const event of [{ sender: {}, senderFrame: frame }, { sender: host.window.webContents, senderFrame: { url: frame.url } }])
      expect(() => host.invoke('desktop:action', event, 'app:reload')).toThrow('Local application frame required');
    const current = { sender: host.window.webContents, senderFrame: frame };
    expect(() => host.invoke('desktop:action', current, 'unknown-action')).toThrow('Unsupported desktop action');
    host.invoke('desktop:action', current, 'app:reload');
    expect(host.window.webContents.reload).toHaveBeenCalledOnce();
  });

  it('rejects guest edit IPC and arbitrary methods while allowing native paste from the local frame', () => {
    const host = fixture('darwin'), frame = host.window.webContents.mainFrame;
    for (const event of [{ sender: {}, senderFrame: frame }, { sender: host.window.webContents, senderFrame: { url: frame.url } }])
      expect(() => host.invoke('desktop:edit', event, 'paste')).toThrow('Local application frame required');
    const current = { sender: host.window.webContents, senderFrame: frame };
    for (const action of ['reload', '__proto__', 'constructor', null, {}])
      expect(() => host.invoke('desktop:edit', current, action)).toThrow('Unsupported native edit action');
    host.invoke('desktop:edit', current, 'paste');
    expect(host.window.webContents.paste).toHaveBeenCalledOnce();
    expect(host.window.webContents.reload).not.toHaveBeenCalled();
  });

  it('restricts input-method IPC to the local main frame and only selects English', async () => {
    const host = fixture('darwin'), frame = host.window.webContents.mainFrame;
    for (const event of [{ sender: {}, senderFrame: frame }, { sender: host.window.webContents, senderFrame: { url: frame.url } }])
      for (const channel of ['desktop:input-method-list', 'desktop:input-method-update'])
        expect(() => host.invoke(channel, event, { owner: 'one', mode: 'normal' })).toThrow('Local application frame');
    const current = { sender: host.window.webContents, senderFrame: frame };
    await host.invoke('desktop:input-method-update', current, { owner: 'one', mode: 'normal' });
    expect(host.inputBackend.select).toHaveBeenLastCalledWith({ source: 'english', open: false });
    await host.invoke('desktop:input-method-update', current, { owner: 'one', mode: 'insert' });
    await host.invoke('desktop:input-method-update', current, { owner: 'one', mode: 'release' });
    expect(host.inputBackend.select).toHaveBeenCalledExactlyOnceWith({ source: 'english', open: false });
  });

  it('still waits for the application to save after a guest frame starts loading', async () => {
    const host = fixture('darwin');
    host.window.webContents.emit('did-start-loading');
    host.window.webContents.emit('did-start-navigation', {}, 'about:blank', false, false);
    const closing = host.close(true);
    expect(host.token()).toBeTruthy();
    expect(host.server.stop).not.toHaveBeenCalled();
    host.reply({ ok: true });
    await closing;
    expect(host.server.stop).toHaveBeenCalledOnce();
    expect(host.application.quit).toHaveBeenCalledOnce();
  });

  it('closes a page without a mounted renderer immediately', async () => {
    const host = fixture('darwin');
    host.markReady(false);
    await host.close(false);
    expect(host.window.destroyed).toBe(true);
    expect(host.window.webContents.send.mock.calls.some(call => call[0] === 'desktop:prepare-close')).toBe(false);
  });
  it('lets the user close a crashed renderer explicitly', async () => {
    const host = fixture('darwin');
    host.window.webContents.isCrashed.mockReturnValue(true);
    host.showMessageBox.mockResolvedValueOnce({ response: 1 });
    await host.close(false);
    expect(host.window.destroyed).toBe(true);
    expect(host.showMessageBox).toHaveBeenCalledOnce();
  });
  it('keeps application URLs out of the system browser while delegating external note hyperlinks', () => {
    const host = fixture();
    const open = host.window.webContents.setWindowOpenHandler.mock.calls[0]![0] as unknown as (details: { url: string }) => { action: string };
    expect(host.window.webContents.setUserAgent).toHaveBeenCalledWith('Electron ShaleDesktop');
    expect(open({ url: 'http://127.0.0.1:8787/note/note.md' })).toEqual({ action: 'deny' });
    expect(host.openExternal).not.toHaveBeenCalled();
    expect(open({ url: 'https://example.com/' })).toEqual({ action: 'deny' });
    expect(host.openExternal).toHaveBeenCalledWith('https://example.com/');
  });
  it('rejects MCP and Agent IPC from guests, subframes and nonlocal origins before any operation', async () => {
    const host = fixture();
    const frame = host.window.webContents.mainFrame;
    const denied = [
      { sender: {}, senderFrame: frame },
      { sender: host.window.webContents, senderFrame: { url: frame.url } },
      { sender: host.window.webContents, senderFrame: null },
    ];
    for (const event of denied) for (const channel of ['desktop:mcp-inspect', 'desktop:mcp-enabled', 'desktop:mcp-configure', 'desktop:mcp-copy-local', 'desktop:mcp-copy-remote', 'desktop:mcp-invite', 'desktop:mcp-revoke', 'desktop:mcp-reset-local',
      'agent:access', 'agent:outputs', 'agent:open-local', 'agent:import-local', 'agent:local-image', 'agent:page-info', 'agent:quotas', 'agent:model-test', 'agent:account-manage', 'agent:skills', 'agent:login', 'agent:accounts', 'agent:import', 'agent:models', 'agent:start', 'agent:stop', 'agent:importFragment', 'agent:remove']) {
      await expect(host.invoke(channel, event, 'Start')).rejects.toThrow('Local application frame');
    }
    frame.url = 'https://untrusted.example/';
    await expect(host.invoke('agent:start', { sender: host.window.webContents, senderFrame: frame })).rejects.toThrow('Local application frame');
    await expect(host.invoke('desktop:mcp-invite', { sender: host.window.webContents, senderFrame: frame })).rejects.toThrow('Local application frame');
  });
  it('intercepts the native close, ignores stale or guest replies and stops the server and remote MCP after renderer acknowledgement', async () => {
    const host = fixture();
    host.window.close();
    const closing = host.close(true);
    expect(host.window.destroyed).toBe(false);
    expect(host.application.quit).not.toHaveBeenCalled();
    host.reply({ ok: true }, 'stale');
    host.reply({ ok: true }, host.token(), true);
    await vi.advanceTimersByTimeAsync(0);
    expect(host.launcher.stop).not.toHaveBeenCalled();
    host.reply({ ok: true });
    await closing;
    expect(host.launcher.stop).toHaveBeenCalledOnce();
    expect(host.application.quit).toHaveBeenCalledOnce();
    expect(host.server.stop).toHaveBeenCalledOnce();
  });

  it('retains the window and service on a failed save, then accepts a fresh close attempt', async () => {
    const host = fixture();
    const failing = host.close(true);
    const oldToken = host.token();
    host.reply({ ok: false, error: 'disk full' });
    await failing;
    expect(host.window.destroyed).toBe(false);
    expect(host.application.quit).not.toHaveBeenCalled();
    expect(host.launcher.stop).not.toHaveBeenCalled();
    expect(host.showErrorBox).toHaveBeenCalledWith('无法关闭 Shale', expect.stringContaining('disk full'));
    const retry = host.close(true);
    expect(host.token()).not.toBe(oldToken);
    host.reply({ ok: true }, oldToken);
    expect(host.application.quit).not.toHaveBeenCalled();
    host.reply({ ok: true });
    await retry;
    expect(host.application.quit).toHaveBeenCalledOnce();
  });

  it('cancels a timed-out close and ignores the late successful save acknowledgement', async () => {
    const host = fixture();
    const closing = host.close(true);
    const token = host.token();
    await vi.advanceTimersByTimeAsync(30_000);
    await closing;
    expect(host.application.quit).not.toHaveBeenCalled();
    expect(host.window.webContents.send.mock.calls.some(call => call[0] === 'desktop:close-cancelled')).toBe(true);
    host.reply({ ok: true }, token);
    await vi.advanceTimersByTimeAsync(0);
    expect(host.application.quit).not.toHaveBeenCalled();
  });

  it('routes Cmd-Q through the same acknowledgement barrier while the renderer is still alive', async () => {
    const host = fixture('darwin');
    const event = { preventDefault: vi.fn() };
    host.application.emit('before-quit', event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(host.window.destroyed).toBe(false);
    expect(host.server.stop).not.toHaveBeenCalled();
    expect(host.launcher.stop).not.toHaveBeenCalled();
    const closing = host.close(true);
    host.reply({ ok: true });
    await closing;
    expect(host.application.quit).toHaveBeenCalledOnce();
  });

  it('closes a macOS window normally after saving without stopping the background application', async () => {
    const host = fixture('darwin');
    host.window.close();
    const closing = host.close(false);
    host.reply({ ok: true });
    await closing;
    expect(host.window.destroyed).toBe(true);
    expect(host.launcher.stop).not.toHaveBeenCalled();
    expect(host.application.quit).not.toHaveBeenCalled();
    expect(host.server.stop).not.toHaveBeenCalled();
  });

  it('keeps a normal unload veto effective and requires another acknowledgement next time', async () => {
    const host = fixture('darwin');
    host.window.vetoUnload = true;
    const closing = host.close(false);
    host.reply({ ok: true });
    await closing;
    expect(host.window.destroyed).toBe(false);
    const oldToken = host.token();
    host.window.vetoUnload = false;
    const retry = host.close(false);
    expect(host.token()).not.toBe(oldToken);
    host.reply({ ok: true });
    await retry;
    expect(host.window.destroyed).toBe(true);
  });

  it('keeps HTTP alive when quitting is vetoed after a successful save, then retries normally', async () => {
    const host = fixture('darwin');
    host.window.vetoUnload = true;
    const closing = host.close(true);
    host.reply({ ok: true });
    await closing;
    expect(host.window.destroyed).toBe(false);
    expect(host.server.stop).not.toHaveBeenCalled();
    expect(host.application.quit).not.toHaveBeenCalled();
    expect(host.window.webContents.send.mock.calls.some(call => call[0] === 'desktop:close-cancelled')).toBe(true);
    host.window.vetoUnload = false;
    const retry = host.close(true);
    host.reply({ ok: true });
    await retry;
    expect(host.window.destroyed).toBe(true);
    expect(host.server.stop).toHaveBeenCalledOnce();
    expect(host.application.quit).toHaveBeenCalledOnce();
  });

  it('waits for asynchronous Electron window closure before stopping HTTP', async () => {
    const host = fixture('darwin');
    host.window.close.mockImplementationOnce(() => {});
    const closing = host.close(true);
    host.reply({ ok: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(host.server.stop).not.toHaveBeenCalled();
    host.window.destroyed = true;
    host.window.emit('closed');
    await closing;
    expect(host.server.stop).toHaveBeenCalledOnce();
  });

  it('still drains HTTP and quits if a helper fails after the window accepted closing', async () => {
    const host = fixture();
    host.launcher.stop.mockRejectedValueOnce(new Error('shutdown failure'));
    const closing = host.close(true);
    host.reply({ ok: true });
    await closing;
    expect(host.window.destroyed).toBe(true);
    expect(host.server.stop).toHaveBeenCalledOnce();
    expect(host.application.quit).toHaveBeenCalledOnce();
  });

  it('upgrades a pending macOS window close to Cmd-Q without starting a second save request', async () => {
    const host = fixture('darwin');
    host.window.close();
    const event = { preventDefault: vi.fn() };
    host.application.emit('before-quit', event);
    const closing = host.close(true);
    expect(host.window.webContents.send.mock.calls.filter(call => call[0] === 'desktop:prepare-close')).toHaveLength(1);
    host.reply({ ok: true });
    await closing;
    expect(host.launcher.stop).toHaveBeenCalledOnce();
    expect(host.application.quit).toHaveBeenCalledOnce();
  });
});


it('drains a failed service before a single startup retry and surfaces persistent failures', async () => {
  const first = fixture();
  first.server.start.mockRejectedValueOnce(new Error('transient'));
  await first.boot();
  expect(first.server.start).toHaveBeenCalledTimes(2);
  expect(first.server.stop.mock.invocationCallOrder[0]).toBeLessThan(first.server.start.mock.invocationCallOrder[1]);
  const broken = fixture();
  broken.server.start.mockRejectedValue(new Error('persistent'));
  await expect(broken.boot()).rejects.toThrow('persistent');
  expect(broken.server.start).toHaveBeenCalledTimes(2);
});

describe('desktop renderer recovery', () => {
  it.each(['crashed', 'oom', 'killed', 'launch-failed', 'integrity-failure'])('recovers a %s renderer without replacing the server', async reason => {
    const host = fixture();
    const load = vi.spyOn(host.window, 'loadURL');
    host.window.webContents.emit('render-process-gone', {}, { reason, exitCode: 5 });
    host.window.webContents.emit('did-fail-load', {}, -2, '', '', true);
    await vi.advanceTimersByTimeAsync(750);
    expect(load).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:8787');
    host.markReady(true);
    expect(host.window.webContents.send).toHaveBeenCalledWith('desktop:renderer-recovered');
    const closing = host.close(true);
    host.reply({ ok: true });
    await closing;
    expect(host.server.start).not.toHaveBeenCalled();
    expect(host.server.stop).toHaveBeenCalledOnce();
  });

  it('ignores subframes, aborted navigations and errors on a mounted editor', async () => {
    const host = fixture();
    const load = vi.spyOn(host.window, 'loadURL');
    host.window.webContents.emit('did-fail-load', {}, -2, '', '', true);
    host.window.webContents.emit('did-fail-load', {}, -2, '', '', false);
    host.window.webContents.emit('did-fail-load', {}, -3, '', '', true);
    await vi.advanceTimersByTimeAsync(30000);
    expect(load).not.toHaveBeenCalled();
    expect(host.showMessageBox).not.toHaveBeenCalled();
  });

  it('cancels stale retries on successful mount or close and asks before replacing a slow page', async () => {
    const host = fixture();
    const load = vi.spyOn(host.window, 'loadURL');
    host.window.webContents.emit('did-start-navigation', {}, host.window.url, false, true);
    host.showMessageBox.mockResolvedValueOnce({ response: 1 });
    await vi.advanceTimersByTimeAsync(30000);
    expect(host.showMessageBox).toHaveBeenCalledOnce();
    expect(load).not.toHaveBeenCalled();
    host.window.webContents.emit('did-fail-load', {}, -102, '', '', true);
    host.markReady(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(load).not.toHaveBeenCalled();
    host.window.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    await host.close(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(load).not.toHaveBeenCalled();
  });

  it('limits failed main loads even if no navigation event arrives', async () => {
    const host = fixture();
    const load = vi.spyOn(host.window, 'loadURL').mockRejectedValue(new Error('offline'));
    host.markReady(false);
    host.window.webContents.emit('did-fail-load', {}, -102, '', '', true);
    host.showMessageBox.mockResolvedValueOnce({ response: 1 });
    await vi.advanceTimersByTimeAsync(60000);
    expect(load).toHaveBeenCalledTimes(2);
    expect(host.showMessageBox).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(300000);
    load.mockRestore();
    const retry = vi.spyOn(host.window, 'loadURL');
    host.window.webContents.emit('did-start-navigation', {}, host.window.url, false, true);
    host.window.webContents.emit('did-fail-load', {}, -102, '', '', true);
    await vi.advanceTimersByTimeAsync(750);
    expect(retry).toHaveBeenCalledOnce();
  });
});

it('offers recovery if the app unmounts but never replaces the editor on a transient remount', async () => {
  const host = fixture();
  const load = vi.spyOn(host.window, 'loadURL');
  host.markReady(false);
  host.markReady(true);
  await vi.advanceTimersByTimeAsync(30000);
  expect(host.showMessageBox).not.toHaveBeenCalled();
  host.markReady(false);
  await vi.advanceTimersByTimeAsync(30000);
  expect(host.showMessageBox).toHaveBeenCalledOnce();
  expect(load).toHaveBeenCalledOnce();
});

it('does not reopen behind a pending close confirmation', async () => {
  const host = fixture();
  const load = vi.spyOn(host.window, 'loadURL');
  host.window.webContents.isCrashed.mockReturnValue(true);
  host.window.webContents.emit('render-process-gone', {}, { reason: 'killed', exitCode: 9 });
  let confirm!: () => void;
  host.showMessageBox.mockImplementationOnce(() => new Promise(resolve => {
    confirm = () => resolve({ response: 1 });
  }));
  const closing = host.close(true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(load).not.toHaveBeenCalled();
  confirm();
  await closing;
  expect(host.window.destroyed).toBe(true);
  expect(load).not.toHaveBeenCalled();
});
