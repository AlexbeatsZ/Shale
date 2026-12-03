import { desktopActions, type DesktopAction } from '../../../desktop/src/bridge';
import { selectDocumentBody } from './editorSelection';
import type { NativeCommand } from './commands';
import { saveWorkspaceBeforeExit } from './store';
import { getActiveEditor } from './activeEditor';
import { isMacOS } from './platform';

export async function runDesktopAction(id: DesktopAction) {
  const bridge = window.shaleDesktop;
  if (!bridge?.runAction) throw new Error('此命令需要桌面应用');
  if (id === 'app:reload' || id === 'app:force-reload') {
    await saveWorkspaceBeforeExit();
  }
  if (id.startsWith('native:') && !document.activeElement?.matches('input, textarea, select, iframe, webview, [contenteditable="true"]')) getActiveEditor()?.focus();
  if (id === 'native:select-all' && document.activeElement?.classList.contains('cm-content')) {
    const view = getActiveEditor();
    if (view) { selectDocumentBody(view); return; }
  }
  await bridge.runAction(id);
}
export const desktopActionCommands: NativeCommand[] = desktopActions.map(action => ({
  id: action.id, title: action.title, hotkeys: [],
  available: () => !!window.shaleDesktop?.runAction && (!('macOnly' in action) || isMacOS()),
  run: () => runDesktopAction(action.id),
}));
