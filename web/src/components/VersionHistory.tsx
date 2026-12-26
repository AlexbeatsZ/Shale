import LoadingIndicator from './LoadingIndicator';
import { confirmAction } from '../lib/shale/ui';
import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { api, type GitCommit } from '../lib/api';
import { documents, saveSessionRetryingBusy } from '../lib/documents';
import { TEXT_EXT_RE } from '../lib/media';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';
import { useDialogEscape } from '../lib/useDialogEscape';
import { useExitGhost } from '../lib/exitGhost';

/** Git-backed version history for a single note (PRD FR-4 / FR-7). Lists the
 *  commits that touched the file and lets you preview/restore an older version. */
export default function VersionHistory() {
  const path = useStore((s) => s.versionHistoryPath);
  const close = useStore((s) => s.setVersionHistory);
  const notify = useStore((s) => s.notify);
  const openFile = useStore((s) => s.openFile);
  const activePath = useStore((s) => s.panes.main.path);

  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const exitRef = useExitGhost<HTMLDivElement>('version-history');

  useEffect(() => {
    if (!path) return;
    let active = true;
    setLoading(true);
    setError('');
    setSelected(null);
    setPreview(null);
    setPreviewError('');
    api
      .gitLog(path)
      .then((r) => {
        if (!active) return;
        setCommits(r.commits);
        if (r.commits[0]) setSelected(r.commits[0].hash);
      })
      .catch((e) => { if (active) setError(formatUserError(e, '加载历史失败')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path]);

  useEffect(() => {
    if (!path || !selected) {
      setPreview(null);
      setPreviewError('');
      setPreviewLoading(false);
      return;
    }
    let active = true;
    setPreview(null);
    setPreviewError('');
    setPreviewLoading(true);
    api
      .gitShow(selected, path)
      .then((r) => { if (active) setPreview(r.content); })
      .catch((e) => { if (active) setPreviewError(formatUserError(e, '无法加载此版本')); })
      .finally(() => { if (active) setPreviewLoading(false); });
    return () => { active = false; };
  }, [path, selected]);

  useDialogEscape(!!path, () => close(null));
  if (!path) return null;

  const canRestore = Boolean(selected && commits.length > 0 && !previewLoading && !previewError && preview !== null);

  const restore = async () => {
    if (!canRestore || preview === null) return;
    if (!await confirmAction('还原此版本？当前内容将被覆盖。', { title: '还原历史版本', confirmText: '还原', warning: true })) return;
    try {
      if (TEXT_EXT_RE.test(path)) {
        const session = documents.get(path) ?? await documents.open(path);
        const snap = session.snapshot;
        session.edit(snap.version, [{ from: 0, to: snap.text.length, insert: preview }], 'version-restore');
        await saveSessionRetryingBusy(session);
      } else {
        await api.write(path, preview);
        if (path === activePath) await openFile(path);
      }
      notify("已还原早期版本");
      close(null);
    } catch (e) {
      notify(formatUserError(e, "恢复失败"));
    }
  };

  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleString();
  };

  return (
    <div ref={exitRef} className="modal-bg" onClick={() => close(null)}>
      <div className="modal version-history" role="dialog" aria-modal="true" aria-labelledby="version-history-title" onClick={(e) => e.stopPropagation()}>
        <div className="vh-head">
          <Icon name="clock" size={16} />
          <div className="vh-title" id="version-history-title">版本历史</div>
          <div className="vh-path">{path}</div>
          <button type="button" className="tool-btn" title="关闭" aria-label="关闭" onClick={() => close(null)}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="vh-body">
          <div className="vh-list">
            {loading && <div className="vh-empty loading-state"><LoadingIndicator label="正在加载版本历史" compact /></div>}
            {error && <div className="vh-empty editor-error" role="alert">{error}</div>}
            {!loading && !error && commits.length === 0 && (
              <div className="vh-empty">暂无历史记录。启用 Git 备份后可跟踪版本。</div>
            )}
            {commits.map((c, i) => (
              <div
                key={c.hash}
                className={`vh-item ${selected === c.hash ? 'active' : ''}`}
                onClick={() => setSelected(c.hash)}
              >
                <div className="vh-item-msg">
                  {i === 0 && <span className="vh-latest">最新</span>}{c.message || "（无说明）"}
                </div>
                <div className="vh-item-meta">
                  {fmtDate(c.date)} · {c.author}
                </div>
              </div>
            ))}
          </div>
          <div className="vh-preview">
            {previewLoading ? <div className="vh-empty loading-state"><LoadingIndicator label="正在读取历史版本" compact /></div>
              : previewError ? <div className="vh-empty editor-error" role="alert">{previewError}</div>
                : <pre>{preview ?? ''}</pre>}
          </div>
        </div>
        <div className="vh-foot">
          <button className="btn secondary" onClick={() => close(null)}>
            关闭
          </button>
          <button className="btn" onClick={restore} disabled={!canRestore}>
            还原此版本
          </button>
        </div>
      </div>
    </div>
  );
}
