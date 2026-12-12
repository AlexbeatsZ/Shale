import { createReadStream, promises as fs, type Stats } from 'node:fs';
import path from 'node:path';
import type { SimpleGit } from 'simple-git';
import { FILE_SYNC_CONFIGURATION_PATH } from './fileSyncPreferences.js';
import { GIT_CONFIGURATION_PATH } from './gitPreferences.js';

// These exact device-generated layouts also have specific Git conflict handling.
export const GENERATED_WORKSPACE_FILES = new Set(['.shale/workspace.json', '.shale/workspace-mobile.json']);
const CONNECTION_FILES = [GIT_CONFIGURATION_PATH, FILE_SYNC_CONFIGURATION_PATH];
const CLONE_LOCAL_FILES = new Set([...CONNECTION_FILES, ...GENERATED_WORKSPACE_FILES]);

export const cloneConflict = (message: string) => Object.assign(new Error(message), { status: 409 });
const sameEntry = (one: Stats, two: Stats) => one.dev === two.dev && one.ino === two.ino && one.mode === two.mode;
const sameFile = (one: Stats, two: Stats) => sameEntry(one, two) && one.size === two.size &&
  one.mtimeMs === two.mtimeMs && one.ctimeMs === two.ctimeMs;

export async function inspectCloneTarget(root: string): Promise<Map<string, Stats>> {
  const directory = await fs.lstat(root);
  if (!directory.isDirectory()) throw cloneConflict('只能克隆到实际的 Vault 目录');
  const entries = new Map([['', directory]]);
  for (const entry of await fs.readdir(root)) {
    const shale = path.join(root, entry);
    const stat = await fs.lstat(shale);
    if (entry !== '.shale' || !stat.isDirectory()) throw cloneConflict(`Vault 已有文件或目录，无法克隆：${entry}`);
    entries.set(entry, stat);
    for (const name of await fs.readdir(shale)) {
      const relative = `${entry}/${name}`;
      const file = await fs.lstat(path.join(shale, name));
      if (!CLONE_LOCAL_FILES.has(relative) || !file.isFile()) {
        throw cloneConflict(`Vault 已有文件或目录，无法克隆：${relative}`);
      }
      entries.set(relative, file);
    }
  }
  return entries;
}

export function sameCloneTarget(original: Map<string, Stats>, current: Map<string, Stats>): boolean {
  return original.size === current.size && [...current].every(([relative, entry]) => {
    const before = original.get(relative);
    return before && (entry.isDirectory() ? sameEntry(before, entry) : sameFile(before, entry));
  });
}

type CloneEntry = { relative: string; directory: boolean };

export async function checkoutEntries(client: SimpleGit, target: Map<string, Stats>): Promise<CloneEntry[]> {
  // Inspect Git's tree as well as the checkout. A case-folding filesystem can hide a tree entry.
  const listing = await client.raw(['ls-tree', '-r', '-t', '--full-tree', '-z', 'HEAD']);
  const paths = new Set<string>();
  const result: CloneEntry[] = [];
  for (const line of listing.split('\0').filter(Boolean)) {
    const tab = line.indexOf('\t');
    const mode = line.slice(0, tab).split(' ')[0];
    const relative = line.slice(tab + 1);
    const segments = relative.split('/');
    const key = relative.normalize('NFC').toLowerCase();
    if (tab < 0 || paths.has(key) || segments.some(part => !part || part === '.' || part === '..' ||
        part.toLowerCase() === '.git' || /[\\:\u0000-\u001f\ufffd]/u.test(part) || /[. ]$/.test(part))) {
      throw cloneConflict(`Git 仓库含有不安全或重名的路径：${relative}`);
    }
    paths.add(key);
    const directory = mode === '040000';
    if (!directory && mode !== '100644' && mode !== '100755') {
      throw cloneConflict(`Git 仓库含有无法安全克隆的链接或子模块：${relative}`);
    }
    if (CONNECTION_FILES.some(file => key === file || key.startsWith(`${file}/`))) {
      throw cloneConflict(`Git 仓库跟踪了连接配置，无法克隆：${relative}`);
    }
    if (key === '.shale' && (relative !== key || !directory) ||
        CLONE_LOCAL_FILES.has(key) && (relative !== key || directory)) {
      throw cloneConflict(`Git 仓库的路径与 Vault 配置冲突：${relative}`);
    }
    if (!target.has(relative)) result.push({ relative, directory });
  }
  return result;
}

export async function cloneMetadata(checkout: string): Promise<CloneEntry[]> {
  const result: CloneEntry[] = [];
  const walk = async (relative: string): Promise<void> => {
    const absolute = path.join(checkout, relative);
    const stat = await fs.lstat(absolute);
    if (!stat.isFile() && !stat.isDirectory()) throw cloneConflict(`Git 元数据含有无法安全克隆的路径：${relative}`);
    result.push({ relative, directory: stat.isDirectory() });
    if (stat.isDirectory()) for (const name of await fs.readdir(absolute)) await walk(`${relative}/${name}`);
  };
  await walk('.git');
  // Git recognizes the working tree only after the rest of its metadata is present.
  const head = result.findIndex(entry => entry.relative === '.git/HEAD');
  if (head < 0) throw cloneConflict('Git 克隆缺少 HEAD');
  result.push(...result.splice(head, 1));
  return result;
}

export async function publishClone(root: string, checkout: string, target: Map<string, Stats>, entries: CloneEntry[]): Promise<void> {
  const created = new Map<string, Stats>();
  const requireDirectory = async (relative: string): Promise<void> => {
    const expected = created.get(relative) ?? target.get(relative);
    const current = await fs.lstat(path.join(root, relative));
    if (!expected || !current.isDirectory() || !sameEntry(expected, current)) {
      throw cloneConflict(`克隆期间 Vault 目录已修改：${relative || '.'}`);
    }
  };
  const requireParents = async (relative: string): Promise<void> => {
    const ancestors = relative.split('/').slice(0, -1);
    await requireDirectory('');
    for (let i = 0; i < ancestors.length; i++) await requireDirectory(ancestors.slice(0, i + 1).join('/'));
  };
  try {
    for (const { relative, directory } of entries) {
      const source = path.join(checkout, relative);
      const destination = path.join(root, relative);
      const stat = await fs.lstat(source);
      if (directory ? !stat.isDirectory() : !stat.isFile()) throw cloneConflict(`克隆的 Git 路径类型不匹配：${relative}`);
      await requireParents(relative);
      if (directory) {
        await fs.mkdir(destination);
        created.set(relative, await fs.lstat(destination));
      } else {
        // An exclusive open provides the new inode even on filesystems without hard links.
        const handle = await fs.open(destination, 'wx', stat.mode & 0o777);
        try {
          created.set(relative, await handle.stat());
          await fs.writeFile(handle, createReadStream(source));
        } finally {
          try { created.set(relative, await handle.stat()); }
          finally { await handle.close(); }
        }
      }
    }
  } catch (error) {
    // Remove only entries that still belong to this attempt. Keep any concurrent edits or additions.
    for (const [relative, before] of [...created].reverse()) {
      const destination = path.join(root, relative);
      await (async () => {
        await requireParents(relative);
        const now = await fs.lstat(destination);
        if (before.isDirectory()) {
          if (sameEntry(before, now)) await fs.rmdir(destination);
        } else if (sameFile(before, now)) await fs.unlink(destination);
      })().catch(() => {});
    }
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw cloneConflict('克隆期间 Vault 出现了同名文件或目录，已有内容已保留');
    }
    throw error;
  }
}
