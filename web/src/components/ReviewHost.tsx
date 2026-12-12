import { confirmAction } from '../lib/shale/ui';
import { useSyncExternalStore } from 'react';
import { reviewSnapshot, subscribeReview, hideReviews, showReviews, showReviewList, decideReview } from '../lib/review/client';
import { useStore } from '../lib/store';
import { useDialogEscape } from '../lib/useDialogEscape';
import { useExitGhost } from '../lib/exitGhost';
import { ReviewBar, ReviewButton, ReviewChoices, ReviewPending, ReviewRow, reviewErrorDetail } from '../lib/review/presentation';
import LoadingIndicator from './LoadingIndicator';

export function ReviewToolbar({ path }: { path: string }) {
  const state = useSyncExternalStore(subscribeReview, reviewSnapshot), p = state.selected;
  if (!p || p.path !== path) return null;
  const pending = p.hunks.filter(h => h.decision === 'pending').length;
  const error = p.error || state.error;
  const active = !p.restored && !p.uncertain;
  const title = p.uncertain ? '写入结果待核对' : error ? '候选修改处理失败' : p.title;
  const status = p.restored ? '已撤销接受的修改' : pending ? <ReviewPending count={pending} target="候选" /> : '已全部处理';
  const detail = error ? reviewErrorDetail(error) ?? '请检查当前笔记后重试'
    : p.uncertain ? '请检查当前笔记并核对候选状态' : status;
  return <ReviewBar label="候选修改审阅" busy={state.busy}>
    <ReviewRow icon={error || p.uncertain ? 'triangle-alert' : 'list-checks'} title={title} detail={detail}
      failure={Boolean(error || p.uncertain)} actions={<>
        <ReviewButton icon="list" disabled={state.busy} onClick={showReviews}>{p.uncertain ? '核对候选状态' : '候选列表'}</ReviewButton>
        {active && p.applied.length > 0 && <ReviewButton icon="undo" disabled={state.busy} onClick={async () => {
          if (await confirmAction('撤销这份候选修改中已接受的内容？后续改动到相同行时会停止恢复。', { title: '撤销已接受的修改', confirmText: '撤销修改', warning: true })) void decideReview('accepted', undefined, true);
        }}>撤销已接受</ReviewButton>}
        {active && pending > 0 && <ReviewChoices disabled={state.busy} decide={decision => { void decideReview(decision); }} />}
      </>} />
  </ReviewBar>;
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
    return pending && !listVisible ? <div className="review-inbox"><ReviewButton kind="tonal" icon="list-checks" onClick={showReviews}>待审阅修改 {pending}</ReviewButton></div> : null;
  }
  const error = state.error || selected.error;
  return <div ref={exitRef} className="modal-bg" onClick={() => { if (!state.busy) hideReviews(); }}>
    <div className="modal native-review-list native-review-file" role="dialog" aria-modal="true" aria-label="笔记操作审阅" onClick={e => e.stopPropagation()}>
      <h2>{selected.title}</h2>
      <p className="native-review-op-kind">{op.kind === 'create' ? '新建笔记' : '重命名笔记'}</p>
      <p className="native-review-path">{selected.path}{op.kind === 'rename' && <> → {op.to}</>}</p>
      {op.kind === 'create' && <pre className="native-review-file-content">{op.content || '（空笔记）'}</pre>}
      {error && <ReviewRow icon="triangle-alert" title={op.applying ? '写入结果待核对' : '笔记操作失败'}
        detail={reviewErrorDetail(error) ?? '请检查笔记路径后重试'} failure />}
      {!op.applying && op.decision !== 'pending' && <p role="status">{op.decision === 'accepted' ? '已接受' : '已拒绝'}</p>}
      <div className="review-dialog-actions">
        <ReviewButton disabled={state.busy} onClick={showReviewList}>返回列表</ReviewButton>
        <ReviewButton disabled={state.busy} onClick={hideReviews}>关闭</ReviewButton>
        {state.busy && <LoadingIndicator size="inline" label="正在确认操作结果" />}
        {op.applying && <ReviewButton disabled={state.busy} onClick={showReviews}>核对候选状态</ReviewButton>}
        {!op.applying && op.decision === 'pending' && <>
          <ReviewButton disabled={state.busy} onClick={() => { void decideReview('rejected'); }}>拒绝</ReviewButton>
          <ReviewButton kind="filled" disabled={state.busy} onClick={() => { void decideReview('accepted'); }}>接受</ReviewButton>
        </>}
      </div>
    </div>
  </div>;
}
