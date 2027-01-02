import { parseWebViewerUrl } from '../../../desktop/src/webViewerAddress';
import { restoreTabGrouping } from './tabGroups';
import type { TabProperties } from './workspaceTabs';

/** Persist only view identity/state. Document text belongs to its session. */
export interface SidebarTab extends TabProperties {
  id: string;
  type: string;
  state: Record<string, any>;
  icon: string;
  side?: 'left' | 'right';
}

export const sidebarFileType = (path: string) => /\.(md|markdown|board)$/i.test(path) ? 'markdown' : 'file';

export function sidebarTab(type: string, state: Record<string, any> = {}, id: string = crypto.randomUUID()): SidebarTab {
  const path = typeof state.file === 'string' ? state.file : '';
  if (type === 'webviewer') return { id, type, state, title: state.url || '浏览器', icon: 'globe' };
  if (type === 'graph') return { id, type, state, title: '关系图谱', icon: 'graph' };
  if (type === 'file') return { id, type, state, title: path.split('/').pop() || '文件', icon: 'file' };
  return { id, type, state,
    title: type === 'markdown' ? path.split('/').pop()?.replace(/\.(md|markdown|board)$/i, '') || '笔记'
      : type === 'bookmarks' ? '书签与最近文件' : type === 'empty' ? '主页' : type,
    icon: type === 'bookmarks' ? 'bookmark' : type === 'empty' ? 'home' : 'file-text' };
}

export function restoreSidebarTabs(value: unknown, webViewer = false): SidebarTab[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap(item => {
    if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id) || typeof item.type !== 'string'
      || !/^[\w:-]{1,160}$/.test(item.type) || !item.state || typeof item.state !== 'object' || Array.isArray(item.state)) return [];
    if (item.type === 'markdown' && (typeof item.state.file !== 'string' || !/\.(md|markdown|board)$/i.test(item.state.file))) return [];
    if (item.type === 'file' && (typeof item.state.file !== 'string' || !item.state.file)) return [];
    if (item.type === 'webviewer' && (!webViewer || (item.state.url !== '' && !parseWebViewerUrl(item.state.url)))) return [];
    seen.add(item.id);
    const tab = sidebarTab(item.type, item.state, item.id);
    return [{ ...tab, ...restoreTabGrouping(item), ...(item.side === 'left' || item.side === 'right' ? { side: item.side as 'left' | 'right' } : {}),
      title: item.type === 'empty' ? tab.title : typeof item.title === 'string' ? item.title.slice(0, 512) : tab.title,
      icon: item.type === 'empty' ? tab.icon : typeof item.icon === 'string' ? item.icon.slice(0, 100) : tab.icon }];
  });
}
