import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  file: { content: 'base', revision: 'r1' } as { content: string; revision: string } | null,
  writes: [] as { raw: string; base?: string }[],
  failures: [] as unknown[],
  readOnce: undefined as Promise<{ path: string; content: string; revision: string; vault: string }> | undefined,
  writeRevision: undefined as string | undefined,
  draftFailure: undefined as string | undefined,
  draftGate: undefined as Promise<void> | undefined,
  drafts: [] as { content: string; kind: string }[],
  cleared: 0,
}));
vi.mock('./api', () => {
  class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } }
  return {
    ApiError,
    api: {
      read: async () => {
        if (server.readOnce) { const read = server.readOnce; server.readOnce = undefined; return read; }
        if (!server.file) throw new ApiError('missing', 404);
        return { path: 'a.md', ...server.file, vault: 'v' };
      },
      write: async (_id: string, raw: string, base?: string) => {
        const failure = server.failures.shift();
        if (failure) throw failure;
        server.writes.push({ raw, base });
        server.file = { content: raw, revision: server.writeRevision ?? `r${server.writes.length + 1}` };
        return { ok: true, revision: server.file.revision };
      },
      saveDraft: async (_path: string, content: string, kind = 'draft') => {
        if (server.draftFailure === kind) throw new Error('disk full');
        if (kind === 'draft') await server.draftGate;
        server.drafts.push({ content, kind });
        return { ok: true };
      },
      clearDraft: async () => { server.cleared++; return { ok: true }; },
    },
  };
});
vi.mock('./tags/folderSession', async () => ({ WorkspaceDocumentSession: (await import('@shale/markdown-core')).DocumentSession }));
import { DocumentRegistry } from './documents';
let documents: DocumentRegistry;

const failure = (status: number, code?: string) => Object.assign(new Error(`http ${status}`), { status, code });
const settle = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(server, { file: { content: 'base', revision: 'r1' }, writes: [], failures: [], drafts: [], cleared: 0,
    readOnce: undefined, writeRevision: undefined, draftFailure: undefined, draftGate: undefined });
  documents = new DocumentRegistry();
  documents.onError = vi.fn(); documents.onNotice = vi.fn();
});
afterEach(() => { vi.useRealTimers(); });

it('retries a save that met a busy Vault instead of locking the note, and backs the text up meanwhile', async () => {
  const session = await documents.open('a.md');
  server.failures.push(failure(409, 'VAULT_BUSY'), failure(409, 'VAULT_BUSY'));
  session.setText('mine');
  await settle(900); expect(session.snapshot).toMatchObject({ conflict: false, dirty: true });
  expect(server.drafts.map(d => d.content)).toEqual(['mine']);
  await settle(10000);
  expect(server.writes).toEqual([{ raw: 'mine', base: 'r1' }]);
  expect(session.snapshot).toMatchObject({ conflict: false, dirty: false });
  expect(documents.onError).toHaveBeenCalledTimes(1);
  expect(server.cleared).toBe(1);
});

it('a real disk difference queues a diff review, keeps the text, and finishing it writes over the disk version after backing it up', async () => {
  const session = await documents.open('a.md');
  server.file = { content: 'theirs', revision: 'r7' };
  server.failures.push(failure(409, 'REVISION_CONFLICT'));
  session.setText('mine');
  await settle(901);
  expect(session.snapshot).toMatchObject({ conflict: true, dirty: true, raw: 'mine' });
  expect(documents.diskConflict('a.md')).toEqual({ raw: 'theirs', revision: 'r7' });
  expect(documents.onNotice).toHaveBeenCalledWith(expect.stringContaining('a.md'), true);
  expect(server.drafts).toContainEqual({ content: 'mine', kind: 'draft' });
  await documents.finishDiskReview('a.md');
  expect(server.drafts).toContainEqual({ content: 'theirs', kind: 'disk' });
  expect(server.writes).toEqual([{ raw: 'mine', base: 'r7' }]);
  expect(session.snapshot).toMatchObject({ conflict: false, dirty: false });
  expect(documents.diskConflict('a.md')).toBeUndefined();
  expect(server.cleared).toBe(1);
});

