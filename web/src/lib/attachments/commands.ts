import { ApiError, request } from '../api';
import { useStore } from '../store';
import { workspaceMaintenanceBlockers } from '../vaultMaintenance';
import type { CleanupPreview, CleanupResult } from './types';

let running = false;
const WRITES_PENDING = '仍有写入请求未完成';
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Blocking scan issues grouped by message, so one repeated cause is shown once with its count and a sample path. */
function describeBlocking(issues: CleanupPreview['issues']): string {
  const groups = new Map<string, { count: number; path: string }>();
  for (const item of issues.filter(entry => entry.blocking)) {
    const group = groups.get(item.message);
    if (group) group.count++; else groups.set(item.message, { count: 1, path: item.path });
  }
  return [...groups].slice(0, 3).map(([message, group]) =>
    `${message}${group.count > 1 ? `（共 ${group.count} 处）` : ''}${group.path ? '：' + group.path : ''}`).join('；');
}

/** Native shortcut/command: unused images and HTML, reversible trash. */
export async function cleanUnusedImages(): Promise<void> {
  const notify = useStore.getState().notify;
  if (running) { notify('附件清理已在进行中'); return; }
  running = true;
  let executing = false;
  let result: CleanupResult | undefined;
  try {
    // An autosave or workspace write that is merely in flight settles within moments; only wait for that cause.
    let blockers = workspaceMaintenanceBlockers();
    for (let attempt = 0; attempt < 8 && blockers.length && blockers.every(item => item === WRITES_PENDING); attempt++) {
      await wait(500); blockers = workspaceMaintenanceBlockers();
    }
    if (blockers.length) { notify('未清理：' + blockers.join('；'), 7000); return; }
    notify('正在检查未引用的图片和 HTML…', 0);
    // Complete source scan first; the server rechecks under an exclusive Vault
    // lease before moving any image, using its existing recoverable trash.
    let preview: CleanupPreview;
    for (let attempt = 0; ; attempt++) {
      preview = await request<CleanupPreview>('/api/attachments/scan', { method: 'POST', body: JSON.stringify({}) });
      // The server asks this window for in-flight writes at scan time; a write that started meanwhile is transient.
      const blocking = preview.issues.filter(item => item.blocking);
      const transient = blocking.length > 0 && blocking.every(item => item.code === 'workspace' && item.message === WRITES_PENDING);
      if (preview.canExecute || !transient || attempt >= 6) break;
      await wait(1000);
    }
    if (!preview.canExecute) { notify('未清理：引用扫描不完整：' + describeBlocking(preview.issues), 10000); return; }
    if (!preview.candidates.length) { notify('没有发现未引用的图片或 HTML'); return; }
    executing = true;
    result = await request<CleanupResult>('/api/attachments/execute', {
      method: 'POST',
      body: JSON.stringify({ token: preview.token, paths: preview.candidates.map(item => item.path), confirm: true }),
    });
    await useStore.getState().loadTree();
    if (result.failed.length || result.stopped) {
      notify(`已移入回收站 ${result.moved.length} 个附件；清理中断：${result.failed[0]?.message ?? result.stopped}`, 10000);
    } else {
      notify(`已将 ${result.moved.length} 个未引用附件移入回收站，可随时恢复`, 7000);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (result) notify(`已移入回收站 ${result.moved.length} 个附件；${result.failed.length || result.stopped ? '清理已中断；' : ''}刷新文件列表失败：${message}`, 10000);
    else if (!executing || error instanceof ApiError && error.code === 'CLEANUP_NOT_STARTED')
      notify('未清理：' + message, 10000);
    else notify('附件清理状态未知：' + message + '；请检查回收站后重试', 10000);
  } finally {
    running = false;
  }
}

export const attachmentCleanupCommands = [{
  id: 'attachments:cleanup',
  title: '清理没有被引用的图片和 HTML',
  hotkeyScope: 'workspace' as const,
  run: cleanUnusedImages,
}];
