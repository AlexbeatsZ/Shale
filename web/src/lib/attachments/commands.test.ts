import { beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  notify: vi.fn(), loadTree: vi.fn(async () => {}), request: vi.fn(),
  blockers: [] as string[],
}));
vi.mock('../api', () => ({ request: mock.request }));
vi.mock('../store', () => ({ useStore: { getState: () => ({ notify: mock.notify, loadTree: mock.loadTree }) } }));
vi.mock('../vaultMaintenance', () => ({ workspaceMaintenanceBlockers: () => mock.blockers }));

import { attachmentCleanupCommands, cleanUnusedImages } from './commands';

beforeEach(() => {
  mock.request.mockReset(); mock.notify.mockClear(); mock.loadTree.mockClear(); mock.blockers = [];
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
  expect(mock.notify.mock.lastCall?.[0]).toContain('1 张');
});

it('incomplete scans never request deletion', async () => {
  mock.request.mockResolvedValueOnce({ token: '', candidates: [{ path: 'unused.png' }], canExecute: false,
    issues: [{ blocking: true, message: '引用无法确认' }] });
  await cleanUnusedImages();
  expect(mock.request).toHaveBeenCalledOnce();
  expect(mock.notify.mock.lastCall?.[0]).toContain('引用无法确认');
});

it('unsaved document blockers cancel cleanup before any request', async () => {
  mock.blockers = ['有未保存文件'];
  await cleanUnusedImages();
  expect(mock.request).not.toHaveBeenCalled();
});
