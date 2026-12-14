import { ipcRenderer } from 'electron';
import { installImeRefresh } from './webViewerImeRefresh';

export function installMacIme(editor: boolean) {
  if (process.platform !== 'darwin' || !process.isMainFrame) return;
  installImeRefresh({
    inspect: () => ipcRenderer.invoke('ime:inspect'),
    report: event => ipcRenderer.send('ime:event', event),
  }, editor);
}
