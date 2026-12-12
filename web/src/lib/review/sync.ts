import { createElement, useSyncExternalStore } from 'react';
import { SourceDocument } from '@shale/markdown-core';
import { documents } from '../documents';
import { useStore } from '../store';
import { resolveSyncConflict, subscribeSyncConflicts, syncConflictSnapshot } from '../syncConflicts';
import { acceptRemaining, createConflictReview, finishConflictReview, pendingHunks, recordDecisions,
  type ConflictDecision, type ConflictReview } from './conflict';
import { ConflictReviewToolbar, reviewErrorDetail } from './presentation';
import type { ReviewSource } from './view';

/** Text sync review edits the local note before resolving the path over the remote base. */
type Entry = ConflictReview & { conflictId: string; remote: string };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener); const stop = subscribeSyncConflicts(listener);
  return () => { listeners.delete(listener); stop(); };
};

function currentReview(path: string): Entry | undefined {
  const file = syncConflictSnapshot().get(path);
  if (!file || file.relatedPaths?.length || file.action !== 'modify' || file.localText === null || file.remoteText === null) {
    entries.delete(path);
    return;
  }
  const current = entries.get(path);
  if (current?.conflictId === file.conflictId && current.remote === file.remoteText && current.progress.candidate.baseline === file.localText)
    return current.progress.phase === 'complete' ? undefined : current;
  const entry = { conflictId: file.conflictId, remote: file.remoteText, ...createConflictReview('sync', file.localText, file.remoteText) };
  entries.set(path, entry);
  return entry;
}

class SyncReviewSaveError extends Error {}

const finish = (path: string, entry: Entry) => finishConflictReview(entry, async () => {
  const session = documents.get(path);
  if (!session) throw new Error('笔记会话已变化，请重新打开并重试');
  try { await documents.saveLeaving(path); }
  catch (cause) { throw new SyncReviewSaveError('笔记写入失败', { cause }); }
  if (currentReview(path) !== entry || documents.get(path) !== session) throw new Error('同步冲突审阅状态已变化');
  if (session.snapshot.conflict || session.snapshot.dirty || session.snapshot.saving || session.snapshot.locked)
    throw new SyncReviewSaveError('笔记写入失败', { cause: '请先保存笔记，再完成同步冲突审阅' });
  const unchanged = session.snapshot.text === new SourceDocument(entry.progress.candidate.baseline).text;
  await resolveSyncConflict(path, unchanged ? 'local' : 'merged');
}, notify, failure => failure instanceof SyncReviewSaveError
  ? { retryLabel: '重试保存', issue: { title: '笔记写入失败', detail: reviewErrorDetail(failure.cause) ?? '审阅选择已保留' } }
  : { retryLabel: '重试提交', issue: { title: '同步提交失败', detail: reviewErrorDetail(failure) ?? '审阅选择已保留' } });

async function decideRemainingSync(path: string, entry: Entry, decision: ConflictDecision) {
  const session = documents.get(path);
  if (!session || currentReview(path) !== entry || entry.progress.phase === 'committing') return;
  const ids = pendingHunks(entry.progress.candidate).map(hunk => hunk.id);
  if (decision === 'accepted' && !acceptRemaining(entry, session, 'sync.accept')) {
    useStore.getState().notify('笔记在冲突后改动了相同的行，请逐块处理', 6000);
    return;
  }
  recordDecisions(entry, ids, decision);
  notify();
  await finish(path, entry);
}

function SyncReviewToolbar({ path }: { path: string }) {
  const progress = useSyncExternalStore(subscribe, () => currentReview(path)?.progress);
  const entry = currentReview(path);
  if (!entry || !progress) return null;
  return createElement(ConflictReviewToolbar, {
    label: '同步冲突审阅', icon: 'refresh-cw', target: '服务器', progress,
    reject: '保留本机', accept: '采用服务器',
    decide: decision => { void decideRemainingSync(path, entry, decision); },
    retry: () => { if (currentReview(path) === entry) void finish(path, entry); },
  });
}

export const syncReviewSource: ReviewSource = {
  subscribe,
  candidate: path => currentReview(path)?.progress.candidate ?? null,
  busy: path => currentReview(path)?.progress.phase === 'committing',
  decide(view, decision, hunk, path) {
    const entry = currentReview(path);
    if (!entry || entry.progress.phase === 'committing') return;
    if (decision === 'accepted') view.dispatch({ changes: { from: hunk.from, to: hunk.to, insert: hunk.insert }, userEvent: 'input.sync' });
    recordDecisions(entry, [hunk.id], decision);
    notify();
    void finish(path, entry);
  },
  toolbar: path => createElement(SyncReviewToolbar, { path }),
};
