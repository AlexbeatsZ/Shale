import { request } from '../api';
import { useStore } from '../store';
import { workspaceMaintenanceBlockers } from '../vaultMaintenance';
import type { CleanupPreview, CleanupResult } from './types';

let running = false;

/** Native shortcut/command: no dialog, only unused images, reversible trash. */
export async function cleanUnusedImages(): Promise<void> {
  const notify = useStore.getState().notify;
  if (running) { notify('图片清理已在进行中'); return; }
  const blockers = workspaceMaintenanceBlockers();
  if (blockers.length) { notify('未清理：' + blockers.join('；'), 7000); return; }
  running = true;
  notify('正在检查未引用图片…', 0);
  try {
    // Complete source scan first; the server rechecks under an exclusive Vault
    // lease before moving any image, using its existing recoverable trash.
    const preview = await request<CleanupPreview>('/api/attachments/scan', {
      method: 'POST', body: JSON.stringify({}),
    });
    if (!preview.canExecute) throw new Error('引用扫描不完整：' +
      preview.issues.filter(item => item.blocking).map(item => item.message).slice(0, 3).join('；'));
    if (!preview.candidates.length) { notify('没有发现未引用图片'); return; }
    const result = await request<CleanupResult>('/api/attachments/execute', {
      method: 'POST',
      body: JSON.stringify({ token: preview.token, paths: preview.candidates.map(item => item.path), confirm: true }),
    });
    await useStore.getState().loadTree();
    if (result.failed.length || result.stopped) {
      notify(`已移入回收站 ${result.moved.length} 张图片；清理中断：${result.failed[0]?.message ?? result.stopped}`, 10000);
    } else {
      notify(`已将 ${result.moved.length} 张未引用图片移入回收站，可随时恢复`, 7000);
    }
  } catch (error) {
    notify('图片清理失败或状态未知：' + String(error) + '；请检查回收站后重试', 10000);
  } finally {
    running = false;
  }
}

export const attachmentCleanupCommands = [{
  id: 'attachments:cleanup',
  title: '清理没有被引用的图片',
  hotkeyScope: 'workspace' as const,
  run: cleanUnusedImages,
}];