it('a revision conflict whose disk text is unchanged (metadata-only) re-bases and saves without asking', async () => {
  const session = await documents.open('a.md');
  server.file = { content: 'base', revision: 'r9' };
  server.failures.push(failure(409, 'REVISION_CONFLICT'));
  session.setText('mine');
  await settle(900); await settle(1000);
  expect(documents.diskConflict('a.md')).toBeUndefined();
  expect(server.writes).toEqual([{ raw: 'mine', base: 'r9' }]);
  expect(session.snapshot).toMatchObject({ conflict: false, dirty: false });
});

it('a file deleted behind an unsaved note is re-created from the note', async () => {
  const session = await documents.open('a.md');
  server.file = null;
  server.failures.push(failure(409, 'REVISION_CONFLICT'));
  session.setText('mine');
  await settle(900); await settle(1000);
  expect(server.writes).toEqual([{ raw: 'mine', base: undefined }]);
  expect(documents.onNotice).toHaveBeenCalledWith(expect.stringContaining('已被删除'));
  expect(session.snapshot.conflict).toBe(false);
});

it('leaving a note under disk review is allowed and keeps the text in the session', async () => {
  const session = await documents.open('a.md');
  server.file = { content: 'theirs', revision: 'r7' };
  server.failures.push(failure(409, 'REVISION_CONFLICT'));
  session.setText('mine');
  await settle(900);
  await expect(documents.saveLeaving('a.md')).resolves.toBeUndefined();
  expect(documents.get('a.md')?.snapshot.raw).toBe('mine');
});

async function openConflict() {
  const session = await documents.open('a.md');
  session.setText('mine');
  server.file = { content: 'theirs', revision: 'r7' };
  await documents.refresh('a.md');
  await documents.reconcile('a.md');
  return session;
}

it('a late reconciliation cannot replace an acknowledged review save even if the revision token repeats', async () => {
  const session = await openConflict();
  const before = session.snapshot.revision!;
  let returnOld!: (value: Awaited<NonNullable<typeof server.readOnce>>) => void;
  server.readOnce = new Promise(resolve => { returnOld = resolve; });
  const reading = documents.reconcile('a.md');
  await settle(0);
  expect(server.readOnce).toBeUndefined();
  server.writeRevision = before;
  await documents.finishDiskReview('a.md');
  returnOld({ path: 'a.md', content: 'theirs', revision: 'r7', vault: 'v' });
  await reading;
  expect(session.snapshot).toMatchObject({ raw: 'mine', conflict: false, dirty: false, revision: before });
  expect(server.file?.content).toBe('mine');
  expect(session.undo()).toBe(true);
  expect(session.snapshot.raw).toBe('base');
});

it('backs up subsequent conflict edits and undo and flushes the latest text before closing a tab', async () => {
  const session = await openConflict();
  expect(server.drafts.at(-1)?.content).toBe('mine');
  session.setText('more edits');
  expect(documents.draftStatus('a.md')).toBe('pending');
  await settle(900);
  expect(server.drafts.at(-1)?.content).toBe('more edits');
  expect(documents.draftStatus('a.md')).toBe('saved');
  session.undo();
  await settle(900);
  expect(server.drafts.at(-1)?.content).toBe('mine');
  session.redo();
  await documents.saveLeaving('a.md');
  expect(server.drafts.at(-1)?.content).toBe('more edits');
  expect(server.writes).toHaveLength(0);
});

