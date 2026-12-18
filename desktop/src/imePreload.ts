import { ipcRenderer } from 'electron';
import { installImeRefresh } from './webViewerImeRefresh';

export function installDesktopIme(editor: boolean) {
  if (!process.isMainFrame || !['darwin', 'win32'].includes(process.platform)) return;
  if (editor) {
    let previous: boolean | undefined;
    const sync = () => {
      const active = document.activeElement;
      const owner = active?.closest<HTMLElement>('.cm-editor, .agent-log[data-vim-mode], .cm-scroller[data-vim-mode]');
      const command = document.hasFocus() && !!owner && !owner.closest('[hidden], [inert]') &&
        (active === owner || !!active?.matches('.cm-content')) &&
        (owner.dataset.vimMode === 'normal' || owner.dataset.vimMode === 'visual');
      if (command === previous) return;
      previous = command;
      ipcRenderer.send('ime:vim-command', command);
    };
    const schedule = () => queueMicrotask(sync);
    window.addEventListener('focus', schedule, true);
    window.addEventListener('blur', schedule, true);
    new MutationObserver(sync).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-vim-mode', 'hidden', 'inert'] });
  }
  if (process.platform !== 'darwin') return;
  installImeRefresh({
    inspect: () => ipcRenderer.invoke('ime:inspect'),
    report: event => ipcRenderer.send('ime:event', event),
  }, editor);
}
