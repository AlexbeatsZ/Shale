import { api, ApiError } from './api';
import { useStore } from './store';
import { confirmAction } from './shale/ui';
import { findNode } from './tree';

export function parentDir(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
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
