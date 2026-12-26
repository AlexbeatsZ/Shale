import { api, ApiError } from './api';
import { useStore } from './store';
import { confirmAction } from './shale/ui';
import { findNode, pruneDescendants } from './tree';
import { formatUserError } from './userError';

export const ARCHIVE_FOLDER_NAME = '99 归档';

export function parentDir(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Move target inside a sibling `99 归档` folder, or null if already archived / is the archive folder itself. */
export function archiveTargetPath(path: string): string | null {
  if (!path) return null;
  const dir = parentDir(path);
  const name = baseName(path);
  if (!name || name === ARCHIVE_FOLDER_NAME) return null;
  if (dir === ARCHIVE_FOLDER_NAME || dir.endsWith(`/${ARCHIVE_FOLDER_NAME}`)) return null;
  return dir ? `${dir}/${ARCHIVE_FOLDER_NAME}/${name}` : `${ARCHIVE_FOLDER_NAME}/${name}`;
}

export function isPinnedPath(path: string): boolean {
  return baseName(path).startsWith('_');
}

/** Toggle a leading `_` on the entry basename to pin/unpin it at the top of name-sorted lists. */
export function togglePinnedPath(path: string): string {
  const dir = parentDir(path);
  const name = baseName(path);
  if (!name) throw new Error('请输入有效的仓库相对路径');
  const nextName = name.startsWith('_') ? name.slice(1) : `_${name}`;
  if (!nextName || nextName.startsWith('.')) throw new Error('取消置顶后文件名无效');
  return dir ? `${dir}/${nextName}` : nextName;
}

/** Existing copy/paste naming for a single child, independent of its parent path. */
function uniqueChildName(taken: ReadonlySet<string>, base: string, folder: boolean): string {
  if (!taken.has(base.toLowerCase())) return base;
  const dot = folder ? -1 : base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  let name = `${stem} copy${ext}`;
  for (let i = 1; taken.has(name.toLowerCase()); i++) name = `${stem} copy ${i}${ext}`;
  return name;
}

/** Copy the saved bytes of a file or the contents of a folder through the Vault. */
export async function copyWorkspaceFile(path: string, targetDir = parentDir(path)): Promise<void> {
  const { tree, loadTree } = useStore.getState();
  const source = findNode(tree, path);
  const folder = targetDir ? findNode(tree, targetDir) : tree;
  const taken = new Set((folder?.children ?? []).map(child => child.name.toLowerCase()));
  const base = path.slice(path.lastIndexOf('/') + 1);
  if (targetDir === parentDir(path)) taken.add(base.toLowerCase());

  // Another copy may have claimed the name since the tree was read.
  for (let attempt = 0; ; attempt++) {
    const name = uniqueChildName(taken, base, source?.type === 'folder');
    const to = targetDir ? `${targetDir}/${name}` : name;
    try {
      await api.copy(path, to);
      break;
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'COPY_TARGET_EXISTS' || attempt >= 9) throw error;
      taken.add(name.toLowerCase());
    }
  }
  await loadTree();
}

export async function duplicateWorkspaceFile(path: string): Promise<void> {
  const { notify } = useStore.getState();
  try {
    await copyWorkspaceFile(path);
    notify('已创建副本');
  } catch (error) {
    notify(`${path}：创建副本失败。 ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Single-file deletion is identical in the tree, tab menu and command palette. */
export async function deleteWorkspaceFile(path: string): Promise<void> {
  if (!await confirmAction(`删除 "${path.split('/').at(-1)}"？`, { confirmText: '删除', warning: true })) return;
  const state = useStore.getState(), result = await state.removePath(path);
  state.notify(result.deleted ? '已永久删除' : '已移至回收站');
}

export async function archiveWorkspacePaths(paths: readonly string[]): Promise<void> {
  const { movePaths, setSelected, notify } = useStore.getState();
  const items: { from: string; to: string }[] = [];
  for (const from of pruneDescendants([...paths])) {
    const to = archiveTargetPath(from);
    if (to) items.push({ from, to });
  }
  if (!items.length) {
    setSelected([]);
    notify(`已在「${ARCHIVE_FOLDER_NAME}」中`);
    return;
  }
  try {
    const { moved, failed } = await movePaths(items);
    setSelected([]);
    if (failed.length) {
      const first = failed[0];
      const reason = formatUserError(first.error, '归档失败');
      notify(moved.length
        ? `已归档 ${moved.length} 项至 ${ARCHIVE_FOLDER_NAME}，${failed.length} 项失败：${first.from}（${reason}）`
        : failed.length === 1 ? reason : `${failed.length} 项归档失败：${first.from}（${reason}）`);
    } else if (moved.length) {
      notify(moved.length > 1 ? `已归档 ${moved.length} 项至 ${ARCHIVE_FOLDER_NAME}` : `已归档至 ${ARCHIVE_FOLDER_NAME}`);
    }
  } catch (error) {
    notify(formatUserError(error, '归档失败'));
  }
}

export async function archiveWorkspaceFile(path: string): Promise<void> {
  await archiveWorkspacePaths([path]);
}

export async function togglePinWorkspaceFile(path: string): Promise<void> {
  const { renamePath, notify } = useStore.getState();
  const pinned = isPinnedPath(path);
  try {
    const to = togglePinnedPath(path);
    await renamePath(path, to);
    notify(pinned ? '已取消置顶' : '已置顶');
  } catch (error) {
    notify(formatUserError(error, pinned ? '取消置顶失败' : '置顶失败'));
  }
}
