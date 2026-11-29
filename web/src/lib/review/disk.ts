import { createElement, useSyncExternalStore } from 'react';
import { SourceDocument, rebaseReview, reviewHunks, type ReviewHunk } from '@shale/markdown-core';
import { documents } from '../documents';
import { useStore } from '../store';
import type { ReviewCandidate, ReviewSource } from './view';

/**
 * A note whose unsaved text meets a different disk version (another device, background sync, an external
 * editor) is reviewed like a sync conflict or MCP proposal instead of being refused. This device's text is
 * the baseline; the disk version is the candidate. Accepting a hunk edits it into the note; once nothing is
 * pending the disk version is backed up, becomes the save base and the note is written.
 */
type Entry = { key: string; candidate: ReviewCandidate };
const entries = new Map<string, Entry>();
let busy = false; let error = '';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener); const stop = documents.subscribeDiskConflicts(listener);
  return () => { listeners.delete(listener); stop(); };
};

function candidate(path: string): ReviewCandidate | null {
  const disk = documents.diskConflict(path), session = documents.get(path);
  if (!disk || !session) { entries.delete(path); return null; }
  const key = `${disk.revision ?? ''}:${disk.raw.length}`;
  let entry = entries.get(path);
  if (entry?.key !== key) {
    const baseline = session.snapshot.raw;
    entry = { key, candidate: { id: `disk:${path}`, baseline, hunks: reviewHunks(baseline, disk.raw) } };
    entries.set(path, entry);
  }
  return entry.candidate;
}

const pending = (entry: ReviewCandidate) => entry.hunks.filter(hunk => hunk.decision === 'pending');

function setDecision(path: string, ids: string[], decision: ReviewHunk['decision']) {
  const entry = entries.get(path); if (!entry) return;
  entry.candidate = { ...entry.candidate, hunks: entry.candidate.hunks.map(hunk => ids.includes(hunk.id) ? { ...hunk, decision } : hunk) };
}

async function finish(path: string) {
  const entry = entries.get(path);
  if (!entry || pending(entry.candidate).length) return;
  busy = true; error = ''; notify();
  try {
    await documents.finishDiskReview(path);
    entries.delete(path);
  } catch (failure) { error = (failure as Error).message; useStore.getState().notify(error, 8000); }
  finally { busy = false; notify(); }
}

/** Accepts every still-pending hunk (adopt the disk lines) or rejects them (keep this device's text), then finishes. */
export async function decideRemainingDisk(path: string, decision: 'accepted' | 'rejected') {
  const entry = entries.get(path); if (!entry || busy) return;
  const ids = pending(entry.candidate).map(hunk => hunk.id);
  if (decision === 'accepted') {
    const session = documents.get(path);
    if (!session) return;
    const baseline = new SourceDocument(entry.candidate.baseline).text;
    const hunks = entry.candidate.hunks.map(hunk => ({ ...hunk,
      from: new SourceDocument(entry.candidate.baseline.slice(0, hunk.from)).text.length,
      to: new SourceDocument(entry.candidate.baseline.slice(0, hunk.to)).text.length, insert: hunk.insert.replace(/\r\n|\r/g, '\n') }));
    const placed = rebaseReview(baseline, hunks, session.snapshot.text);
    if (!placed) { useStore.getState().notify('笔记在冲突后改动了相同的行，请逐块处理', 6000); return; }
    let text = session.snapshot.text;
    for (const hunk of [...placed].reverse()) if (hunk.decision === 'pending') text = text.slice(0, hunk.from) + hunk.insert + text.slice(hunk.to);
    session.setRawText(session.snapshot.raw.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text, 'disk.accept');
  }
  setDecision(path, ids, decision); notify();
  await finish(path);
}

function DiskReviewToolbar({ path }: { path: string }) {
  useSyncExternalStore(subscribe, () => entries.get(path)?.candidate);
  const entry = entries.get(path); if (!entry) return null;
  const left = pending(entry.candidate).length;
  return createElement('div', { className: 'native-review-bar', role: 'region', 'aria-label': '磁盘版本审阅' },
    createElement('span', { className: 'sync-conflict-badge is-modify' }, '磁盘版本不同'),
    createElement('span', null, `红色：本机未保存内容 · 绿色：磁盘版本 · 剩余 ${left} 块；保存已暂停，内容已备份`),
    left > 0 && createElement('button', { className: 'btn', disabled: busy, onClick: () => { void decideRemainingDisk(path, 'accepted'); } }, '接受剩余'),
    left > 0 && createElement('button', { className: 'btn secondary', disabled: busy, onClick: () => { void decideRemainingDisk(path, 'rejected'); } }, '保留本机剩余'),
    error && createElement('span', { role: 'alert' }, error));
}

export const diskReviewSource: ReviewSource = {
  subscribe,
  candidate,
  busy: () => busy,
  decide(view, decision, hunk, path) {
    if (!entries.has(path) || busy) return;
    if (decision === 'accepted') view.dispatch({ changes: { from: hunk.from, to: hunk.to, insert: hunk.insert }, userEvent: 'input.disk' });
    setDecision(path, [hunk.id], decision); notify();
    void finish(path);
  },
  toolbar: path => createElement(DiskReviewToolbar, { path }),
};
