import { randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { validPath } from '../../sync-server/protocol.mjs';

export type Workspace = { root: string; pageId: string };
export function workspacePaths({ root, pageId }: Workspace) {
  if (!/^[a-f0-9-]{36}$/i.test(pageId)) throw Error('无效的对话标识。');
  const base = path.join(root, '.shale-agent');
  return { base, work: path.join(base, 'work.tmp', pageId), outputs: path.join(base, 'outputs', pageId) };
}

// Check one component at a time, including when two windows initialize together.
async function directory(dir: string) {
  await fs.mkdir(dir, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
  const stat = await fs.lstat(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink() || path.relative(dir, await fs.realpath(dir)))
    throw Error('生成目录必须位于当前仓库内，不能使用链接。');
}

export async function prepareFolder(ctx: Workspace, kind: 'work' | 'outputs') {
  const paths = workspacePaths(ctx);
  await directory(paths.base);
  const parent = path.dirname(paths[kind]);
  await directory(parent);
  if (kind === 'work') {
    // Native sync excludes *.tmp trees. Git must also ignore this entire local
    // tree, including the ignore file, without changing the vault's own rules.
    const ignore = path.join(parent, '.gitignore');
    try { await fs.writeFile(ignore, '*\n', { flag: 'wx', mode: 0o600 }); }
    catch (error: any) {
      if (error.code !== 'EEXIST') throw error;
      const s = await fs.lstat(ignore);
      if (!s.isFile() || s.nlink !== 1 || s.size > 64 * 1024)
        throw Error('本机工作目录的 Git 排除规则必须是普通文件。');
    }
  }
  await directory(paths[kind]);
  return paths[kind];
}

export type Artifact = { name: string; content?: string; source?: string };
export async function saveArtifact(ctx: Workspace, data: Artifact, signal: AbortSignal) {
  const { name, source, content } = data;
  if (!validPath(name) || name.includes('/') || name.startsWith('.') || Buffer.byteLength(name) > 180)
    throw Error('请输入可跨设备同步的单个文件名，包含扩展名。');
  if ((source === undefined) === (content === undefined)) throw Error('请仅提供 content 或 source 其中一个。');
  signal.throwIfAborted();
  const paths = workspacePaths(ctx);
  const work = await prepareFolder(ctx, 'work');
  const id = randomUUID();
  // Only the complete copy is published. Unique names keep concurrent devices
  // and subsequent revisions from overwriting each other's results.
  const temp = path.join(work, '.tmp-' + id);
  const ext = path.extname(name);
  const target = path.join(await prepareFolder(ctx, 'outputs'), path.basename(name, ext) + '-' + id.slice(0, 12) + ext);
  try {
    if (source !== undefined) {
      const requested = source.startsWith('@outputs/') ? path.resolve(await prepareFolder(ctx, 'outputs'), source.slice('@outputs/'.length)) :
        source.startsWith('@work/') ? path.resolve(work, source.slice('@work/'.length)) : path.resolve(work, source);
      const roots = [work, paths.outputs];
      const from = requested;
      if (!roots.some(root => { const rel = path.relative(root, from); return rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel); }))
        throw Error('只能发布已选的本次对话工作目录或成品目录文件。');
      const stat = await fs.lstat(from);
      if (!stat.isFile() || stat.nlink !== 1) throw Error('只能发布普通文件。');
      await fs.copyFile(from, temp, constants.COPYFILE_EXCL);
      const after = await fs.lstat(from);
      if (after.ino !== stat.ino || after.ctimeMs !== stat.ctimeMs || after.size !== stat.size)
        throw Error('文件仍在变化，请等待生成完毕。');
    } else await fs.writeFile(temp, content!, { mode: 0o600, flag: 'wx' });
    signal.throwIfAborted();
    await fs.link(temp, target);
    return { path: path.relative(ctx.root, target).split(path.sep).join('/'), written: true };
  } finally { await fs.rm(temp, { force: true }); }
}
