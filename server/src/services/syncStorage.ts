import { promises as fs, createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';

export async function atomicSyncJson(filename: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filename), { recursive: true });
  const temporary = `${filename}.tmp-${randomUUID()}`;
  try {
    const handle = await fs.open(temporary, 'wx', 0o600);
    try { await handle.writeFile(JSON.stringify(value)); await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temporary, filename);
    if (process.platform !== 'win32') {
      const directory = await fs.open(path.dirname(filename), 'r');
      try { await directory.sync(); } finally { await directory.close(); }
    }
  } finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

export const fileSignature = (value: { size: number; mtimeMs: number; ctimeMs: number; ino: number }) =>
  `${value.size}:${value.mtimeMs}:${value.ctimeMs}:${value.ino}`;

export async function stageSyncBlob(source: Readable, directory: string, expected?: string): Promise<string> {
  await fs.mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `${randomUUID()}.tmp`);
  const hash = createHash('sha256'); let bytes = 0;
  try {
    await pipeline(source, new Transform({ transform(chunk, encoding, done) {
      bytes += chunk.length;
      if (bytes > 1024 * 1024 * 1024) { done(new Error('单个同步文件不能超过 1 GiB')); return; }
      hash.update(chunk); done(null, chunk);
    } }), createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    const result = hash.digest('hex');
    if (expected !== undefined && result !== expected) throw new Error('下载内容与同步版本不一致，未写入笔记');
    const handle = await fs.open(temporary, 'r+');
    try { await handle.sync(); } finally { await handle.close(); }
    await fs.rename(temporary, path.join(directory, result));
    return result;
  } finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

export async function stageLocalFile(filename: string, directory: string, expectedSignature: string): Promise<string> {
  const hash = await stageSyncBlob(createReadStream(filename), directory);
  if (fileSignature(await fs.stat(filename)) === expectedSignature) return hash;
  // Some Android storage (HyperOS FUSE) changes mtime/ctime of an unchanged file minutes after a rename. A
  // different signature is only "still being written" when the bytes themselves move: hash again, and accept
  // two identical reads of the same size.
  const again = await stageSyncBlob(createReadStream(filename), directory);
  const info = await fs.stat(filename);
  if (again === hash && String(info.size) === expectedSignature.split(':')[0]) return hash;
  throw new SyncFileBusyError();
}

/** The file changed while it was being hashed. Callers defer only that path to the next pass. */
export class SyncFileBusyError extends Error {
  readonly code = 'SYNC_FILE_BUSY';
  constructor() { super('文件仍在写入，稍后重试同步'); }
}

/** Name the Vault path in an error so the status bar and toasts say which file failed. */
export function errorAtPath(error: unknown, relative: string): unknown {
  if (error instanceof Error && relative && !error.message.includes(relative)) error.message = `${error.message}：${relative}`;
  return error;
}

const localSyncLocks = new Set<string>();

async function createLockFile(filename: string): Promise<void> {
  const temporary = `${filename}.tmp-${randomUUID()}`;
  const handle = await fs.open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(String(process.pid));
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    try { await fs.link(temporary, filename); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? '';
      if (!['EACCES', 'EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV'].includes(code)) throw error;
      // Fallback for filesystems without hard links (FUSE/FAT): atomic exclusive open.
      const exclusive = await fs.open(filename, 'wx', 0o600);
      try { await exclusive.writeFile(String(process.pid)); await exclusive.sync(); }
      finally { await exclusive.close(); }
    }
  } finally {
    await fs.unlink(temporary).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
  }
}

export async function withSyncLock<T>(directory: string, work: () => Promise<T>): Promise<T> {
  const key = path.resolve(directory);
  if (localSyncLocks.has(key)) throw new Error('另一个同步任务正在处理此 Vault');
  localSyncLocks.add(key);
  try {
    if (process.env.SHALE_EMBEDDED === '1') {
      // Android runs one embedded Node process per app-private data directory.
      // A PID file can survive the process and refer to an unrelated Android UID.
      return await work();
    }
    await fs.mkdir(directory, { recursive: true });
    const filename = path.join(directory, 'client.lock');
    try { await createLockFile(filename); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const content = await fs.readFile(filename, 'utf8').catch(() => '');
      const owner = Number(content.trim());
      if (!Number.isSafeInteger(owner) || owner <= 0) {
        const stat = await fs.stat(filename).catch(() => null);
        // Recover from an empty lockfile left by an older build crashing mid-write.
        if (!content.trim() && stat && Date.now() - stat.mtimeMs > 2000) {
          await fs.unlink(filename).catch(() => {});
          await createLockFile(filename);
        } else {
          throw new Error('同步锁无效，请保留恢复目录并检查');
        }
      } else {
        try {
          process.kill(owner, 0);
          throw new Error('另一个进程正在同步此 Vault');
        } catch (failure) {
          const code = (failure as NodeJS.ErrnoException).code;
          if (code === 'EPERM') throw new Error('另一个进程正在同步此 Vault');
          if (code !== 'ESRCH') throw failure;
        }
        await fs.unlink(filename).catch(() => {});
        await createLockFile(filename);
      }
    }
    try { return await work(); }
    finally { await fs.unlink(filename).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }); }
  } finally {
    localSyncLocks.delete(key);
  }
}
