import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { queueFileUpdate, type FileUpdateResult } from './fileupdates.js';
import { allIndexedFiles, indexedFilesUnder } from './fileindex.js';
import type { BatchMoveFailure, BatchMoveItem, BatchMoveResult } from '../contracts.js';
import { getSettings } from './settings.js';
import { fileWriteKey, readTextFile, withFileWrite, writeBinaryFile, writeTextFile } from './textFile.js';
import { getVaultRoot, resolveInVault, sameVaultFile, vaultPathKey, toRel, exists, ignoredVaultNames } from './vaultFile.js';
import { planFolderTags } from '@shale/markdown-core';
import { fileTitleError } from '@shale/search-core';
import { scheduleAutoCommitOnSave } from './git.js';

function assertFileTitle(rel: string): void {
  const error = fileTitleError(rel);
  if (error) throw Object.assign(new Error(error), { status: 400 });
}

export async function ensureVault(): Promise<void> {
  const root = await getVaultRoot();
  await fs.mkdir(root, { recursive: true });
}

/** Same planner for initial writes and reviewed candidates; never writes itself. */
export async function prepareNoteSave(rel: string, content: string): Promise<string> {
  if (!/\.(md|markdown)$/i.test(rel)) return content;
  const settings = await getSettings();
  const rules = settings.nativeFeatures[vaultPathKey(settings.vault.path)]?.tags.folderTags;
  if (rules?.enabled) {
    try { return planFolderTags(content, rel, rules).raw; }
    catch (error) { console.warn('[folder tags] source preserved:', rel, error); }
  }
  return content;
}

export async function writeFileText(rel: string, content: string, baseRevision?: string,
  options: { createOnly?: boolean; prepared?: boolean; waitForIndex?: boolean } = {}): Promise<{ revision: string; indexing?: FileUpdateResult }> {
  const { createOnly = false, prepared = false, waitForIndex = false } = options;
  const abs = await resolveInVault(rel);
  const creating = createOnly || (baseRevision === undefined && !await exists(rel));
  if (creating) assertFileTitle(rel);
  // New notes have no existing document session. Apply the same native rules
  // before their initial bytes are written; established sessions prepare saves.
  if (!prepared && /\.(md|markdown)$/i.test(rel) && baseRevision === undefined && creating) {
    content = await prepareNoteSave(rel, content);
  }
  const result = await writeTextFile(abs, content, baseRevision, createOnly);
  const indexed = queueFileUpdate(rel, createOnly ? 'add' : 'change');
  const indexing = waitForIndex ? await indexed : undefined;
  scheduleAutoCommitOnSave();
  return { ...result, ...(indexing && indexing.status !== 'indexed' ? { indexing } : {}) };
}

export async function writeFileBuffer(rel: string, buf: Buffer, createOnly = false): Promise<void> {
  const abs = await resolveInVault(rel);
  if (createOnly || !await exists(rel)) assertFileTitle(rel);
  await writeBinaryFile(abs, buf, createOnly);
  void queueFileUpdate(rel, createOnly ? 'add' : 'change');
}

/** Never replaces an attachment: `name.ext`, then `name 1.ext`, … like Shale's available path. */
export async function createFileBuffer(dir: string, name: string, buf: Buffer): Promise<string> {
  const ext = path.posix.extname(name), stem = name.slice(0, name.length - ext.length);
  for (let index = 0; ; index++) {
    const rel = path.posix.join(dir, index ? `${stem} ${index}${ext}` : name);
    try {
      await writeFileBuffer(rel, buf, true);
      return rel;
    } catch (error) {
      if ((error as { status?: number }).status !== 409) throw error;
    }
  }
}

export async function createFolder(rel: string): Promise<void> {
  const abs = await resolveInVault(rel);
  await fs.mkdir(abs, { recursive: true });
  void queueFileUpdate(rel, 'addDir');
}

/** Path mutations queue with saves of the same paths; sorted keys cannot deadlock. */
async function withPathWrites<T>(paths: string[], work: () => Promise<T>): Promise<T> {
  const keys = [...new Set(paths.map(fileWriteKey))].sort();
  let result!: T;
  const run = (index: number): Promise<void> => index < keys.length
    ? withFileWrite(keys[index], () => run(index + 1))
    : work().then(value => { result = value; });
  await run(0);
  return result;
}

