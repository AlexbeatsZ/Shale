import { beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  notify: vi.fn(), loadTree: vi.fn(async () => {}), request: vi.fn(),
  blockers: [] as string[],
}));
vi.mock('../api', async importOriginal => ({ ...await importOriginal<typeof import('../api')>(), request: mock.request }));
vi.mock('../store', () => ({ useStore: { getState: () => ({ notify: mock.notify, loadTree: mock.loadTree }) } }));
vi.mock('../vaultMaintenance', () => ({ workspaceMaintenanceBlockers: () => mock.blockers }));

import { attachmentCleanupCommands, cleanUnusedImages } from './commands';
import { ApiError } from '../api';

beforeEach(() => {
  mock.request.mockReset(); mock.notify.mockClear(); mock.loadTree.mockReset().mockResolvedValue(undefined); mock.blockers = [];
});

it('the existing shortcut invokes scan and execute without any modal or exclusion settings', async () => {
  mock.request.mockResolvedValueOnce({
    token: 'ticket', candidates: [{ path: 'unused.png' }], canExecute: true, issues: [],
  }).mockResolvedValueOnce({ moved: [{ path: 'unused.png', trashPath: '.trash/unused.png' }], failed: [], stopped: null });
  expect(attachmentCleanupCommands[0].id).toBe('attachments:cleanup');
  expect(attachmentCleanupCommands[0].title).toContain('图片');
  await cleanUnusedImages();
  expect(mock.request).toHaveBeenCalledTimes(2);
  expect(mock.request).toHaveBeenNthCalledWith(1, '/api/attachments/scan', { method: 'POST', body: '{}' });
  expect(mock.request).toHaveBeenNthCalledWith(2, '/api/attachments/execute', {
    method: 'POST', body: JSON.stringify({ token: 'ticket', paths: ['unused.png'], confirm: true }),
  });
  expect(mock.loadTree).toHaveBeenCalledOnce();
  expect(mock.notify.mock.lastCall?.[0]).toContain('1 个');
});

it('a write that is merely in flight is waited out, then the scan retried, instead of failing the cleanup', async () => {
  vi.useFakeTimers();
  try {
    mock.blockers = ['仍有写入请求未完成'];
    mock.request.mockResolvedValueOnce({ token: '', candidates: [], canExecute: false,
      issues: [{ blocking: true, code: 'workspace', path: '', message: '仍有写入请求未完成' }] })
      .mockResolvedValueOnce({ token: 't', candidates: [], canExecute: true, issues: [] });
    const done = cleanUnusedImages();
    await vi.advanceTimersByTimeAsync(500);
    mock.blockers = [];
    await vi.advanceTimersByTimeAsync(1500);
    await done;
    expect(mock.request).toHaveBeenCalledTimes(2);
    expect(mock.notify.mock.lastCall?.[0]).toContain('没有发现');
  } finally { vi.useRealTimers(); }
});

it('repeated blocking causes are reported once with their count and a sample path', async () => {
  mock.request.mockResolvedValueOnce({ token: '', candidates: [], canExecute: false, issues: [
    ...Array.from({ length: 28 }, (_, index) => ({ blocking: true, code: 'membership', path: `d${index}/.virtual-document.json`, message: '文件尚未进入目录索引' })),
    { blocking: true, code: 'dynamic-reference', path: 'a.md', message: '存在动态脚本' },
  ] });
  await cleanUnusedImages();
  const message = mock.notify.mock.lastCall?.[0] as string;
  expect(message).toContain('文件尚未进入目录索引（共 28 处）：d0/.virtual-document.json');
  expect(message).toContain('存在动态脚本：a.md');
});

it('incomplete scans never request deletion', async () => {
  mock.request.mockResolvedValueOnce({ token: '', candidates: [{ path: 'unused.png' }], canExecute: false,
    issues: [{ blocking: true, code: "x", path: "", message: "引用无法确认" }] });
  await cleanUnusedImages();
  expect(mock.request).toHaveBeenCalledOnce();
  expect(mock.notify.mock.lastCall?.[0]).toContain('引用无法确认');
  expect(mock.notify.mock.lastCall?.[0]).toMatch(/^未清理：/);
  expect(mock.notify.mock.lastCall?.[0]).not.toMatch(/状态未知|检查回收站/);
});

it('unsaved document blockers cancel cleanup before any request', async () => {
  mock.blockers = ['有未保存文件'];
  await cleanUnusedImages();
  expect(mock.request).not.toHaveBeenCalled();
});

it('reports a scan transport failure as no cleanup, and only an execute transport failure as unknown', async () => {
  mock.request.mockRejectedValueOnce(new TypeError('network lost'));
  await cleanUnusedImages();
  expect(mock.notify.mock.lastCall?.[0]).toBe('未清理：network lost');
  mock.request.mockResolvedValueOnce({ token: 't', candidates: [{ path: 'a.png' }], canExecute: true, issues: [] })
    .mockRejectedValueOnce(new TypeError('network lost'));
  await cleanUnusedImages();
  expect(mock.notify.mock.lastCall?.[0]).toContain('附件清理状态未知');
  expect(mock.notify.mock.lastCall?.[0]).toContain('检查回收站');
});

it('uses the server certification when execute was refused before any move', async () => {
  mock.request.mockResolvedValueOnce({ token: 't', candidates: [{ path: 'a.png' }], canExecute: true, issues: [] })
    .mockRejectedValueOnce(new ApiError('引用已变化', 409, 'CLEANUP_NOT_STARTED'));
  await cleanUnusedImages();
  expect(mock.notify.mock.lastCall?.[0]).toBe('未清理：引用已变化');
});

it('preserves the known result if refreshing the file tree fails', async () => {
  mock.request.mockResolvedValueOnce({ token: 't', candidates: [{ path: 'a.png' }], canExecute: true, issues: [] })
    .mockResolvedValueOnce({ moved: [{ path: 'a.png', trashPath: '.trash/a.png' }], failed: [], stopped: null });
  mock.loadTree.mockRejectedValueOnce(new Error('tree disconnected'));
  await cleanUnusedImages();
  expect(mock.notify.mock.lastCall?.[0]).toContain('已移入回收站 1 个附件');
  expect(mock.notify.mock.lastCall?.[0]).not.toContain('状态未知');
});

it('claims the running guard before waiting for an autosave', async () => {
  vi.useFakeTimers();
  try {
    mock.blockers = ['仍有写入请求未完成'];
    const pending = cleanUnusedImages();
    await cleanUnusedImages();
    expect(mock.notify.mock.lastCall?.[0]).toBe('附件清理已在进行中');
    mock.blockers = [];
    mock.request.mockResolvedValueOnce({ token: 't', candidates: [], canExecute: true, issues: [] });
    await vi.advanceTimersByTimeAsync(500); await pending;
    expect(mock.request).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});
