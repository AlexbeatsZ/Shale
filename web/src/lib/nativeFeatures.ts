import { documents } from './documents';
import { useStore } from './store';
import { sharedApp } from './plugins';
import { commandContext } from './commands';
import { getEditorForPath, getActiveEditor } from './activeEditor';
import { initializeConfiguredMenus } from './configuredMenus/controller';
import { configuredMenuStorage } from './configuredMenus/storage';
import type { MenuContext } from './configuredMenus/types';
import { openTagOperation } from './tags/actions';
import { readNativeFeatures, saveNativeFeatures } from './nativeFeaturePreferences';
export { readNativeFeatures, saveNativeFeatures } from './nativeFeaturePreferences';
export type { NativeFeaturePreferences } from './nativeFeaturePreferences';

export function initializeNativeMenus(): () => void {
  const invocationContext = (menu: MenuContext) => ({ ...commandContext('user',
    ['file', 'folder', 'tab'].includes(menu.kind) ? menu.paths?.[0] : undefined), paths: menu.paths });
  const contextCurrent = (context: MenuContext) => {
    if (context.documentVersion === undefined) return true;
    const path = context.activePath;
    if (!path || !documents.get(path)) return false;
    // Message commands own snapshots, not live offsets into the whole chat.
    // A streaming save or focus moving to the menu is not a tab change.
    if (context.messageViewId) {
      const state = useStore.getState();
      return !state.vaultSessionStale && state.currentPath(context.messageViewId) === path;
    }
    if (documents.get(path)?.snapshot.version !== context.documentVersion) return false;
    const view = getEditorForPath(path), selection = context.selection;
    if (!view || getActiveEditor() !== view) return false;
    return !selection || selection.from === undefined || (view.state.selection.main.from === selection.from &&
      view.state.selection.main.to === selection.to && view.state.selection.ranges.filter(r => !r.empty).map(r => view.state.sliceDoc(r.from, r.to)).join('\n') === selection.text);
  };
  return initializeConfiguredMenus(configuredMenuStorage, {
    hasCommand: (id, context) => {
      if (!sharedApp.commands.findCommand(id)) return false;
      if (context.paths?.length && !context.paths.includes(useStore.getState().panes.main.path ?? '') &&
        /^(bookmark|move|save|split|reading|source|live|tags-batch-folder|editor:)/.test(id)) return false;
      return sharedApp.commands.canExecute(id, invocationContext(context));
    },
    executeCommand: async (id, context) => {
      if (id === 'tags-batch-selected' && context.paths?.length) {
        const paths = useStore.getState().filePaths.filter(path => context.paths!.some(parent => path === parent || path.startsWith(parent + '/')));
        openTagOperation({ scope: { kind: 'files', paths } });
        return true;
      }
      await sharedApp.commands.execute(id, {}, invocationContext(context));
      return true;
    },
    isContextCurrent: contextCurrent,
    notify: message => useStore.getState().notify(message),
    openSettings: () => {
      useStore.getState().setSettings(true);
      window.dispatchEvent(new Event('menus:open-settings'));
    },
  });
}
