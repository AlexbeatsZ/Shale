import { ipcRenderer } from 'electron';

/** React owns the tab/title row; preload only maintains native desktop chrome. */
export function installTitleBar(): void {
  const root = document.getElementById('root');
  if (!root) return;
  document.documentElement.dataset.desktopTitlebar = 'true';
  document.documentElement.dataset.desktopPlatform = process.platform;
  ipcRenderer.on('desktop:fullscreen', (_event, fullscreen: boolean) => {
    document.documentElement.toggleAttribute('data-desktop-fullscreen', fullscreen);
  });

  // Keep loading/login screens draggable before the workspace tab row mounts.
  const style = document.createElement('style');
  style.textContent = `
    .desktop-titlebar-fallback {
      position: fixed; top: 0; left: 0; right: 0; height: 32px; z-index: 100;
      background: #f6f6f6; -webkit-app-region: drag;
    }
    .desktop-titlebar-fallback[data-dark="true"] { background: #262626; }
    .desktop-titlebar-fallback[hidden] { display: none; }
  `;
  if (process.platform === 'darwin') {
    const controls = document.createElement('div');
    controls.className = 'desktop-fullscreen-controls';
    const actions = [
      ['关闭窗口', 'workspace:close-window', '×', '#ff5f57'],
      ['最小化', 'app:minimize', '−', '#febc2e'],
      ['退出全屏', 'app:toggle-fullscreen', '↘', '#28c840'],
    ];
    for (const [label, action, symbol, color] of actions) {
      const button = document.createElement('button');
      button.title = label;
      button.setAttribute('aria-label', label);
      button.style.backgroundColor = color;
      button.textContent = symbol;
      button.addEventListener('click', event => {
        if (event.isTrusted) void ipcRenderer.invoke('desktop:action', action);
      });
      controls.append(button);
    }
    root.before(controls);
    style.textContent += `
      .desktop-fullscreen-controls { display:none; position:fixed; top:0; left:12px; height:32px;
        gap:8px; align-items:center; z-index:101; -webkit-app-region:no-drag; }
      html[data-desktop-fullscreen] .desktop-fullscreen-controls { display:flex; }
      .desktop-fullscreen-controls button {
        border:0; margin:0; padding:0; width:14px; height:14px; border-radius:50%;
        font:bold 12px/14px system-ui; color:transparent; box-shadow:inset 0 0 0 1px #0002;
      }
      .desktop-fullscreen-controls:is(:hover,:focus-within) button { color:#000a; }
    `;
  }
  document.head.append(style);
  const fallback = document.createElement('div');
  fallback.className = 'desktop-titlebar-fallback';
  fallback.setAttribute('aria-hidden', 'true');
  root.before(fallback);

  const syncChrome = () => {
    const dark = document.documentElement.dataset.nativeDark === 'true';
    const workspace = document.documentElement.dataset.nativeWorkspace === 'true';
    fallback.hidden = workspace;
    fallback.dataset.dark = String(dark);
    if (process.platform !== 'darwin') ipcRenderer.send('desktop:titlebar-theme', dark);
  };
  window.addEventListener('desktop:chrome', syncChrome);
  syncChrome();

  // Preserve access to vault/window actions without displaying File/Edit labels.
  let opening = false;
  window.addEventListener('keydown', (event) => {
    if (process.platform === 'darwin' || event.defaultPrevented || event.key !== 'F10' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    if (opening) return;
    opening = true;
    void ipcRenderer.invoke('desktop:open-application-menu').finally(() => { opening = false; });
  });
}
