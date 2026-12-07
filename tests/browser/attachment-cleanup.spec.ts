import { test, expect } from './test';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page, expectedErrors }) => {
  expectedErrors.length = 0;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/vault-identity' || path === '/api/writing') return route.fallback();
    if (/^\/api\/settings\/?$/.test(path)) return route.fulfill({ json: {
      ui: { theme: 'shale-light' }, vault: { path: '/fixture', trash: '.trash' }, search: { chinese: {} },
    } });
    if (path === '/api/files/') return route.fulfill({ json: { name: 'Fixture', path: '', type: 'folder', children: [] } });
    if (path === '/api/catalog') return route.fulfill({ json: { entries: [] } });
    if (path === '/api/plugins/') return route.fulfill({ json: { plugins: [] } });
    if (path === '/api/uistate/') return route.fulfill({ json: {} });
    if (path === '/api/callouts') return route.fulfill({ json: { configuration: { types: {}, icons: {} } } });
    if (path === '/api/native-features/automation') return route.fulfill({ json: { settings: { commands: [], templates: { bindings: [], folderRules: [] } } } });
    return route.fulfill({ json: { enabled: false, types: {}, backlinks: [], hits: [], matches: [], status: {}, snippets: [], vault: 'browser-fixture' } });
  });
  await page.routeWebSocket('**/ws', () => {});
  await page.goto('/');
  await expect(page.locator('.workspace-launcher')).toBeVisible();
});

const preview = { token: 'ticket', canExecute: true, issues: [], candidates: [{ path: 'unused.png' }] };
async function clean(page: Page) {
  await page.evaluate(async () => { const path = '/src/lib/attachments/commands.ts'; await (await import(path)).cleanUnusedImages(); });
}

test('an incomplete scan visibly says no cleanup and never sends execute', async ({ page }, info) => {
  let executions = 0;
  await page.route('**/api/attachments/scan', route => route.fulfill({ json: { ...preview, canExecute: false,
    issues: [{ path: 'note.md', code: 'dynamic-reference', blocking: true, message: '引用无法确认' }] } }));
  await page.route('**/api/attachments/execute', route => { executions++; return route.fulfill({ json: {} }); });
  await clean(page);
  await expect(page.locator('.toast')).toHaveText('未清理：引用扫描不完整：引用无法确认：note.md');
  expect(executions).toBe(0);
  await page.screenshot({ path: info.outputPath('scan-blocked.png') });
});

test('a certified pre-move rejection visibly says no cleanup', async ({ page, expectedErrors }, info) => {
  expectedErrors.push('409 (Conflict)');
  await page.route('**/api/attachments/scan', route => route.fulfill({ json: preview }));
  await page.route('**/api/attachments/execute', route => route.fulfill({ status: 409, json: { error: '引用已变化', code: 'CLEANUP_NOT_STARTED' } }));
  await clean(page);
  await expect(page.locator('.toast')).toHaveText('未清理：引用已变化');
  await page.screenshot({ path: info.outputPath('not-started.png') });
});

test('a lost execute response visibly requires checking Trash before retrying', async ({ page, expectedErrors }, info) => {
  expectedErrors.push('net::ERR_FAILED');
  await page.route('**/api/attachments/scan', route => route.fulfill({ json: preview }));
  await page.route('**/api/attachments/execute', route => route.abort('failed'));
  await clean(page);
  await expect(page.locator('.toast')).toHaveText(/附件清理状态未知：.*请检查回收站后重试/);
  await page.screenshot({ path: info.outputPath('execute-response-lost.png') });
});

test('a completed result remains known and shows the recoverable attachment count', async ({ page }, info) => {
  await page.route('**/api/attachments/scan', route => route.fulfill({ json: preview }));
  await page.route('**/api/attachments/execute', route => route.fulfill({ json: {
    moved: [{ path: 'unused.png', trashPath: '.trash/unused.png' }], failed: [], stopped: null,
  } }));
  await clean(page);
  await expect(page.locator('.toast')).toHaveText('已将 1 个未引用附件移入回收站，可随时恢复');
  await page.screenshot({ path: info.outputPath('completed.png') });
});
