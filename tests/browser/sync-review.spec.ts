import { test, expect } from './test';
import { expectPeerChoices } from './review-choice';

test.use({ expectedErrors: ['503 (Service Unavailable)'] });

const local = '# 第三章 微扰理论\n\n一阶修正只需要求 ⟨n|H′|n⟩。\n\n## 例题\n\n谐振子加 x³ 微扰。\n\n## 小结\n\n只看一阶。\n';
const remote = '# 第三章 微扰理论\n\n一阶能量修正 E⁽¹⁾ = ⟨n|H′|n⟩，二阶要对 m ≠ n 求和。\n\n## 例题\n\n谐振子加 x³ 微扰。\n\n## 小结\n\n一阶看期望值，二阶看耦合。\n';

test('retries the finalized text sync conflict against the original decisions', async ({ page }) => {
  const resolved: unknown[] = [], writes: string[] = [];
  let fail = true, written = local;
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()), method = route.request().method();
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/files/content') {
      if (method === 'GET') return route.fulfill({ json: { path: url.searchParams.get('path'), content: written, revision: 'r1', vault: 'browser-fixture' } });
      writes.push(written = route.request().postDataJSON().content);
      return route.fulfill({ json: { ok: true, revision: 'r2' } });
    }
    if (url.pathname === '/api/file-sync/resolve') {
      if (fail) return route.fulfill({ status: 503, json: { error: 'sync temporarily unavailable' } });
      resolved.push(route.request().postDataJSON());
      return route.fulfill({ json: {} });
    }
    if (url.pathname === '/api/file-sync/conflict') {
      const files = resolved.length ? [] : ['a.md', 'b.md'].map(path => ({
        path, conflictId: 'c1', localText: local, remoteText: remote, action: 'modify', hasBase: true,
        localChanged: true, remoteChanged: true, localSize: 1, remoteSize: 1, image: false, text: true, diff: [], truncated: false,
      }));
      return route.fulfill({ json: { conflict: files.length ? { id: 'c1', files } : null } });
    }
    if (url.pathname === '/api/native-features') return route.fulfill({ json: { tags: {}, lint: {} } });
    return route.fulfill({ json: { entries: [], backlinks: [], links: [], types: {}, hits: [] } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const { refreshSyncConflicts } = await import('/src/lib/syncConflicts.ts');
    await refreshSyncConflicts();
    await window.renderHarness.workspace('a.md');
  });
  const slot = page.locator('.workspace');
  const bar = slot.getByRole('region', { name: '同步冲突审阅' });
  await expect(bar).toContainText('剩余 2 块');
  await expectPeerChoices(bar, ['保留本机', '采用服务器'], page.viewportSize()!.width);
  await expect(slot.locator('.native-review-candidate')).toHaveCount(2);
  await expect(slot.locator('.native-review-removed').first()).toContainText('一阶修正只需要求');
  await slot.locator('.native-review-candidate').first().getByRole('button', { name: '接受' }).click();
  await expect(bar).toContainText('剩余 1 块');
  expect(writes).toEqual([]);
  expect(resolved).toEqual([]);
  await slot.locator('.native-review-candidate').first().getByRole('button', { name: '拒绝' }).click();
  await expect(bar.getByRole('alert')).toContainText('同步服务暂不可用');
  await expect(bar).toContainText('同步提交失败');
  await expect(bar).not.toContainText('剩余 0 块');
  await expect(bar).not.toContainText('sync temporarily unavailable');
  const retry = bar.getByRole('button', { name: '重试提交', exact: true });
  await expect(retry).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.toast').filter({ hasText: /保存失败|写入失败|备份失败|提交失败|write unavailable|sync temporarily unavailable/ })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('sync-review-failure.png') });
  await page.evaluate(() => window.renderHarness.workspace('b.md'));
  await expect(bar).toContainText('剩余 2 块');
  await expect(bar.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => window.renderHarness.workspace('a.md'));
  await expect(bar).toContainText('同步提交失败');
  await expect(bar.getByRole('alert')).toContainText('同步服务暂不可用');
  fail = false;
  await retry.click();
  await expect.poll(() => resolved).toEqual([{ choice: 'files', files: { 'a.md': 'merged' } }]);
  expect(writes).toEqual([remote.replace('一阶看期望值，二阶看耦合。', '只看一阶。')]);
  await expect(bar).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('sync-review-retry-saved.png') });
});
