import { afterEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readTextFile, writeFileFromSource, writeTextFile } from './textFile.js';
import { fileSignature, stageLocalFile, SyncFileBusyError } from './syncStorage.js';

const folders: string[] = [];
afterEach(async () => { for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }); });

it('refuses NUL-bearing or invalid UTF-8 bytes instead of opening a lossy text session', async () => {
  const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
  const folder = await fs.mkdtemp(path.join(base, 'binary-text-')); folders.push(folder);
  const file = path.join(folder, 'unknown.custom');
  for (const bytes of [Buffer.from([65, 0, 66]), Buffer.from([0xff, 0xfe, 65])]) {
    await fs.writeFile(file, bytes);
    await expect(readTextFile(file)).rejects.toMatchObject({ status: 415 });
    expect(await fs.readFile(file)).toEqual(bytes);
  }
});

it('rejects a stale save and preserves exact UTF-8 bytes', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const folder = await fs.mkdtemp(path.join(base, 'rendering-'));
  folders.push(folder);
  const file = path.join(folder, 'note.md');
  const original = '\ufeffa\r\nb\nc';
  await fs.writeFile(file, original);
  const snapshot = await readTextFile(file);
  expect(snapshot.content).toBe(original);
  await writeTextFile(file, 'remote', snapshot.revision);
  await expect(writeTextFile(file, 'local', snapshot.revision)).rejects.toMatchObject({ status: 409, code: 'REVISION_CONFLICT' });
  expect(await fs.readFile(file, 'utf8')).toBe('remote');
});

it('tells a deleted file apart from a conflict: reads answer 404 and saves with an old base are revision conflicts', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const folder = await fs.mkdtemp(path.join(base, 'gone-'));
  folders.push(folder);
  const file = path.join(folder, 'note.md');
  await fs.writeFile(file, 'a');
  const { revision } = await readTextFile(file);
  await fs.unlink(file);
  await expect(readTextFile(file)).rejects.toMatchObject({ status: 404 });
  await expect(writeTextFile(file, 'mine', revision)).rejects.toMatchObject({ status: 409, code: 'REVISION_CONFLICT' });
  await writeTextFile(file, 'mine');
  expect(await fs.readFile(file, 'utf8')).toBe('mine');
});

it('hashing a file whose mtime moves without content change is not "still being written"', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const folder = await fs.mkdtemp(path.join(base, 'signature-'));
  folders.push(folder);
  const file = path.join(folder, 'note.md');
  await fs.writeFile(file, 'stable');
  const before = fileSignature(await fs.stat(file));
  await fs.utimes(file, new Date(2020, 0, 1), new Date(2020, 0, 1));
  expect(await stageLocalFile(file, path.join(folder, 'blobs'), before)).toMatch(/^[a-f0-9]{64}$/);
  await fs.writeFile(file, 'longer than before');
  await expect(stageLocalFile(file, path.join(folder, 'blobs'), before)).rejects.toBeInstanceOf(SyncFileBusyError);
});

it('creates synced files on storage that rejects hard links without replacing existing files', async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const folder = await fs.mkdtemp(path.join(base, 'nolink-'));
  folders.push(folder);
  const source = path.join(folder, 'blob');
  await fs.writeFile(source, 'remote');
  const spy = vi.spyOn(fs, 'link').mockRejectedValue(Object.assign(new Error('denied'), { code: 'EACCES' }));
  try {
    const target = path.join(folder, 'sub', 'note.md');
    await writeFileFromSource(target, source, null);
    expect(await fs.readFile(target, 'utf8')).toBe('remote');
    expect((await fs.readdir(path.dirname(target))).filter(name => name.includes('.tmp-'))).toEqual([]);
    const existing = path.join(folder, 'exists.md');
    await fs.writeFile(existing, 'local');
    await expect(writeFileFromSource(existing, source, null)).rejects.toMatchObject({ status: 409 });
    expect(await fs.readFile(existing, 'utf8')).toBe('local');
  } finally { spy.mockRestore(); }
});