it('reports a failed conflict draft, retains the session on close, and retries with the latest version', async () => {
  server.draftFailure = 'draft';
  const session = await openConflict();
  session.setText('new edits');
  await documents.saveLeaving('a.md');
  await settle(0);
  expect(documents.draftStatus('a.md')).toBe('failed');
  expect(documents.onNotice).toHaveBeenCalledWith(expect.stringContaining('恢复草稿保存失败'), true);
  expect(documents.onNotice).not.toHaveBeenCalledWith(expect.stringContaining('已备份'), true);
  expect(documents.get('a.md')?.snapshot.raw).toBe('new edits');
  expect(server.drafts).toHaveLength(0);
  server.draftFailure = undefined;
  await settle(4000);
  expect(server.drafts.at(-1)?.content).toBe('new edits');
  expect(documents.draftStatus('a.md')).toBe('saved');
});

it('routes a failed recovery draft to the inline view or a background notice, then retires that notice after retry', async () => {
  let inline = true;
  documents.hasInlineDiskReview = path => inline && path === 'a.md';
  const dismissFailure = vi.fn();
  const dismissReview = vi.fn();
  documents.onNotice = vi.fn((message: string) => message.includes('恢复草稿保存失败') ? dismissFailure : dismissReview);
  server.draftFailure = 'draft';
  await openConflict();
  await settle(0);
  expect(documents.onNotice).not.toHaveBeenCalled();

  inline = false;
  documents.refreshRecoveryNotices();
  await settle(0);
  expect(documents.onNotice).toHaveBeenCalledExactlyOnceWith('a.md 的恢复草稿保存失败，编辑仍保留在会话中', true);
  await documents.retryConflictDraft('a.md');
  await settle(0);
  expect(documents.onNotice).toHaveBeenCalledTimes(1);

  server.draftFailure = undefined;
  await documents.retryConflictDraft('a.md');
  await settle(0);
  expect(dismissFailure).toHaveBeenCalledTimes(1);
  expect(documents.draftStatus('a.md')).toBe('saved');
  expect(documents.onNotice).toHaveBeenLastCalledWith(expect.stringContaining('请在笔记顶部逐块审阅后保存'), true);

  await documents.finishDiskReview('a.md');
  await settle(0);
  expect(dismissReview).toHaveBeenCalledTimes(1);
  expect(documents.onNotice).toHaveBeenCalledTimes(2);
});

it('orders draft cleanup behind an in-flight backup when the review save succeeds', async () => {
  const session = await openConflict();
  let release!: () => void;
  server.draftGate = new Promise<void>(resolve => { release = resolve; });
  session.setText('last edit');
  await settle(900);
  const finishing = documents.finishDiskReview('a.md');
  await finishing;
  expect(server.cleared).toBe(0);
  release();
  await settle(0);
  expect(server.cleared).toBe(1);
  expect(session.snapshot).toMatchObject({ raw: 'last edit', conflict: false, dirty: false });
});

it('retains the disk review across backup and final write failures and reuses the archived version', async () => {
  const session = await openConflict();
  server.draftFailure = 'disk';
  await expect(documents.finishDiskReview('a.md')).rejects.toMatchObject({ code: 'DISK_BACKUP_FAILED',
    message: expect.stringContaining('无法保存磁盘版本的备份') });
  await settle(0);
  expect(documents.onNotice).toHaveBeenLastCalledWith(expect.stringContaining('磁盘版本备份失败'), true);
  expect(session.snapshot).toMatchObject({ conflict: true, dirty: true, revision: 'r1' });
  const review = documents.diskConflict('a.md');
  server.draftFailure = undefined;
  server.failures.push(failure(503));
  await expect(documents.finishDiskReview('a.md')).rejects.toThrow('http 503');
  await settle(0);
  expect(documents.onNotice).toHaveBeenLastCalledWith(expect.stringContaining('未能写入已审阅的内容'), true);
  expect(session.snapshot).toMatchObject({ conflict: true, dirty: true, revision: 'r1' });
  expect(documents.diskConflict('a.md')).toBe(review);
  await expect(session.save()).rejects.toMatchObject({ code: 'DISK_REVIEW_PENDING' });
  await documents.finishDiskReview('a.md');
  expect(server.drafts.filter(draft => draft.kind === 'disk')).toEqual([{ content: 'theirs', kind: 'disk' }]);
  expect(server.writes).toEqual([{ raw: 'mine', base: 'r7' }]);
  expect(documents.diskConflict('a.md')).toBeUndefined();
});

