import { useEffect, useState, useSyncExternalStore } from 'react';
import { useStore } from '../lib/store';
import { useActivePage } from '../lib/useActivePage';
import { useExistingDocumentSnapshot } from '../lib/useDocumentSession';
import { useVirtualReading } from '../lib/virtualReading';
import { api } from '../lib/api';
import { isAndroid } from '../lib/platform';
import { gitStatusLabel, type GitStatusView } from '../lib/gitStatusLabel';
import { formatUserError } from '../lib/userError';
import SyncActivity from './SyncActivity';
import LoadingIndicator from './LoadingIndicator';
import PluginElements from './PluginElements';
import ViewModeMenu from './ViewModeMenu';
import VirtualGroupMenu from './VirtualGroupMenu';
import { pluginStatusItems } from '../lib/plugins';
import NativeSyncButton from './NativeSyncButton';

// CJK characters count individually, as Shale does; other scripts count by whitespace runs.
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/gu;
const noSubscribe = () => () => {};
function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0;
  return cjk + text.replace(CJK, ' ').split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
}

export default function StatusBar() {
  const { path: activePath, viewId } = useActivePage();
  const reader = useVirtualReading(activePath, viewId);
  const reading = useSyncExternalStore(reader?.subscribe ?? noSubscribe, () => reader?.getSnapshot());
  const sourcePath = reading?.configuration ? activePath + '/.virtual-document.json' : reading?.activeSource;
  const ordinary = useExistingDocumentSnapshot(activePath);
  const virtual = useExistingDocumentSnapshot(sourcePath ?? null);
  const snapshot = reader ? virtual : ordinary;
  const content = snapshot.raw;
  const dirty = snapshot.dirty;
  const loadTree = useStore((s) => s.loadTree);
  const notify = useStore((s) => s.notify);
  const [git, setGit] = useState<GitStatusView | null>(null);
  const [gitError, setGitError] = useState('');
  const android = isAndroid();
  const [syncing, setSyncing] = useState(false);

  const refresh = () => api.gitStatus().then(value => { setGit(value); setGitError(''); })
    .catch(error => { setGitError(String(error instanceof Error ? error.message : error)); });
  useEffect(() => {
    if (android) return;
    refresh();
    const id = setInterval(refresh, 15000);
    return () => clearInterval(id);
  }, [android]);

  const sync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const r = await api.gitSync();
      notify(r.ok ? "已同步 ✓" : `同步：${r.log.at(-1)}`);
      await loadTree();
      await refresh();
    } catch (e) {
      notify(`同步失败：${formatUserError(e)}`);
    } finally {
      setSyncing(false);
    }
  };

  const currentPath = reader ? sourcePath : activePath;
  const isText = currentPath && /\.(md|markdown|txt)$/i.test(currentPath);
  const words = isText ? countWords(content) : 0;

  const gitLabel = gitStatusLabel(git, { android, error: gitError });
  const openGitSettings = () => {
    useStore.getState().setSettings(true);
    window.dispatchEvent(new Event('git-settings-open'));
  };
  const gitUnavailable = android || /(?:ENOENT|not found|not recognized|找不到)/i.test(gitError);
  const gitAction = () => gitUnavailable || !git?.enabled || !git.isRepo ? openGitSettings() : void sync();
  const gitTitle = android ? '此设备未提供 Git 运行环境' : gitError || (!git?.enabled || !git.isRepo ? '打开 Git 设置' : 'Git 同步');

  return (
    <div className="status-bar">
      <PluginElements items={pluginStatusItems} />
      <VirtualGroupMenu />
      <ViewModeMenu />
      {dirty && <span role="status"><LoadingIndicator size="inline" label="正在保存" /></span>}
      {isText && <span>{words} 词</span>}
      {isText && <span>{content.length} 字符</span>}
      <NativeSyncButton />
      <button type="button" className="clickable" title={gitTitle} disabled={syncing} onClick={gitAction}>
        <SyncActivity busy={syncing} icon="git-branch" />
        {!syncing && gitLabel}
      </button>
    </div>
  );
}
