import { app, Menu, webContents as allContents, type BrowserWindow, type WebContents } from 'electron';
import { desktopActions, type DesktopAction } from './bridge';

/** Only the checked local main-frame bridge can call this finite action set. */
export function performDesktopAction(window: BrowserWindow, requested: unknown): void {
  const definition = desktopActions.find(action => action.id === requested);
  if (!definition || 'macOnly' in definition && process.platform !== 'darwin') throw new Error('Unsupported desktop action');
  const action = definition.id as DesktopAction, contents = window.webContents;
  switch (action) {
    case 'app:reload': contents.reload(); break;
    case 'app:force-reload': contents.reloadIgnoringCache(); break;
    case 'app:toggle-devtools': contents.toggleDevTools(); break;
    case 'app:reset-zoom': contents.setZoomLevel(0); break;
    case 'app:zoom-in': contents.setZoomLevel(contents.getZoomLevel() + 0.5); break;
    case 'app:zoom-out': contents.setZoomLevel(contents.getZoomLevel() - 0.5); break;
    case 'app:toggle-fullscreen': window.setFullScreen(!window.isFullScreen()); break;
    case 'app:minimize':
      if (process.platform === 'darwin' && window.isFullScreen()) {
        window.once('leave-full-screen', () => { if (!window.isDestroyed()) window.minimize(); });
        window.setFullScreen(false);
      } else window.minimize();
      break;
    case 'app:zoom-window': if (window.isMaximized()) window.unmaximize(); else window.maximize(); break;
    case 'workspace:close-window': window.close(); break;
    case 'app:quit': app.quit(); break;
    case 'app:hide': app.hide(); break;
    case 'app:hide-others': Menu.sendActionToFirstResponder('hideOtherApplications:'); break;
    case 'app:unhide': Menu.sendActionToFirstResponder('unhideAllApplications:'); break;
    case 'app:bring-to-front': Menu.sendActionToFirstResponder('arrangeInFront:'); break;
    case 'native:cut': edit(window, 'cut'); break;
    case 'native:copy': edit(window, 'copy'); break;
    case 'native:paste': edit(window, 'paste'); break;
    case 'native:paste-plain': edit(window, 'pasteAndMatchStyle'); break;
    case 'native:delete': edit(window, 'delete'); break;
    case 'native:select-all': edit(window, 'selectAll'); break;
    case 'native:start-speaking': Menu.sendActionToFirstResponder('startSpeaking:'); break;
    case 'native:stop-speaking': Menu.sendActionToFirstResponder('stopSpeaking:'); break;
  }
}

type EditAction = 'cut' | 'copy' | 'paste' | 'pasteAndMatchStyle' | 'delete' | 'selectAll';

/**
 * Since Electron 45 an edit on the host WebContents no longer reaches a
 * focused <webview> guest. When the host's focused element is a web guest of
 * this window, the edit runs on that guest; otherwise it stays with the host.
 */
function edit(window: BrowserWindow, action: EditAction) {
  const host = window.webContents;
  void focusedGuest(host).then(target => { if (!target.isDestroyed()) target[action](); }, () => {
    if (!host.isDestroyed()) host[action]();
  });
}

async function focusedGuest(host: WebContents): Promise<WebContents> {
  const id: unknown = await host.executeJavaScript(
    `(() => { const el = document.activeElement; return el && el.tagName === 'WEBVIEW' ? el.getWebContentsId() : 0; })()`, false);
  const guest = typeof id === 'number' && id > 0 ? allContents.fromId(id) : undefined;
  return guest && !guest.isDestroyed() && guest.hostWebContents === host ? guest : host;
}
