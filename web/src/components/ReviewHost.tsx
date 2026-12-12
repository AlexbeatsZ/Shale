import { confirmAction } from '../lib/shale/ui';
import { useSyncExternalStore } from 'react';
import { reviewSnapshot, subscribeReview, hideReviews, showReviews, showReviewList, decideReview } from '../lib/review/client';
import { useStore } from '../lib/store';
import { useDialogEscape } from '../lib/useDialogEscape';
import { useExitGhost } from '../lib/exitGhost';
import { formatUserError } from '../lib/userError';
import '../styles/review.css';

export function ReviewToolbar({ path }: { path: string }) {
  const state = useSyncExternalStore(subscribeReview, reviewSnapshot), p = state.selected;
  if (!p || p.path !== path) return null;
  const pending = !p.restored && p.hunks.filter(h => h.decision === 'pending').length;
  const error = state.error || p.error;
  return <div className="native-review-bar" role="region" aria-label="候选修改审阅">
    <div className="native-review-header">
      <button className="btn secondary native-review-title-btn" onClick={showReviews} disabled={state.busy} title={p.title}>{p.title}</button>
      <span className="native-review-summary">{p.restored ? '已撤销接受的修改' : pending ? `剩余 ${pending} 块` : '已全部处理'}</span>
    </div>
    <div className="native-review-bar-actions">
      {!!p.applied.length && !p.restored && <button className="btn secondary" disabled={state.busy} onClick={async () => {
        if (await confirmAction('撤销这份候选修改中已接受的内容？后续改动到相同行时会停止恢复。', { title: '撤销已接受的修改', confirmText: '撤销修改', warning: true })) void decideReview('accepted', undefined, true);
      }}>撤销已接受</button>}
      {!!pending && <><button className="btn secondary" disabled={state.busy} onClick={() => { void decideReview('rejected'); }}>拒绝剩余</button>
        <button className="btn" disabled={state.busy} onClick={() => { void decideReview('accepted'); }}>接受剩余</button></>}
    </div>
    {error && <div className="native-review-error" role="alert">{formatUserError(error)}</div>}
  </div>;
}

export default function ReviewHost() {
  const state = useSyncExternalStore(subscribeReview, reviewSnapshot);
  // The inbox only points at the sidebar list; it hides while that list is in view.
  const listVisible = useStore(s => s.rightOpen && !s.rightActiveId && s.rightPanel === 'mcp');
  const selected = state.selected, op = selected?.fileOperation, detail = Boolean(state.panel && selected && op);
  useDialogEscape(detail, () => { if (!state.busy) hideReviews(); });
  const exitRef = useExitGhost<HTMLDivElement>('review');
  if (!detail || !selected || !op) {
    const pending = state.proposals.filter(p => p.pending).length;
    return pending && !listVisible ? <button className="btn secondary native-review-inbox" onClick={showReviews}>待审阅修改 {pending}</button> : null;
  }
  const error = state.error || selected.error;
  return <div ref={exitRef} className="modal-bg" onClick={() => { if (!state.busy) hideReviews(); }}>
    <div className="modal native-review-list native-review-file" role="dialog" aria-modal="true" aria-label="笔记操作审阅" onClick={e => e.stopPropagation()}>
      <h2>{selected.title}</h2>
      <p className="native-review-op-kind">{op.kind === 'create' ? '新建笔记' : '重命名笔记'}</p>
      <p className="native-review-path">{selected.path}{op.kind === 'rename' && <> → {op.to}</>}</p>
      {op.kind === 'create' && <pre className="native-review-file-content">{op.content || '（空笔记）'}</pre>}
      {error && <p role="alert">{formatUserError(error)}</p>}
      {op.applying ? <p role="status">正在确认操作结果</p> : op.decision !== 'pending' && <p role="status">{op.decision === 'accepted' ? '已接受' : '已拒绝'}</p>}
      <div className="native-review-actions">
        <button className="btn secondary" disabled={state.busy} onClick={showReviewList}>返回列表</button>
        <button className="btn secondary" disabled={state.busy} onClick={hideReviews}>关闭</button>
        {!op.applying && op.decision === 'pending' && <>
          <button className="btn secondary" disabled={state.busy} onClick={() => { void decideReview('rejected'); }}>拒绝</button>
          <button className="btn" disabled={state.busy} onClick={() => { void decideReview('accepted'); }}>接受</button>
        </>}
      </div>
    </div>
  </div>;
}