interface RenameOptions {
  baseRevision?: string;
  afterMove?: () => Promise<void>;
  children?: readonly string[];
  createdDirs?: Set<string>;
  deferNotifications?: boolean;
}

async function renameOne(from: string, to: string, options: RenameOptions = {}): Promise<string[]> {
  if (!from || !to) throw Object.assign(new Error('请输入有效的仓库相对路径'), { status: 400 });
  if (to === from) return [];
  if (to.startsWith(`${from}/`)) throw Object.assign(new Error('不能将文件夹移入自身'), { status: 400 });
  const absFrom = await resolveInVault(from);
  const absTo = await resolveInVault(to);
  return withPathWrites([absFrom, absTo], async () => {
    if (await pathExists(absTo) && !await sameVaultFile(from, to))
      throw Object.assign(new Error('目标路径已存在，请选择其他名称'), { status: 409 });
    if ((await fs.stat(absFrom)).isFile() && path.basename(from) !== path.basename(to)) assertFileTitle(to);
    if (options.baseRevision !== undefined && (await readTextFile(absFrom)).revision !== options.baseRevision)
      throw Object.assign(new Error('源笔记已改变，请重新读取并提交重命名'), { status: 409 });
    const targetDir = path.dirname(absTo);
    if (!options.createdDirs?.has(targetDir)) {
      await fs.mkdir(targetDir, { recursive: true });
      options.createdDirs?.add(targetDir);
    }
    const affected = [...new Set([from, ...(options.children ?? indexedFilesUnder(from))])];
    await fs.rename(absFrom, absTo);
    try { await options.afterMove?.(); }
    catch (error) {
      // Keep path locks until the configuration commits or the source is restored.
      if (await pathExists(absFrom) && !await sameVaultFile(to, from))
        throw Object.assign(new Error('配置保存失败且原路径被占用，文件保留在：' + to, { cause: error }), { status: 409 });
      await fs.rename(absTo, absFrom);
      throw error;
    }
    if (!options.deferNotifications) {
      for (const child of affected) {
        void queueFileUpdate(child, 'unlink');
        void queueFileUpdate(to + child.slice(from.length), 'add');
      }
      scheduleAutoCommitOnSave();
    }
    return affected;
  });
}

export async function rename(from: string, to: string, baseRevision?: string, afterMove?: () => Promise<void>): Promise<void> {
  await renameOne(from, to, { baseRevision, afterMove });
}

