import { test, expect } from './test';

test.beforeEach(async ({ page }) => {
  const connection = {
    preferences: { enabled: false, endpoints: ['http://192.168.1.10:18744/shale-sync/v1/', 'https://example.com/shale-sync/v1/'], token: '••••••••', intervalSec: 15 },
    status: { enabled: false, endpoints: [], hasToken: true, activeEndpoint: null as string | null, phase: 'disabled', message: '', lastSuccess: null,
      conflictDirectory: null as string | null, conflictBranches: [] as string[], conflictCount: 0,
      recentResolutions: [] as { at: string; path: string; kind: string }[] },
  };
  const requests: { path: string; body: any }[] = [];
  await page.route('**/api/file-sync**', async route => {
    const request = route.request(); const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET') {
      const body = request.postDataJSON(); requests.push({ path, body });
      if (request.method() === 'PUT') {
        Object.assign(connection.preferences, body); connection.status.enabled = body.enabled; connection.status.phase = body.enabled ? 'idle' : 'disabled';
      } else if (path.endsWith('/run')) {
        connection.status.phase = 'conflict'; connection.status.message = '发现 2 个冲突，已保留本机与远端两版'; connection.status.conflictCount = 2;
        connection.status.activeEndpoint = connection.preferences.endpoints[1]; connection.status.conflictDirectory = 'C:/fixture/recovery/local-remote';
        connection.status.conflictBranches = ['shale-conflicts/fixture/local', 'shale-conflicts/fixture/remote'];
      } else {
        connection.status.phase = 'idle'; connection.status.message = '同步完成'; connection.status.conflictDirectory = null;
        connection.status.recentResolutions = [{ at: '2026-11-21T10:00:00.000Z', path: '课程/笔记.md', kind: 'merged' }];
      }
    }
    await route.fulfill({ json: connection });
  });
  await page.exposeFunction('fileSyncRequests', () => requests);
  await page.goto('/__render-test'); await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const load = (module: string) => import(module);
    const [React, ReactDOM, { default: FileSyncSettings }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'), load('/src/components/FileSyncSettings.tsx'),
    ]);
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:12px;display:flex;justify-content:center'; document.body.append(host);
    const element = (React.default ?? React).createElement;
    (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host).render(element('div', { className: 'settings-modal' }, element('div', { className: 'settings-content' }, element(FileSyncSettings))));
  });
  await expect(page.getByRole('heading', { name: '文件同步', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '同步地址', exact: true })).toHaveValue(connection.preferences.endpoints.join('\n'));
});

test('keeps address order, retains the masked token and does not synchronize just by opening settings', async ({ page }) => {
  expect(await page.evaluate(() => (window as any).fileSyncRequests())).toEqual([]);
  await expect(page.getByText('保存在当前仓库配置中，请勿公开分享仓库。', { exact: true })).toBeVisible();
  // Preferences apply as they change: the switch saves at once and carries the edited addresses.
  await page.getByRole('textbox', { name: '同步地址', exact: true }).fill('100.106.169.46:18744\n192.168.1.10:18744\nhttps://example.com/shale-sync/v1/');
  await page.getByRole('checkbox', { name: '启用文件同步' }).check();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('就绪');
  await expect.poll(async () => (await page.evaluate(() => (window as any).fileSyncRequests())).at(-1)?.body.endpoints)
    .toEqual(['100.106.169.46:18744', '192.168.1.10:18744', 'https://example.com/shale-sync/v1/']);
  const requests = await page.evaluate(() => (window as any).fileSyncRequests());
  expect(requests.every((request: any) => request.path === '/api/file-sync' && request.body.token === '••••••••')).toBe(true);
  expect(requests.at(-1).body.enabled).toBe(true);
  await page.getByRole('spinbutton', { name: '检查间隔（秒）' }).fill('2');
  await expect(page.getByRole('alert')).toContainText('请输入 5–3600 之间的整数');
  // Actions flush pending edits; the invalid interval is never sent.
  await page.getByRole('button', { name: '刷新状态', exact: true }).click();
  await expect(page.getByRole('button', { name: '刷新状态', exact: true })).toBeEnabled();
  expect((await page.evaluate(() => (window as any).fileSyncRequests())).every((request: any) => request.body.intervalSec !== 2)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('file-sync-addresses.png') });
});

