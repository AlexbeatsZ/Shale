import { useStore } from './store';
import { confirmAction } from './shale/ui';

/** Single-file deletion is identical in the tree, tab menu and command palette. */
export async function deleteWorkspaceFile(path: string): Promise<void> {
  if (!await confirmAction(`删除 "${path.split('/').at(-1)}"？`, { confirmText: '删除', warning: true })) return;
  const state = useStore.getState(), result = await state.removePath(path);
  state.notify(result.deleted ? '已永久删除' : '已移至回收站');
}
