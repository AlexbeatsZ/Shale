import type { ButtonHTMLAttributes, ReactNode } from 'react';
import Icon, { type IconName } from '../../components/Icon';
import LoadingIndicator from '../../components/LoadingIndicator';
import { formatUserError } from '../userError';
import { pendingHunks, type ConflictDecision, type ConflictProgress } from './conflict';
import '../../styles/review.css';

export type ReviewIssue = { title: string; detail?: string };

export function reviewErrorDetail(error: unknown): string | undefined {
  const message = formatUserError(error, '');
  if (!/^[\p{Script=Han}，。；！？，、（）·\s]{1,90}$/u.test(message)) return undefined;
  return message.replace(/[，。]请(?:稍后)?重试[。]?$/, '');
}

type ReviewButtonKind = 'filled' | 'tonal' | 'text';

export function reviewButtonClass(kind: ReviewButtonKind = 'text') {
  return `review-button is-${kind}`;
}

export function ReviewButton({ kind, icon, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  kind?: ReviewButtonKind; icon?: IconName;
}) {
  return <button {...props} type="button" className={reviewButtonClass(kind)}>
    {icon && <Icon name={icon} />}{children}
  </button>;
}

export function ReviewBar({ label, busy, diskPath, children }: { label: string; busy?: boolean; diskPath?: string; children: ReactNode }) {
  return <section className="review-bar" role="region" aria-label={label} aria-busy={busy || undefined}
    data-disk-review-path={diskPath}>{children}</section>;
}

export function ReviewRow({ title, detail, icon, failure, secondary, actions }: {
  title: string; detail?: ReactNode; icon: IconName; failure?: boolean; secondary?: boolean; actions?: ReactNode;
}) {
  return <div className={`review-row${failure ? ' is-error' : ''}${secondary ? ' is-secondary' : ''}`}>
    <div className="review-status" role={failure ? 'alert' : 'status'}>
      <Icon name={icon} size={20} />
      <div className="review-status-copy">
        <div className="review-status-title">{title}</div>
        {detail && <div className="review-status-detail">{detail}</div>}
      </div>
    </div>
    {actions && <div className="review-row-actions">{actions}</div>}
  </div>;
}

export function reviewChoices(reject = '拒绝', accept = '接受'): { choice: ConflictDecision; label: string }[] {
  return [{ choice: 'rejected', label: reject }, { choice: 'accepted', label: accept }];
}

export function ReviewChoices({ reject, accept, disabled, decide }: {
  reject?: string; accept?: string; disabled?: boolean; decide: (choice: ConflictDecision) => void;
}) {
  return <div className="review-choices">
    {reviewChoices(reject, accept).map(({ choice, label }) =>
      <ReviewButton key={choice} disabled={disabled} onClick={() => decide(choice)}>{label}</ReviewButton>)}
  </div>;
}

export function ReviewPending({ count, target }: { count: number; target: string }) {
  return <span className="review-pending">
    <span>剩余 {count} 块</span>
    <span className="review-sides"><i className="is-old" aria-hidden="true" />本机<i className="is-new" aria-hidden="true" />{target}</span>
  </span>;
}

export function ConflictReviewToolbar({ label, icon, target, progress, reject, accept, decide, retry, diskPath, children }: {
  label: string; icon: IconName; target: string; progress: ConflictProgress; reject: string; accept: string;
  decide: (choice: ConflictDecision) => void; retry: () => void; diskPath?: string; children?: ReactNode;
}) {
  if (progress.phase === 'complete') return null;
  const left = pendingHunks(progress.candidate).length;
  const busy = progress.phase === 'committing';
  return <ReviewBar label={label} busy={busy} diskPath={diskPath}>
    {left > 0 ? <ReviewRow icon={icon} title={label} detail={<ReviewPending count={left} target={target} />}
      actions={<ReviewChoices reject={reject} accept={accept} decide={decide} />} />
      : progress.phase === 'failed' ? <ReviewRow icon="triangle-alert" {...progress.issue} failure
        actions={<ReviewButton kind="filled" icon="refresh-cw" onClick={retry}>{progress.retryLabel}</ReviewButton>} />
      : <ReviewRow icon={icon} title={busy ? label : '审阅待保存'}
        actions={busy ? <LoadingIndicator size="inline" label="正在完成审阅" />
          : <ReviewButton kind="filled" icon="check" onClick={retry}>完成审阅</ReviewButton>} />}
    {children}
  </ReviewBar>;
}
