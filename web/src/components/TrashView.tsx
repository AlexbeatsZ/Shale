import LoadingIndicator from './LoadingIndicator';
import { confirmAction } from '../lib/shale/ui';
import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { api, type TrashItem } from '../lib/api';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';
import { useDialogEscape } from '../lib/useDialogEscape';
import { useExitGhost } from '../lib/exitGhost';

/** Trash browser (FR-1): list items moved to `.trash`, restore them, or delete
 *  them permanently. Items land here when delete mode is "Move to trash". */
export default function TrashView() {
  const open = useStore((s) => s.trashOpen);
  const close = useStore((s) => s.setTrash);
  const notify = useStore((s) => s.notify);
  const loadTree = useStore((s) => s.loadTree);

  const [items, setItems] = useState<TrashItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const exitRef = useExitGhost<HTMLDivElement>('trash');

  const refresh = useCallback(() => {
    setLoading(true);
    api
      .listTrash()
      .then((r) => setItems(r.items))
      .catch((e) => notify(formatUserError(e, "加载回收站失败")))
      .finally(() => setLoading(false));
  }, [notify]);

  useEffect(() => {
    if (open) refresh();
  }, [open, refresh]);
  useDialogEscape(open, () => close(false));

  if (!open) return null;

  const restore = async (it: TrashItem) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.restoreTrash(it.path);
      notify(`已恢复 ${r.restored}`);
      await loadTree();
      refresh();
    } catch (e) {
      notify(formatUserError(e, "恢复失败"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (it: TrashItem) => {
    if (busy) return;
    if (!await confirmAction(`永久删除 "${it.name}"？此操作无法撤销。`, { title: '永久删除', confirmText: '永久删除', warning: true })) return;
    setBusy(true);
    try {
      await api.deleteTrashItem(it.path);
      notify("已永久删除");
      refresh();
    } catch (e) {
      notify(formatUserError(e, "删除失败"));
    } finally {
      setBusy(false);
    }
  };

  const empty = async () => {
    if (busy || items.length === 0) return;
    if (!await confirmAction(`清空回收站？将永久删除 ${items.length} 项。`, { title: '清空回收站', confirmText: '永久清空', warning: true })) return;
    setBusy(true);
    try {
      await api.emptyTrash();
      notify("回收站已清空");
      refresh();
    } catch (e) {
      notify(formatUserError(e, "清空回收站失败"));
    } finally {
      setBusy(false);
    }
  };

  const fmtSize = (n: number) => {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  };
  const fmtDate = (ms: number) => {
    if (!ms) return '';
    const d = new Date(ms);
    return isNaN(d.getTime()) ? '' : d.toLocaleString();
  };

  return (
    <div ref={exitRef} className="modal-bg" onClick={() => close(false)}>
      <div className="modal trash-view" role="dialog" aria-modal="true" aria-labelledby="trash-title" onClick={(e) => e.stopPropagation()}>
        <div className="vh-head">
          <Icon name="trash" size={16} />
          <div className="vh-title" id="trash-title">回收站</div>
          <div className="vh-path">{items.length} 项</div>
          <button type="button" className="tool-btn" title="刷新" aria-label="刷新" onClick={refresh}>
            <Icon name="refresh-cw" size={16} />
          </button>
          <button type="button" className="tool-btn" title="关闭" aria-label="关闭" onClick={() => close(false)}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className="trash-body">
          {loading && <div className="vh-empty loading-state"><LoadingIndicator label="正在加载回收站" compact /></div>}
          {!loading && items.length === 0 && (
            <div className="vh-empty">回收站为空</div>
          )}
          {!loading &&
            items.map((it) => (
              <div className="trash-item" key={it.path} title={it.original}>
                <Icon name="file-text" size={14} />
                <div className="trash-item-info">
                  <div className="trash-item-name">{it.name}</div>
                  <div className="trash-item-meta">
                    {it.original}
                    {it.mtime ? ` · ${fmtDate(it.mtime)}` : ''}
                    {it.size ? ` · ${fmtSize(it.size)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn secondary trash-act"
                  title="恢复至原始位置"
                  disabled={busy}
                  onClick={() => restore(it)}
                >
                  恢复
                </button>
                <button
                  type="button"
                  className="btn danger trash-act trash-del"
                  title="永久删除"
                  aria-label={`永久删除 ${it.name}`}
                  disabled={busy}
                  onClick={() => remove(it)}
                >
                  删除
                </button>
              </div>
            ))}
        </div>
        <div className="vh-foot">
          <button className="btn secondary" onClick={() => close(false)}>
            关闭
          </button>
          <button className="btn danger" onClick={empty} disabled={busy || items.length === 0}>
            清空回收站
          </button>
        </div>
      </div>
    </div>
  );
}
