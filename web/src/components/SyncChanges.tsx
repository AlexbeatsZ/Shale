import { useState } from 'react';
import { useStore } from '../lib/store';
import { resolveAllSyncConflicts, useSyncConflicts } from '../lib/syncConflicts';
import { confirmAction } from '../lib/shale/ui';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';

const letters = { add: 'A', delete: 'D', modify: 'M' } as const;
const actionTitles = { add: '同步冲突：服务器新增', delete: '同步冲突：服务器删除', modify: '同步冲突：双方修改' } as const;

/** VS Code style "merge changes" group at the top of the file list. */
export default function SyncChanges() {
  const files = [...useSyncConflicts().values()];
  const activePath = useStore(state => state.panes.main.path);
  const [busy, setBusy] = useState(false);
  if (!files.length) return null;
  const all = async (choice: 'local' | 'remote') => {
    const label = choice === 'local' ? '保留本机版本' : '采用服务器版本';
    const warningText = choice === 'local'
      ? `将全部 ${files.length} 个冲突文件保留本机版本？服务器上的改动将被覆盖。`
      : `将全部 ${files.length} 个冲突文件采用服务器版本？本机未同步的改动将被覆盖。`;
    if (!await confirmAction(warningText, { title: `全部${label}`, confirmText: `全部${label}`, warning: true })) return;
    setBusy(true);
    try { await resolveAllSyncConflicts(choice); await useStore.getState().loadTree(); }
    catch (error) { useStore.getState().notify(formatUserError(error, '处理同步冲突失败'), 6000); }
    finally { setBusy(false); }
  };
  return <div className="sync-changes" role="group" aria-label="同步冲突">
    <div className="sync-changes-header">
      <span>同步冲突</span><span className="sync-changes-count">{files.length}</span>
      <button type="button" className="clickable-icon" title="全部保留本机" aria-label="全部保留本机" disabled={busy} onClick={() => void all('local')}><Icon name="monitor" size={14} /></button>
      <button type="button" className="clickable-icon" title="全部采用服务器" aria-label="全部采用服务器" disabled={busy} onClick={() => void all('remote')}><Icon name="cloud-download" size={14} /></button>
    </div>
    {files.map(file => {
      const slash = file.path.lastIndexOf('/');
      return <div key={file.path} className={`tree-row sync-conflict is-${file.action}${activePath === file.path ? ' active' : ''}`}
        title={file.path} data-sync-path={file.path} onClick={() => void useStore.getState().openFile(file.path)}>
        <span className="twisty leaf" />
        <span className="name">{file.path.slice(slash + 1)}</span>
        {slash > 0 && <span className="sync-changes-folder">{file.path.slice(0, slash)}</span>}
        <span className="sync-conflict-letter" title={actionTitles[file.action]}>{letters[file.action]}</span>
      </div>;
    })}
  </div>;
}
