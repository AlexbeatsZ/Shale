import { isHomepagePath, useStore } from './store';
import { hasWebViewer } from './platform';
import { isFloatingViewId } from './floatingWindows';

export async function openWebViewer(viewId = useStore.getState().currentViewId(), url = '', popup = false) {
  if (!hasWebViewer()) return;
  const state = useStore.getState();
  if (viewId.startsWith('sidebar:')) {
    const tab = state.rightTabs.find(tab => tab.id === viewId.slice(8));
    if (tab) return state.openSidebarTab(tab.side ?? 'right', 'webviewer', { url }, !popup && tab.type === 'empty' ? tab.id : undefined);
    return;
  }
  const path = `webviewer://${crypto.randomUUID()}`;
  if (isFloatingViewId(viewId) && !popup) {
    await state.openFile(path, true, viewId);
    if (url) updateCentralWebViewer(path, url, url);
    return;
  }
  if (viewId === 'split' && !popup) {
    await state.openToSide(path);
  } else if (popup || !isHomepagePath(state.panes.main.path)) {
    await state.showTab(path);
  } else {
    await state.openFile(path, true, 'main');
  }
  if (url) updateCentralWebViewer(path, url, url);
}

export function updateCentralWebViewer(path: string, url: string, title: string) {
  const state = useStore.getState();
  const tab = state.tabs.find(tab => tab.path === path);
  const floatWin = state.floatingWindows.find(win => win.path === path);
  const tabChanged = !!tab && (tab.webUrl !== url || tab.title !== title);
  const floatChanged = !!floatWin && (floatWin.webUrl !== url || floatWin.title !== title);
  if (!tabChanged && !floatChanged) return;
  useStore.setState(s => ({
    ...(tabChanged ? { tabs: s.tabs.map(t => t.path === path ? { ...t, webUrl: url, title } : t) } : {}),
    ...(floatChanged ? { floatingWindows: s.floatingWindows.map(w => w.path === path ? { ...w, webUrl: url, title } : w) } : {}),
  }));
}
