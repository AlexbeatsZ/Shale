import { expect, it, vi } from 'vitest';
import { analyzeMarkdown } from './syntax.js';
import { DocumentSession } from './session.js';
import { SourceDocument, type SourceChange } from './source.js';

it('shares the prepared model with change and snapshot observers before either can reparse', () => {
  const doc = new DocumentSession('note.md', 'a\r\nb', 'r1', async () => ({}));
  const prepared = analyzeMarkdown('A\nb', doc.id, 1);
  const seen: typeof prepared[] = [];
  doc.subscribeChanges(() => seen.push(doc.analysis));
  doc.subscribe(() => seen.push(doc.analysis));
  doc.edit(0, [{ from: 0, to: 1, insert: 'A' }], 'input', undefined, { analysis: prepared });
  expect(seen).toHaveLength(2);
  for (const model of seen) expect(model).toBe(prepared);
  expect(doc.snapshot.raw).toBe('A\r\nb');
  doc.edit(1, [{ from: 0, to: 1, insert: 'X' }], 'input', undefined, { analysis: prepared });
  expect(doc.analysis.text).toBe('X\nb');
  expect(doc.analysis.version).toBe(2);
  expect(doc.analysis).toBe(seen[2]);
});

it('preserves exact raw line endings across distant changes from a source adapter', () => {
  const raw = '\ufefffirst\r\nsecond\nthird\rfourth';
  const session = new DocumentSession('a.canvas', raw, 'r0', async () => ({}));
  const changed = raw.replace('first', 'FIRST').replace('fourth', 'FOURTH');
  session.setRawText(changed);
  expect(session.snapshot.raw).toBe(changed);
  session.undo(); expect(session.snapshot.raw).toBe(raw);
});

it('shares unsaved source and leaves edits made during a save dirty', async () => {
  let finish!: (value: { revision: string }) => void;
  const writes: string[] = [];
  const doc = new DocumentSession('note.md', 'a\r\nb', 'r1', async (_id, raw) => {
    writes.push(raw);
    return new Promise((resolve) => { finish = resolve; });
  });
  doc.edit(0, [{ from: 0, to: 1, insert: 'A' }]);
  const saving = doc.save();
  doc.edit(1, [{ from: 2, to: 3, insert: 'B' }]);
  finish({ revision: 'r2' });
  await saving;
  expect(writes).toEqual(['A\r\nb']);
  expect(doc.snapshot.raw).toBe('A\r\nB');
  expect(doc.snapshot.dirty).toBe(true);
  expect(doc.snapshot.revision).toBe('r2');
});

it('undo and redo restore the exact original source across views', () => {
  const raw = '\ufeffa\r\nb\nc\rd';
  const doc = new DocumentSession('note.md', raw, 'r1', async () => ({}));
  let notifications = 0;
  const off = doc.subscribe(() => notifications++);
  doc.edit(0, [{ from: 1, to: 6, insert: '新\n文' }]);
  const edited = doc.snapshot.raw;
  expect(doc.undo()).toBe(true);
  expect(doc.snapshot.raw).toBe(raw);
  expect(doc.snapshot.dirty).toBe(false);
  expect(doc.redo()).toBe(true);
  expect(doc.snapshot.raw).toBe(edited);
  expect(notifications).toBe(3);
  off();
});

it('does not write an unchanged document or overwrite dirty content from outside', async () => {
  let writes = 0;
  const doc = new DocumentSession('a.md', 'original', 'r1', async () => { writes++; return {}; });
  await doc.save();
  expect(writes).toBe(0);
  doc.setText('local');
  expect(doc.acceptExternal('remote', 'r2')).toBe(false);
  expect(doc.snapshot.raw).toBe('local');
  await expect(doc.save()).rejects.toMatchObject({ code: 'DISK_REVIEW_PENDING' });
  expect(writes).toBe(0);
});

const failure = (status: number, code?: string) => Object.assign(new Error('x'), { status, code });

it('only a revision mismatch locks the session; a busy Vault or unknown 409 keeps it saveable', async () => {
  let attempts = 0;
  const doc = new DocumentSession('a.md', 'a', 'r1', async () => {
    attempts++;
    if (attempts === 1) throw failure(409, 'VAULT_BUSY');
    if (attempts === 2) throw failure(409);
    return { revision: 'r2' };
  });
  doc.setText('b');
  await expect(doc.save()).rejects.toMatchObject({ code: 'VAULT_BUSY' });
  expect(doc.snapshot.conflict).toBe(false);
  await expect(doc.save()).rejects.toMatchObject({ status: 409 });
  expect(doc.snapshot.conflict).toBe(false);
  await doc.save();
  expect(doc.snapshot).toMatchObject({ dirty: false, revision: 'r2' });
});

it('a revision conflict pauses saving, and review ends it by re-basing on the disk version', async () => {
  const bases: (string | undefined)[] = [];
  let reject = true;
  const doc = new DocumentSession('a.md', 'a', 'r1', async (_id, _raw, revision) => {
    bases.push(revision);
    if (reject) throw failure(409, 'REVISION_CONFLICT');
    return { revision: 'r3' };
  });
  doc.setText('mine');
  await expect(doc.save()).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  expect(doc.snapshot.conflict).toBe(true);
  expect(doc.reconcileDisk('theirs', 'r2')).toBe('review');
  expect(doc.snapshot).toMatchObject({ conflict: true, raw: 'mine', dirty: true });
  doc.rebase('theirs', 'r2');
  reject = false;
  await doc.save();
  expect(bases).toEqual(['r1', 'r2']);
  expect(doc.snapshot).toMatchObject({ conflict: false, dirty: false, raw: 'mine', revision: 'r3' });
});