it('starts a different review when the disk changes again during finalization', async () => {
  const session = await openConflict();
  server.file = { content: 'different disk', revision: 'r8' };
  server.failures.push(failure(409, 'REVISION_CONFLICT'));
  await expect(documents.finishDiskReview('a.md')).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  expect(session.snapshot).toMatchObject({ raw: 'mine', conflict: true });
  expect(documents.diskConflict('a.md')).toEqual({ raw: 'different disk', revision: 'r8' });
  expect(server.writes).toEqual([]);
});

it('discards a read that predates a rejected reviewed CAS even when the save baseline is unchanged', async () => {
  const session = await openConflict();
  let returnOld!: (value: Awaited<NonNullable<typeof server.readOnce>>) => void;
  server.readOnce = new Promise(resolve => { returnOld = resolve; });
  const reading = documents.reconcile('a.md');
  await settle(0);
  server.file = { content: 'new disk', revision: 'r8' };
  server.failures.push(failure(409, 'REVISION_CONFLICT'));
  const finishing = expect(documents.finishDiskReview('a.md')).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  await settle(0);
  returnOld({ path: 'a.md', content: 'mine', revision: 'older', vault: 'v' });
  await Promise.all([reading, finishing]);
  expect(session.snapshot).toMatchObject({ conflict: true, dirty: true, raw: 'mine', revision: 'r1' });
  expect(documents.diskConflict('a.md')).toEqual({ raw: 'new disk', revision: 'r8' });
});


it('background activation validation reconciles rather than overwriting an edit made during its GET', async () => {
  const session = await documents.open('a.md');
  await settle(5000);
  let resolve!: (file: Awaited<NonNullable<typeof server.readOnce>>) => void;
  server.readOnce = new Promise(accept => { resolve = accept; });
  expect(await documents.openForActivation('a.md')).toBe(session);
  await settle(1);
  expect(server.readOnce).toBeUndefined();
  session.setText('my local change');
  server.file = { content: 'external edit', revision: 'r9' };
  resolve({ path: 'a.md', ...server.file, vault: 'v' });
  await settle(1);
  expect(session.snapshot).toMatchObject({ raw: 'my local change', dirty: true, conflict: true });
  expect(documents.diskConflict('a.md')).toEqual({ raw: 'external edit', revision: 'r9' });
});

it('requires a new read after a delete raced with an in-flight refresh', async () => {
  const session = await documents.open('a.md');
  let resolve!: (file: Awaited<NonNullable<typeof server.readOnce>>) => void;
  server.readOnce = new Promise(accept => { resolve = accept; });
  const reading = documents.refreshQuietly('a.md');
  await settle(0);
  documents.markDeleted('a.md');
  server.file = null;
  resolve({ path: 'a.md', content: 'previous value', revision: 'old', vault: 'v' });
  await reading;
  await expect(documents.openForActivation('a.md')).rejects.toThrow('missing');
  expect(session.snapshot.raw).toBe('base');
  server.file = { content: 'recreated', revision: 'new' };
  expect(await documents.openForActivation('a.md')).toBe(session);
  expect(session.snapshot.raw).toBe('recreated');
});

it('defers board autosave during contact without missing the 9000ms deadline',async()=>{
  const {boardContact}=await import('./boardContact');
  const session=await documents.open('a.md'), contact={};
  const text='---\nshale-board: 1\n---\n\n';
  session.setText(text);
  boardContact.set(contact,session);
  try {
    await settle(700); expect(server.writes).toHaveLength(0);
    session.setText(text+'\n');
    await settle(8299); expect(server.writes).toHaveLength(0);
    await settle(1); expect(server.writes).toHaveLength(1);
    expect(server.writes[0].raw).toBe(text+'\n');
  } finally { boardContact.delete(contact); }
});
