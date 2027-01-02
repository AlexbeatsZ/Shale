import { documents } from '../lib/documents';
import { useState } from 'react';
import { GRAPH_PATH, useStore } from '../lib/store';
import { openWebViewer } from '../lib/openWebViewer';
import { hasWebViewer, isMacOS } from '../lib/platform';
import { formatUserError } from '../lib/userError';
import { isFloatingViewId } from '../lib/floatingWindows';
import Icon from './Icon';

/** Shared empty-workspace/new-dock-tab launcher; all actions use existing commands. */
export default function WorkspaceLauncher({ viewId = 'main' }: { viewId?: string }) {
  const [error, setError] = useState('');
  const vaultName = useStore(s => s.tree?.name ?? 'Shale');
  const recent = useStore(s => s.recent);
  const filePaths = useStore(s => s.filePaths);
  const recentFiles = recent.filter(path => filePaths.includes(path) || documents.isTemporary(path)).slice(0, 3);
  const modifier = isMacOS() ? '⌘' : 'Ctrl';
  const sidebarId = viewId.startsWith('sidebar:') ? viewId.slice(8) : undefined;
  const compact = !!sidebarId || isFloatingViewId(viewId);
  const openGraph = () => useStore.getState().openFile(GRAPH_PATH, true, viewId);
  const launch = (action: Promise<unknown>) => void action.catch(cause => setError(formatUserError(cause)));
  return <div className={`workspace-launcher${compact ? ' is-compact' : ''}`}>
    <div className="launch-actions">
      <button type="button" className="launch-action" onClick={() => launch(useStore.getState().newNote(undefined, viewId))}><Icon name="square-pen" size={20} /><span>新建笔记</span><kbd>{modifier} + N</kbd></button>
      <button type="button" className="launch-action" onClick={() => launch(useStore.getState().newNote(undefined, viewId, 'board'))}><Icon name="board" size={20} /><span>新建白板</span></button>
      <button type="button" className="launch-action" onClick={() => sidebarId ? useStore.getState().pickRightNote(sidebarId) : useStore.getState().setPalette(true, 'files')}><Icon name="folder-open" size={20} /><span>打开文件</span><kbd>{modifier} + O</kbd></button>
      <button type="button" className="launch-action" onClick={() => launch(useStore.getState().newNote(undefined, viewId, 'agent'))}><Icon name="sparkles" size={20} /><span>新建对话</span></button>
      {hasWebViewer() && <button type="button" className="launch-action" aria-label="打开网页浏览器" onClick={() => launch(openWebViewer(viewId))}><Icon name="globe" size={20} /><span>网页浏览器</span></button>}
      <button type="button" className="launch-action" aria-label="打开关系图谱" onClick={() => launch(openGraph())}><Icon name="graph" size={20} /><span>关系图谱</span></button>
    </div>
    {recentFiles.length > 0 && <section className="launch-recent" aria-label="最近打开">
      <h2>最近打开</h2>
      {recentFiles.map(path => <button type="button" key={path} onClick={() => launch(useStore.getState().openFile(path, true, viewId))}>
        <Icon name="file-text" size={20} /><span>{path.split('/').pop()?.replace(/\.md$/i, '')}<small>{path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : vaultName}</small></span><Icon name="arrow-right" size={18} />
      </button>)}
    </section>}
    {error && <p className="editor-error" role="alert">{error}</p>}
  </div>;
}