it('benign disk differences re-base without review: identical text, unchanged base, deleted file', () => {
  const make = () => { const doc = new DocumentSession('a.md', 'base', 'r1', async () => ({})); doc.setText('mine'); return doc; };
  const same = make();
  expect(same.reconcileDisk('mine', 'r2')).toBe('rebased');
  expect(same.snapshot).toMatchObject({ dirty: false, revision: 'r2', conflict: false });
  const metadataOnly = make();
  expect(metadataOnly.reconcileDisk('base', 'r9')).toBe('rebased');
  expect(metadataOnly.snapshot).toMatchObject({ dirty: true, revision: 'r9', raw: 'mine' });
  const deleted = make();
  expect(deleted.reconcileDisk(null)).toBe('rebased');
  expect(deleted.snapshot).toMatchObject({ dirty: true, revision: undefined, raw: 'mine' });
});

it('an identical external version refreshes the remembered revision and clears a stale conflict', async () => {
  const doc = new DocumentSession('a.md', 'a', 'r1', async () => { throw failure(409, 'REVISION_CONFLICT'); });
  doc.setText('b');
  await expect(doc.save()).rejects.toBeTruthy();
  doc.setText('a');
  expect(doc.snapshot.conflict).toBe(true);
  expect(doc.acceptExternal('a', 'r5')).toBe(true);
  expect(doc.snapshot).toMatchObject({ conflict: false, revision: 'r5' });
});

it('rejects stale view edits and serializes saves using the new revision', async () => {
  const calls: { raw: string; revision?: string }[] = [];
  const finish: ((value: { revision: string }) => void)[] = [];
  const doc = new DocumentSession('a.md', 'a', 'r1', async (_id, raw, revision) => {
    calls.push({ raw, revision });
    return new Promise((resolve) => finish.push(resolve));
  });
  doc.setText('b');
  expect(() => doc.edit(0, [{ from: 0, to: 1, insert: 'stale' }])).toThrow();
  const saving = doc.save();
  doc.setText('c');
  const again = doc.save();
  finish[0]({ revision: 'r2' });
  await vi.waitFor(() => expect(calls).toHaveLength(2));
  expect(calls).toEqual([{ raw: 'b', revision: 'r1' }, { raw: 'c', revision: 'r2' }]);
  finish[1]({ revision: 'r3' });
  await Promise.all([saving, again]);
  expect(doc.snapshot.dirty).toBe(false);
  expect(doc.snapshot.revision).toBe('r3');
});

it('publishes exact source patches before snapshots, including grouped undo/redo and external updates', async () => {
  const doc = new DocumentSession('a.md', 'before\nafter', 'r1', async () => ({}));
  const mirror = new SourceDocument(doc.snapshot.raw), batches: (readonly SourceChange[])[] = [];
  const off = doc.subscribeChanges(changes => { batches.push(changes); mirror.apply(changes); });
  doc.subscribe(() => { expect(mirror.text).toBe(doc.snapshot.text); });
  doc.edit(0, [{ from: 6, to: 6, insert: '\r\n![[one]]' }], 'input.type:test');
  expect(batches[0]).toEqual([{ from: 6, to: 6, insert: '\n![[one]]' }]);
  doc.edit(1, [{ from: 0, to: 0, insert: 'new ' }], 'input.type:test');
  expect(doc.undo()).toBe(true);
  expect(doc.snapshot.text).toBe('before\nafter');
  expect(batches).toHaveLength(4);
  expect(doc.redo()).toBe(true);
  expect(batches).toHaveLength(6);
  await doc.save();
  doc.acceptExternal('remote\r\nbody', 'r2');
  expect(mirror.text).toBe('remote\nbody');
  const count = batches.length;
  const release = doc.holdEdits(); release();
  expect(batches).toHaveLength(count);
  off();
});

it('persists the continued answer after saving a clean interrupted turn', async () => {
  const writer = vi.fn(async () => ({ revision: 'r2' }));
  const doc = new DocumentSession('turn.md', 'partial', 'r1', writer);
  await doc.save();
  expect(writer).not.toHaveBeenCalled();
  doc.setText('partial answer');
  await doc.save();
  expect(writer).toHaveBeenCalledWith('turn.md', 'partial answer', 'r1');
  expect(doc.snapshot.dirty).toBe(false);
});

it('can save again after a writer throws synchronously', async () => {
  let first = true;
  const doc = new DocumentSession('test.md', 'before', 'r1', () => {
    if (first) { first = false; throw new Error('offline'); }
    return Promise.resolve({ revision: 'r2' });
  });
  doc.setText('after');
  await expect(doc.save()).rejects.toThrow('offline');
  await doc.save();
  expect(doc.snapshot.revision).toBe('r2');
  expect(doc.snapshot.dirty).toBe(false);
});
