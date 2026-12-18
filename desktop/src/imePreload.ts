import { ipcRenderer } from 'electron';
import { installImeRefresh } from './webViewerImeRefresh';

export function installMacIme(editor: boolean) {
  if (process.platform !== 'darwin' || !process.isMainFrame) return;
  if (editor) {
    let previous: boolean | undefined;
    const sync = () => {
      const active = document.activeElement;
      const owner = active?.closest<HTMLElement>('.cm-editor[data-vim-mode], .agent-log[data-vim-mode]');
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
  installImeRefresh({
    inspect: () => ipcRenderer.invoke('ime:inspect'),
    report: event => ipcRenderer.send('ime:event', event),
  }, editor);
}
