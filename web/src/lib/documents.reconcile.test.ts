import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({
  file: { content: 'base', revision: 'r1' } as { content: string; revision: string } | null,
  writes: [] as { raw: string; base?: string }[],
  failures: [] as unknown[],
  drafts: [] as { content: string; kind: string }[],
  cleared: 0,
}));
vi.mock('./api', () => {
  class ApiError extends Error { constructor(message: string, public status: number, public code?: string) { super(message); } }
  return {
    ApiError,
    api: {
      read: async () => {
        if (!server.file) throw new ApiError('missing', 404);
        return { path: 'a.md', ...server.file, vault: 'v' };
      },
      write: async (_id: string, raw: string, base?: string) => {
        const failure = server.failures.shift();
        if (failure) throw failure;
        server.writes.push({ raw, base });
        server.file = { content: raw, revision: `r${server.writes.length + 1}` };
        return { ok: true, revision: server.file.revision };
      },
      saveDraft: async (_path: string, content: string, kind = 'draft') => { server.drafts.push({ content, kind }); return { ok: true }; },
      clearDraft: async () => { server.cleared++; return { ok: true }; },
    },
  };
});
vi.mock('./tags/folderSession', async () => ({ WorkspaceDocumentSession: (await import('@shale/markdown-core')).DocumentSession }));
import { documents } from './documents';

const failure = (status: number, code?: string) => Object.assign(new Error(`http ${status}`), { status, code });
const settle = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(server, { file: { content: 'base', revision: 'r1' }, writes: [], failures: [], drafts: [], cleared: 0 });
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
  await settle(900);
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