test('shows retained conflict versions and sends an explicit resolution without Git transport', async ({ page }) => {
  await page.getByRole('checkbox', { name: '启用文件同步' }).check();
  await page.getByRole('button', { name: '立即同步', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('已保留本机与远端两版');
  await expect(page.getByText('C:/fixture/recovery/local-remote', { exact: true })).toBeVisible();
  await expect(page.getByText('https://example.com/shale-sync/v1/', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('file-sync-conflict.png'), fullPage: true });
  await page.getByRole('button', { name: '重新比较' }).click();
  await expect(page.getByRole('status')).toContainText('同步完成');
  const requests = await page.evaluate(() => (window as any).fileSyncRequests());
  expect(requests.map((request: any) => request.path)).toEqual(['/api/file-sync', '/api/file-sync/run', '/api/file-sync/resolve']);
  expect(requests[2].body).toEqual({ choice: 'recheck' });
});

test('shows completed sync only after all work reaches the discovered revision', async ({ page }) => {
  await page.evaluate(async () => {
    const load = (module: string) => import(module);
    const [React, ReactDOM, { default: Button }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'), load('/src/components/NativeSyncButton.tsx'),
    ]);
    const host = document.createElement('div'); host.id = 'sync-indicator-fixture'; document.body.append(host);
    (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host).render((React.default ?? React).createElement(Button));
  });
  const button = page.locator('#sync-indicator-fixture button');
  const update = async (fields: Record<string, unknown>, label: string) => {
    await expect(async () => {
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent('file-sync-status', { detail })), {
        enabled: true, phase: 'idle', seen: 5, queuedThrough: 5, lastSuccess: '2026-11-26T08:00:00Z', ...fields,
      });
      await expect(button).toHaveText(label, { timeout: 300 });
    }).toPass();
  };
  await update({ lastSuccess: null }, '等待首次同步');
  await update({ queuedThrough: 3 }, '待继续同步');
  await update({ pendingIncoming: 4 }, '待接收 4');
  await update({ pendingOutgoing: 1 }, '待发送 1');
  // A problem is always visible as text next to the label (PRD 1.79); without a reason the button says so.
  await update({ phase: 'recovery', message: '等待编辑闸门' }, '等待恢复等待编辑闸门');
  await update({ phase: 'recovery' }, '等待恢复同步未完成，原因未知');
  await update({ phase: 'conflict', conflictCount: 2 }, '2 个冲突');
  await update({}, '已同步');
});

test('background sync keeps the active field focused and accepts input until release', async ({ page }) => {
  const field = page.getByRole('textbox', { name: '同步地址', exact: true });
  await field.focus();
  const ack = await page.evaluate(async () => {
    const load = (module: string) => import(module);
    const { bindVaultMaintenance } = await load('/src/lib/vaultMaintenance.ts');
    const socket = Object.assign(new EventTarget(), { readyState: WebSocket.OPEN, send: (raw: string) => { reply = JSON.parse(raw); } });
    let reply;
    const unbind = bindVaultMaintenance(socket);
    const emit = (phase: string) => socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'maintenance', phase, token: 'sync', check: 'c', syncPaths: true }),
    }));
    (window as any).releaseSync = () => { emit('release'); unbind(); };
    emit('prepare');
    return reply;
  });
  expect(ack).toMatchObject({ blockers: [], pathBlockers: [] });
  await expect(field).toBeFocused();
  await expect(page.getByText('正在维护仓库，编辑已暂时暂停…')).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.type('abc');
  await expect(field).toHaveValue(/abc/);
  await page.evaluate(() => (window as any).releaseSync());
  await expect(field).toBeFocused();
});