function collectIndexedChildren(froms: readonly string[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  const wanted = new Set(froms);
  for (const from of froms) result.set(from, []);
  if (!wanted.size) return result;
  for (const indexed of allIndexedFiles()) {
    if (wanted.has(indexed)) result.get(indexed)!.push(indexed);
    let slash = indexed.indexOf('/');
    while (slash !== -1) {
      const prefix = indexed.slice(0, slash);
      if (wanted.has(prefix)) result.get(prefix)!.push(indexed);
      slash = indexed.indexOf('/', slash + 1);
    }
  }
  return result;
}

export async function renameBatch(items: readonly BatchMoveItem[]): Promise<BatchMoveResult> {
  const moved: BatchMoveItem[] = [];
  const failed: BatchMoveFailure[] = [];
  if (!items.length) return { moved, failed };
  const childrenByFrom = collectIndexedChildren(items.map((item) => item.from));
  const createdDirs = new Set<string>();
  const notifications: { from: string; to: string; affected: string[] }[] = [];
  for (const item of items) {
    if (item.from === item.to) continue;
    try {
      const affected = await renameOne(item.from, item.to, {
        children: childrenByFrom.get(item.from) ?? [],
        createdDirs,
        deferNotifications: true,
      });
      moved.push({ from: item.from, to: item.to });
      notifications.push({ from: item.from, to: item.to, affected });
    } catch (error) {
      failed.push({
        from: item.from,
        to: item.to,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  for (const { from, to, affected } of notifications) {
    for (const child of affected) {
      void queueFileUpdate(child, 'unlink');
      void queueFileUpdate(to + child.slice(from.length), 'add');
    }
  }
  if (moved.length) scheduleAutoCommitOnSave();
  return { moved, failed };
}

/**
 * Recursively copy a file or folder to a new location. Returns the vault-relative
 * paths of every file created (so callers can reindex them). Throws if `to` exists.
 */
export async function copy(from: string, to: string): Promise<string[]> {
  const absFrom = await resolveInVault(from);
  const absTo = await resolveInVault(to);
  await withPathWrites([absFrom, absTo], async () => {
    const source = await fs.lstat(absFrom);
    const sourceType = source.isSymbolicLink() ? await fs.stat(absFrom) : source;
    if (sourceType.isFile()) assertFileTitle(to);
    const parent = path.dirname(absTo);
    if (source.isDirectory()) assertOutsideCopySource(absFrom, absTo);
    await fs.mkdir(parent, { recursive: true });
    if (source.isDirectory()) {
      assertOutsideCopySource(await fs.realpath(absFrom), await fs.realpath(parent));
      // Claim the directory before copying children. Recursive cp can merge
      // with an existing directory on older runtimes even with force disabled.
      await createCopyTarget(() => fs.mkdir(absTo), to);
      try {
        for (const name of await fs.readdir(absFrom)) {
          await fs.cp(path.join(absFrom, name), path.join(absTo, name), {
            recursive: true, errorOnExist: true, force: false, mode: constants.COPYFILE_EXCL,
          });
        }
        await fs.chmod(absTo, source.mode);
      } catch (error) {
        // The watcher observes any copied children. Keep the partial result
        // because another writer may have added data under the claimed path.
        void queueFileUpdate(to, 'addDir');
        throw new Error(`复制到 ${to} 时中断，副本目录可能包含部分内容。 ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    } else if (source.isSymbolicLink()) {
      const link = path.resolve(path.dirname(absFrom), await fs.readlink(absFrom));
      await createCopyTarget(() => fs.symlink(link, absTo, sourceType.isDirectory() ? 'dir' : 'file'), to);
    } else if (source.isFile()) {
      await createCopyTarget(() => fs.copyFile(absFrom, absTo, constants.COPYFILE_EXCL), to);
    } else {
      await fs.cp(absFrom, absTo, { errorOnExist: true, force: false, mode: constants.COPYFILE_EXCL });
    }
  });
  const root = await getVaultRoot();
  const out: string[] = [];
  const st = await fs.stat(absTo);
  if (st.isDirectory()) {
    async function walk(dir: string) {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        if (ignoredVaultNames.has(e.name)) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) await walk(abs);
        else if (e.isFile()) out.push(toRel(root, abs));
      }
    }
    await walk(absTo);
  } else {
    out.push(toRel(root, absTo));
  }
  for (const file of out) void queueFileUpdate(file, 'add');
  void queueFileUpdate(to, 'add');
  scheduleAutoCommitOnSave();
  return out;
}

function assertOutsideCopySource(source: string, destination: string): void {
  const relative = path.relative(source, destination);
  if (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
    throw Object.assign(new Error('无法将文件夹复制至其自身'), { status: 400 });
}

async function createCopyTarget(create: () => Promise<void>, to: string): Promise<void> {
  try {
    await create();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw Object.assign(new Error(`副本目标已存在：${to}`), { status: 409, code: 'COPY_TARGET_EXISTS' });
    throw error;
  }
}

/** Permanently delete a file or folder (no trash). */
export async function remove(rel: string): Promise<void> {
  const root = await getVaultRoot();
  const abs = await resolveInVault(rel);
  if (abs === root) throw Object.assign(new Error('Cannot delete the vault root directory'), { status: 400 });
  const children = indexedFilesUnder(rel);
  await withPathWrites([abs], () => fs.rm(abs, { recursive: true, force: true }));
  for (const child of new Set([rel, ...children])) void queueFileUpdate(child, 'unlink');
  scheduleAutoCommitOnSave();
}

/** Move a path into the vault trash folder, preserving relative layout. */
export async function trash(rel: string): Promise<string> {
  const root = await getVaultRoot();
  const absFrom = await resolveInVault(rel);
  if (absFrom === root) throw Object.assign(new Error('Cannot trash the vault root directory'), { status: 400 });
  const trashRoot = await getTrashRoot();
  const dest = path.join(trashRoot, rel);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  // avoid collision
  let finalDest = dest;
  if (await pathExists(finalDest)) {
    const ext = path.extname(dest);
    finalDest = `${dest.slice(0, dest.length - ext.length)}.${Date.now()}${ext}`;
  }
  const children = indexedFilesUnder(rel);
  await withPathWrites([absFrom, finalDest], () => fs.rename(absFrom, finalDest));
  for (const child of new Set([rel, ...children])) void queueFileUpdate(child, 'unlink');
  scheduleAutoCommitOnSave();
  return toRel(root, finalDest);
}

async function pathExists(abs: string): Promise<boolean> {
  try {
    await fs.access(abs);
    return true;
  } catch {
    return false;
  }
}

/** ---- Trash (FR-1) -------------------------------------------------------- */

export interface TrashItem {
  name: string; // basename
  path: string; // vault-relative, including the trash prefix, e.g. ".trash/folder/note.md"
  original: string; // where it restores to, e.g. "folder/note.md"
  ext: string;
  size: number;
  mtime: number; // deletion time (file mtime when it landed in trash)
}

async function getTrashRoot(): Promise<string> {
  const s = await getSettings();
  const root = await getVaultRoot();
  const trashDir = await resolveInVault(s.vault.trash || '.trash');
  if (trashDir === root) throw Object.assign(new Error('Trash directory cannot be the vault root'), { status: 400 });
  return trashDir;
}

/** Confirm `abs` lives inside the trash folder; return its trash-relative path. */
function assertInTrash(abs: string, trashRoot: string): string {
  const rel = path.relative(trashRoot, abs);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw Object.assign(new Error('Not a trash item'), { status: 400 });
  }
  return rel;
}

/** Remove now-empty directories upward from `dir`, stopping at (and keeping) `stopAt`. */
async function pruneEmptyDirs(dir: string, stopAt: string): Promise<void> {
  let cur = path.resolve(dir);
  const root = path.resolve(stopAt);
  while (cur !== root && cur.startsWith(root + path.sep)) {
    try {
      const remaining = await fs.readdir(cur);
      if (remaining.length > 0) break;
      await fs.rmdir(cur);
    } catch {
      break;
    }
    cur = path.dirname(cur);
  }
}

/** List every file currently in the trash, newest deletion first. */
export async function listTrash(): Promise<TrashItem[]> {
  const root = await getVaultRoot();
  const trashRoot = await getTrashRoot();
  const out: TrashItem[] = [];
  async function walk(dir: string) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return; // trash folder doesn't exist yet
    }
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(abs);
      } else if (e.isFile()) {
        const st = await fs.stat(abs).catch(() => null);
        out.push({
          name: e.name,
          path: toRel(root, abs),
          original: path.relative(trashRoot, abs).split(path.sep).join('/'),
          ext: path.extname(e.name).toLowerCase(),
          size: st?.size ?? 0,
          mtime: st ? st.mtimeMs : 0,
        });
      }
    }
  }
  await walk(trashRoot);
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
}

/** Move a trashed item back to its original location. Returns the restored rel path. */
export async function restoreFromTrash(trashRel: string): Promise<string> {
  const trashRoot = await getTrashRoot();
  const absFrom = await resolveInVault(trashRel);
  const relInTrash = assertInTrash(absFrom, trashRoot);
  let destRel = relInTrash.split(path.sep).join('/');
  let absTo = await resolveInVault(destRel);
  // Don't clobber a file that was recreated at the same path after deletion.
  if (await pathExists(absTo)) {
    const ext = path.extname(destRel);
    destRel = `${destRel.slice(0, destRel.length - ext.length)}.restored-${Date.now()}${ext}`;
    absTo = await resolveInVault(destRel);
  }
  await fs.mkdir(path.dirname(absTo), { recursive: true });
  await withPathWrites([absFrom, absTo], () => fs.rename(absFrom, absTo));
  void queueFileUpdate(destRel, 'add');
  await pruneEmptyDirs(path.dirname(absFrom), trashRoot);
  scheduleAutoCommitOnSave();
  return destRel;
}

/** Permanently delete a single trashed item. */
export async function deleteFromTrash(trashRel: string): Promise<void> {
  const trashRoot = await getTrashRoot();
  const abs = await resolveInVault(trashRel);
  assertInTrash(abs, trashRoot);
  await fs.rm(abs, { recursive: true, force: true });
  await pruneEmptyDirs(path.dirname(abs), trashRoot);
}

/** Permanently delete everything in the trash. */
export async function emptyTrash(): Promise<void> {
  const trashRoot = await getTrashRoot();
  let entries;
  try {
    entries = await fs.readdir(trashRoot);
  } catch {
    return; // nothing to empty
  }
  for (const name of entries) {
    await fs.rm(path.join(trashRoot, name), { recursive: true, force: true });
  }
}
