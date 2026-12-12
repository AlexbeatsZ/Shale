import { createElement, useEffect, useSyncExternalStore } from 'react';
import { documents } from '../documents';
import { useStore } from '../store';
import { acceptRemaining, createConflictReview, finishConflictReview, pendingHunks, recordDecisions,
  type ConflictDecision, type ConflictReview } from './conflict';
import { ConflictReviewToolbar, ReviewButton, ReviewRow, reviewErrorDetail } from './presentation';
import type { ReviewSource } from './view';

/** Disk review puts the edited buffer against the version that rejected its ordinary write. */
type Entry = ConflictReview & { disk: NonNullable<ReturnType<typeof documents.diskConflict>> };
const entries = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener); const stop = documents.subscribeDiskConflicts(listener);
  return () => { listeners.delete(listener); stop(); };
};

function currentReview(path: string): Entry | undefined {
  const disk = documents.diskConflict(path), session = documents.get(path);
  if (!disk || !session) { entries.delete(path); return; }
  const current = entries.get(path);
  if (current?.disk === disk) return current;
  const entry = { disk, ...createConflictReview('disk', session.snapshot.raw, disk.raw) };
  entries.set(path, entry);
  return entry;
}

const finish = (path: string, entry: Entry) => finishConflictReview(entry, () => documents.finishDiskReview(path), notify, failure => {
  if ((failure as { code?: string })?.code === 'DISK_BACKUP_FAILED') {
    return { retryLabel: '重试保存', issue: { title: '磁盘版本备份失败', detail: reviewErrorDetail((failure as Error).cause) ?? '审阅选择已保留' } };
  }
  return { retryLabel: '重试保存', issue: { title: '笔记写入失败', detail: reviewErrorDetail(failure) ?? '审阅选择已保留' } };
});

async function decideRemainingDisk(path: string, entry: Entry, decision: ConflictDecision) {
  const session = documents.get(path);
  if (!session || currentReview(path) !== entry || entry.progress.phase === 'committing') return;
  const ids = pendingHunks(entry.progress.candidate).map(hunk => hunk.id);
  if (decision === 'accepted' && !acceptRemaining(entry, session, 'disk.accept')) {
    useStore.getState().notify('笔记在冲突后改动了相同的行，请逐块处理', 8000);
    return;
  }
  recordDecisions(entry, ids, decision);
  notify();
  await finish(path, entry);
}

function DiskReviewToolbar({ path }: { path: string }) {
  const progress = useSyncExternalStore(subscribe, () => currentReview(path)?.progress);
  const draft = useSyncExternalStore(documents.subscribeDrafts, () => documents.draftStatus(path));
  const entry = currentReview(path);
  useEffect(() => {
    if (!entry) return;
    documents.refreshRecoveryNotices();
    return () => documents.refreshRecoveryNotices();
  }, [entry, path]);
  if (!entry || !progress) return null;
  const failed = draft === 'failed';
  const busy = progress.phase === 'committing';
  return createElement(ConflictReviewToolbar, {
    label: '磁盘版本审阅', icon: 'file-text', target: '磁盘', progress, diskPath: path,
    reject: '保留本机', accept: '采用磁盘',
    decide: decision => { void decideRemainingDisk(path, entry, decision); },
    retry: () => { if (currentReview(path) === entry) void finish(path, entry); },
  }, createElement(ReviewRow, {
    secondary: true, failure: failed, icon: failed ? 'triangle-alert' : draft === 'saved' ? 'check' : 'clock',
    title: failed ? '恢复草稿保存失败' : draft === 'saved' ? '恢复草稿已保存' : '恢复草稿待保存',
    detail: failed ? '编辑仍保留在当前会话' : undefined,
    actions: failed ? createElement(ReviewButton, { disabled: busy,
      onClick: () => { void documents.retryConflictDraft(path); },
    }, '重试保存草稿') : undefined,
  }));
}

export const diskReviewSource: ReviewSource = {
  subscribe,
  candidate: path => currentReview(path)?.progress.candidate ?? null,
  busy: path => currentReview(path)?.progress.phase === 'committing',
  decide(view, decision, hunk, path) {
    const entry = currentReview(path);
    if (!entry || entry.progress.phase === 'committing') return;
    if (decision === 'accepted') view.dispatch({ changes: { from: hunk.from, to: hunk.to, insert: hunk.insert }, userEvent: 'input.disk' });
    recordDecisions(entry, [hunk.id], decision);
    notify();
    void finish(path, entry);
  },
  toolbar: path => createElement(DiskReviewToolbar, { path }),
};
