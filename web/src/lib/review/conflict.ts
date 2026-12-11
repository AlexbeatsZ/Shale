import { createElement, Fragment } from 'react';
import { SourceDocument, rebaseReview, reviewHunks, type DocumentSession } from '@shale/markdown-core';
import type { ReviewCandidate } from './view';
import LoadingIndicator from '../../components/LoadingIndicator';

export type ConflictDecision = 'accepted' | 'rejected';
type ConflictProgress = {
  candidate: ReviewCandidate;
  phase: 'reviewing' | 'committing' | 'failed' | 'complete';
  error?: string;
};
export type ConflictReview = { progress: ConflictProgress };

let sequence = 0;
export function createConflictReview(kind: 'disk' | 'sync', baseline: string, remote: string): ConflictReview {
  const candidate = { id: `${kind}:${++sequence}`, baseline, hunks: reviewHunks(baseline, remote) };
  return { progress: { candidate, phase: 'reviewing' } };
}

export const pendingHunks = (candidate: ReviewCandidate) => candidate.hunks.filter(hunk => hunk.decision === 'pending');

export function placeReview({ baseline, hunks }: ReviewCandidate, text: string) {
  const normalized = new SourceDocument(baseline).text;
  return rebaseReview(normalized, hunks.map(hunk => ({
    ...hunk,
    from: new SourceDocument(baseline.slice(0, hunk.from)).text.length,
    to: new SourceDocument(baseline.slice(0, hunk.to)).text.length,
    insert: hunk.insert.replace(/\r\n|\r/g, '\n'),
  })), text);
}

export function acceptRemaining(review: ConflictReview, session: DocumentSession, origin: string): boolean {
  const { version, text } = session.snapshot;
  const placed = placeReview(review.progress.candidate, text);
  if (!placed) return false;
  session.edit(version, placed.filter(hunk => hunk.decision === 'pending'), origin);
  return true;
}

export function recordDecisions(review: ConflictReview, ids: string[], decision: ConflictDecision) {
  const candidate = review.progress.candidate;
  const hunks = candidate.hunks.map(hunk => ids.includes(hunk.id) ? { ...hunk, decision } : hunk);
  review.progress = { candidate: { ...candidate, hunks }, phase: 'reviewing' };
}

export async function finishConflictReview(review: ConflictReview, commit: () => Promise<void>,
  notify: () => void, report: (error: string) => void) {
  const { candidate, phase } = review.progress;
  if (pendingHunks(candidate).length || phase === 'committing' || phase === 'complete') return;
  review.progress = { candidate, phase: 'committing' };
  notify();
  try {
    await commit();
    review.progress = { candidate, phase: 'complete' };
  } catch (failure) {
    const error = failure instanceof Error ? failure.message : String(failure);
    review.progress = { candidate, phase: 'failed', error };
    report(error);
  } finally { notify(); }
}

export function ReviewCompletion({ progress, retry }: { progress: ConflictProgress; retry: () => void }) {
  if (progress.phase === 'complete' || pendingHunks(progress.candidate).length) return null;
  if (progress.phase === 'committing') return createElement(LoadingIndicator, { size: 'inline', label: '正在完成审阅' });
  return createElement(Fragment, null,
    createElement('button', { className: 'btn native-review-finish', onClick: retry }, progress.phase === 'failed' ? '重试完成审阅' : '完成审阅'),
    progress.error && createElement('span', { role: 'alert' }, progress.error));
}
