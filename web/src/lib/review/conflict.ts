import { SourceDocument, rebaseReview, reviewHunks, type DocumentSession } from '@shale/markdown-core';
import type { ReviewCandidate } from './view';
import type { ReviewIssue } from './presentation';

export type ConflictDecision = 'accepted' | 'rejected';
export type ConflictProgress = { candidate: ReviewCandidate } & (
  { phase: 'reviewing' | 'committing' | 'complete' } | { phase: 'failed'; issue: ReviewIssue; retryLabel: string }
);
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
  notify: () => void, describeFailure: (error: unknown) => { issue: ReviewIssue; retryLabel: string }) {
  const { candidate, phase } = review.progress;
  if (pendingHunks(candidate).length || phase === 'committing' || phase === 'complete') return;
  review.progress = { candidate, phase: 'committing' };
  notify();
  try {
    await commit();
    review.progress = { candidate, phase: 'complete' };
  } catch (failure) {
    review.progress = { candidate, phase: 'failed', ...describeFailure(failure) };
  } finally { notify(); }
}
