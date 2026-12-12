import { createElement, useSyncExternalStore } from 'react';
import { documents } from '../documents';
import { useStore } from '../store';
import { acceptRemaining, createConflictReview, finishConflictReview, pendingHunks, recordDecisions, ReviewCompletion,
  type ConflictDecision, type ConflictReview } from './conflict';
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

const report = (error: string) => useStore.getState().notify(error, 8000);
const finish = (path: string, entry: Entry) => finishConflictReview(entry, () => documents.finishDiskReview(path), notify, report);

async function decideRemainingDisk(path: string, entry: Entry, decision: ConflictDecision) {
  const session = documents.get(path);
  if (!session || currentReview(path) !== entry || entry.progress.phase === 'committing') return;
  const ids = pendingHunks(entry.progress.candidate).map(hunk => hunk.id);
  if (decision === 'accepted' && !acceptRemaining(entry, session, 'disk.accept')) {
    report('笔记在冲突后改动了相同的行，请逐块处理');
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
  if (!entry || !progress) return null;
  const left = pendingHunks(progress.candidate).length, busy = progress.phase === 'committing';
  const summary = left > 0
    ? `剩余 ${left} 块 · 保存已暂停`
    : progress.phase === 'failed' ? '差异已全部选择，保存失败'
      : busy ? '正在完成审阅' : '差异已全部选择';
  const draftMessage = draft === 'saved' ? '恢复草稿已保存'
    : draft === 'failed' ? '恢复草稿保存失败，编辑仍保留在页面中'
      : left > 0 ? '恢复草稿待保存' : '';
  return createElement('div', { className: 'native-review-bar', role: 'region', 'aria-label': '磁盘版本审阅' },
    createElement('div', { className: 'native-review-header' },
      createElement('span', { className: 'sync-conflict-badge is-modify' }, '磁盘版本不同'),
      createElement('span', { className: 'native-review-summary' }, summary),
      left > 0 && createElement('span', { className: 'native-review-legend' }, '红：本机 · 绿：磁盘'),
      draftMessage && createElement('span', {
        className: draft === 'failed' ? 'native-review-draft is-error' : 'native-review-draft',
        role: draft === 'failed' ? 'alert' : 'status',
      }, draftMessage)),
    createElement('div', { className: 'native-review-bar-actions' },
      draft === 'failed' && createElement('button', { className: 'btn secondary', onClick: () => { void documents.retryConflictDraft(path); } }, '重试保存草稿'),
      left > 0 && createElement('button', { className: 'btn secondary', disabled: busy, onClick: () => { void decideRemainingDisk(path, entry, 'rejected'); } }, '保留本机剩余'),
      left > 0 && createElement('button', { className: 'btn', disabled: busy, onClick: () => { void decideRemainingDisk(path, entry, 'accepted'); } }, '接受剩余'),
      createElement(ReviewCompletion, { progress, retry: () => {
        if (currentReview(path) === entry) void finish(path, entry);
      } })),
    progress.error && createElement('div', { className: 'native-review-error', role: 'alert' }, progress.error));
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
