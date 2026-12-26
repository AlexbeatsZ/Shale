import { app, BrowserWindow, session, type Session, type WebContents } from 'electron';
import path from 'node:path';
import { browserUserAgent, parseWebViewerUrl, webViewerPartition } from './webViewerAddress';
import { eventHotkey, hotkeySignature } from '../../packages/search-core/src/hotkeys';
import type { WebViewerHotkey } from './bridge';
import { nativeEditShortcut, performNativeEdit } from './editShortcuts';
import { webViewerMenu } from './webViewerMenu';

const configuredSessions = new WeakSet<Session>();

export function configureWebViewer(host: WebContents, runtimePort: () => number, attachScripts: (guest: WebContents) => void) {
  const runtimeUrl = (url: URL) => Number(url.port) === runtimePort();
  const allowed = (value: string) => {
    const url = parseWebViewerUrl(value);
    return url && !runtimeUrl(url);
  };

  const browsing = session.fromPartition(webViewerPartition);
  if (!configuredSessions.has(browsing)) {
    browsing.setUserAgent(browserUserAgent(browsing.getUserAgent(), app.getName()));
    browsing.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
    browsing.setPermissionCheckHandler(() => false);
    // Reject access to the app port through redirects, subresources and WebSockets.
    browsing.webRequest.onBeforeRequest((request, respond) => respond({ cancel: runtimeUrl(new URL(request.url)) }));
    configuredSessions.add(browsing);
  }

  host.on('will-attach-webview', (event, preferences, params) => {
    if (!host.getURL().startsWith(`http://127.0.0.1:${runtimePort()}/`) ||
        params.partition !== webViewerPartition || params.webpreferences || params.preload ||
        params.useragent || params.httpreferrer || !allowed(params.src)) {
      event.preventDefault();
      return;
    }

    Object.assign(preferences, {
      session: browsing,
      preload: path.join(__dirname, 'webViewerPreload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      plugins: false,
      enableBlinkFeatures: undefined,
      disableBlinkFeatures: undefined,
      safeDialogs: true,
    });
  });

  // A focused guest receives keys in its own process, so the host's capture
  // listener never sees them. The host publishes its bound signatures and
  // matching keys are handed back before the page or its menus consume them.
  let hotkeys = new Set<string>();
  host.ipc.on('webviewer:hotkeys', (_event, signatures: unknown) => {
    if (Array.isArray(signatures) && signatures.length <= 2000 && signatures.every(item => typeof item === 'string' && item.length <= 80))
      hotkeys = new Set(signatures);
  });
  const mac = process.platform === 'darwin';

  host.on('did-attach-webview', (_event, guest) => {
    // Enable the native tree once a Windows user actually opens a web guest.
    if (process.platform === 'win32' && !app.isAccessibilitySupportEnabled()) {
      app.setAccessibilitySupportEnabled(true);
    }
    attachScripts(guest);
    const openTab = (url: string) => {
      if (allowed(url) && !host.isDestroyed()) host.send('webviewer:open-tab', { guestId: guest.id, url });
    };
    let excerpt = { epoch: 0, label: '', keys: [] as string[] };
    const configureExcerpt = (_event: Electron.IpcMainEvent, id: number, epoch: number, label: string, keys: string[]) => {
      if (id !== guest.id || guest.isDestroyed() || !Number.isSafeInteger(epoch) || typeof label !== 'string' ||
          label.length > 2000 || !Array.isArray(keys) || keys.length > 32 || keys.some(k => typeof k !== 'string' || k.length > 80)) return;
      excerpt = { epoch, label, keys };
      guest.send('webviewer:excerpt-keys', epoch, keys, mac, !!label);
    };
    host.ipc.on('webviewer:excerpt-config', configureExcerpt);
    guest.once('destroyed', () => {
      if (!host.isDestroyed()) host.ipc.removeListener('webviewer:excerpt-config', configureExcerpt);
    });
    const sendExcerpt = (epoch: number, text: string) => {
      if (!host.isDestroyed() && !guest.isDestroyed() && epoch === excerpt.epoch && typeof text === 'string' && text)
        host.send('webviewer:excerpt', { guestId: guest.id, epoch, text });
    };
    guest.ipc.on('webviewer:excerpt-key', (event, epoch, text) => {
      if (event.senderFrame === guest.mainFrame && excerpt.keys.length) sendExcerpt(epoch, text);
    });
    guest.ipc.on('webviewer:excerpt-menu', (event, epoch, text) => {
      if (event.senderFrame === guest.mainFrame && excerpt.label) sendExcerpt(epoch, text);
    });
    guest.on('context-menu', (event, params) => {
      event.preventDefault();
      if (host.isDestroyed() || guest.isDestroyed()) return;
      const { epoch, label } = excerpt;
      webViewerMenu(guest, params, openTab, allowed, { label, run: () => guest.send('webviewer:read-excerpt', epoch, params.selectionText) }).popup({ window: BrowserWindow.fromWebContents(host) ?? undefined });
    });
    guest.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || input.isComposing || host.isDestroyed()) return;
      const key: WebViewerHotkey = { guestId: guest.id, key: input.key, code: input.code, ctrlKey: input.control, metaKey: input.meta,
        altKey: input.alt, shiftKey: input.shift, repeat: input.isAutoRepeat };
      // This list already excludes default page edits. Explicit workspace
      // overrides take precedence, exactly as in the host command dispatcher.
      const binding = eventHotkey(key);
      if (binding && hotkeys.has(hotkeySignature(binding, mac))) {
        event.preventDefault();
        host.send('webviewer:hotkey', key);
        return;
      }
      // With menu accelerators removed these keys do not produce native edits
      // in a guest. Execute on this guest, without changing host/editor focus.
      const edit = nativeEditShortcut(key, mac);
      if (edit) {
        event.preventDefault();
        performNativeEdit(guest, edit);
        return;
      }
    });
    const guard = (event: Electron.Event, url: string) => {
      if (!allowed(url)) event.preventDefault();
    };
    guest.on('will-navigate', guard);
    guest.on('will-redirect', guard);
    guest.setWindowOpenHandler(({ url }) => {
      openTab(url);
      return { action: 'deny' };
    });
  });
}
