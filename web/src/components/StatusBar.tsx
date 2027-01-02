import { useMemo, useEffect, useState, useSyncExternalStore } from 'react';
import { useStore } from '../lib/store';
import { useActivePage } from '../lib/useActivePage';
import { isBoard } from '../lib/board';
import { countWords } from '../lib/wordCount';
import { useExistingDocumentValue } from '../lib/useDocumentSession';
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

const noSubscribe = () => () => {};

function TextStats({ path }: { path: string }) {
  const content = useExistingDocumentValue(path, doc => doc?.snapshot.raw ?? '', 200);
  return useMemo(() => {
    if (isBoard(content)) {
      const strokes = content.match(/^<!-- ink /gm)?.length ?? 0;
      const blocks = content.match(/^<!-- block /gm)?.length ?? 0;
      return <><span>{strokes} 笔</span><span>{blocks} 个文本块</span></>;
    }
    return <><span>{countWords(content)} 词</span><span>{content.length} 字符</span></>;
  }, [content]);
}

function SaveActivity({ path }: { path: string }) {
  const saving = useExistingDocumentValue(path, doc => !!doc?.snapshot.saving);
  return <span className="save-activity">{saving && <DelayedSaveIndicator />}</span>;
}

function DelayedSaveIndicator() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 350);
    return () => window.clearTimeout(timer);
  }, []);
  return visible ? <span role="status"><LoadingIndicator size="inline" label="正在保存" /></span> : null;
}

function DocumentStatus() {
  const { path, viewId } = useActivePage();
  const reader = useVirtualReading(path, viewId);
  const current = useSyncExternalStore(reader?.subscribe ?? noSubscribe, () => {
    const reading = reader?.getSnapshot();
    if (!reading) return path;
    return reading.configuration ? path + '/.virtual-document.json' : reading.activeSource;
  });
  if (!current) return null;
  return <>
    <SaveActivity key={current} path={current} />
    {/\.(md|markdown|board|txt)$/i.test(current) && <TextStats path={current} />}
  </>;
}

export default function StatusBar() {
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
      <DocumentStatus />
      <NativeSyncButton />
      <button type="button" className="clickable" title={gitTitle} disabled={syncing} onClick={gitAction}>
        <SyncActivity busy={syncing} icon="git-branch" />
        {!syncing && gitLabel}
      </button>
    </div>
  );
}
