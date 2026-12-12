import { test, expect } from './test';

const base = '# 笔记\n\n第一段\n\n第二段\n';
const mine = '# 笔记\n\n第一段（本机）\n\n第二段\n';
const theirs = '# 笔记\n\n第一段\n\n第二段（磁盘）\n';

test('reviews a differing disk version and retries backup and CAS failures without replaying hunk choices', async ({ page }) => {
  const writes: { content: string; baseRevision?: string }[] = [];
  const drafts: { kind: string; content: string }[] = [];
  let disk = { content: base, revision: 'r1' };
  let failDraft = true, failDiskBackup = true, failWrite = true;
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/drafts') {
      if (method === 'POST') {
        const body = route.request().postDataJSON();
        if (body.kind === 'draft' ? failDraft : failDiskBackup)
          return route.fulfill({ status: 507, json: { error: 'disk full' } });
        drafts.push(body);
      }
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname === '/api/files/content') {
      if (method === 'GET') return route.fulfill({ json: { path: url.searchParams.get('path'), ...disk, vault: 'browser-fixture' } });
      if (failWrite) return route.fulfill({ status: 503, json: { error: 'write unavailable' } });
      const body = route.request().postDataJSON();
      if (body.baseRevision !== disk.revision) return route.fulfill({ status: 409, json: { error: 'File changed', code: 'REVISION_CONFLICT' } });
      writes.push(body); disk = { content: body.content, revision: 'r3' };
      return route.fulfill({ json: { ok: true, revision: 'r3' } });
    }
    if (url.pathname === '/api/native-features') return route.fulfill({ json: { tags: {}, lint: {} } });
    return route.fulfill({ json: { entries: [], backlinks: [], links: [], types: {}, files: [], hits: [] } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(() => window.renderHarness.workspace('a.md'));
  const slot = page.locator('.workspace');
  await expect(slot.locator('.cm-content')).toContainText('第二段');
  disk = { content: theirs, revision: 'r2' };
  await page.evaluate(async source => {
    const { documents } = await import('/src/lib/documents.ts');
    documents.get('a.md')!.setText(source);
    await documents.refresh('a.md');
  }, mine);
  const bar = slot.getByRole('region', { name: '磁盘版本审阅' });
  await expect(bar).toContainText('剩余 2 块');
  await expect(bar.getByRole('alert')).toContainText('恢复草稿保存失败');
  await expect(bar.locator('.review-row').filter({ hasText: '恢复草稿保存失败' }).getByRole('button', { name: '重试保存草稿' })).toBeVisible();
  expect(writes).toEqual([]);
  failDraft = false;
  await bar.getByRole('button', { name: '重试保存草稿' }).click();
  await expect(bar).toContainText('恢复草稿已保存');
  expect(drafts).toContainEqual({ path: 'a.md', content: mine, kind: 'draft' });
  await slot.locator('.native-review-candidate').first().getByRole('button', { name: '拒绝' }).click();
  await expect(bar).toContainText('剩余 1 块');
  await slot.locator('.native-review-candidate').first().getByRole('button', { name: '接受' }).click();
  await expect(bar.getByRole('alert')).toContainText('磁盘版本备份失败');
  await expect(bar).not.toContainText('剩余 0 块');
  await expect(bar.locator('.review-sides')).toHaveCount(0);
  const retry = bar.getByRole('button', { name: '重试保存', exact: true });
  await expect(retry).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(retry.locator('svg')).toHaveCount(1);
  failDiskBackup = false;
  await retry.click();
  await expect(bar.getByRole('alert')).toContainText('笔记写入失败');
  await expect(bar.getByRole('alert')).toContainText('文件写入服务暂不可用');
  await expect(bar).not.toContainText('write unavailable');
  await expect(page.locator('.toast').filter({ hasText: /保存失败|写入失败|备份失败|提交失败|write unavailable|sync temporarily unavailable/ })).toHaveCount(0);
  await expect(slot.locator('.native-review-candidate')).toHaveCount(0);
  await expect(retry).toHaveCSS('white-space', 'nowrap');
  await page.screenshot({ path: test.info().outputPath('disk-review-failure.png') });
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 430, height: viewport.height });
  await page.evaluate(async () => {
    const { useStore } = await import('/src/lib/store.ts');
    useStore.setState({ rightOpen: false });
  });
  await expect(page.locator('.dock-right')).toBeHidden();
  await expect(retry).toBeVisible();
  expect((await retry.boundingBox())?.height).toBeGreaterThanOrEqual(48);
  expect((await retry.boundingBox())?.width).toBeGreaterThanOrEqual(48);
  await page.screenshot({ path: test.info().outputPath('disk-review-failure-narrow.png') });
  await page.setViewportSize(viewport);
  failWrite = false;
  await retry.click();
  const reviewed = mine.replace('第二段', '第二段（磁盘）');
  await expect.poll(() => writes).toEqual([{ path: 'a.md', content: reviewed, baseRevision: 'r2' }]);
  expect(drafts.filter(draft => draft.kind === 'disk')).toEqual([{ path: 'a.md', content: theirs, kind: 'disk' }]);
  await expect(bar).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('disk-review-retry-saved.png') });
});

test.use({ expectedErrors: ['507 (Insufficient Storage)', '503 (Service Unavailable)'] });

test.describe('ordinary save preparation during disk review', () => {
  test.use({ expectedErrors: [] });

  test('synchronizes Callout references and applies folder tags before the reviewed CAS write', async ({ page }) => {
    const note = 'chapter/a.md';
    const original = '> [!proof] Title\n> body\n>\n> ^proof-energy\n\nOriginal ending\n';
    const files = new Map([
      [note, { content: original, revision: 'original' }],
      ['refs.md', { content: 'Reference [[^proof-energy]]\n', revision: 'ref' }],
    ]);
    const writes: { path: string; content: string; baseRevision?: string }[] = [];
    let lookups = 0, releaseOrdinary!: () => void;
    const ordinaryWait = new Promise<void>(resolve => { releaseOrdinary = resolve; });
    await page.route('**/api/**', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
      if (url.pathname === '/api/drafts') return route.fulfill({ json: { ok: true } });
      if (url.pathname === '/api/content-reference-files') {
        if (++lookups === 1) await ordinaryWait;
        return route.fulfill({ json: { paths: ['refs.md'] } });
      }
      if (url.pathname === '/api/resolve') return route.fulfill({ json: { status: 'missing', path: null } });
      if (url.pathname === '/api/native-features') return route.fulfill({ json: { tags: { folderTags: {
        enabled: true, pruneAncestors: true, rules: [{ folder: 'chapter', tags: ['automatic'], recursive: true }],
      } } } });
      if (url.pathname === '/api/files/content') {
        if (request.method() === 'GET') {
          const path = url.searchParams.get('path')!;
          return route.fulfill({ json: { path, ...files.get(path), vault: 'browser-fixture' } });
        }
        const body = request.postDataJSON();
        expect(body.baseRevision).toBe(files.get(body.path)?.revision);
        writes.push(body);
        files.set(body.path, { content: body.content, revision: 'saved' });
        return route.fulfill({ json: { ok: true, revision: 'saved' } });
      }
      return route.fulfill({ json: { entries: [], backlinks: [], links: [], types: {}, files: [], hits: [] } });
    });
    await page.goto('/__render-test');
    await page.waitForFunction(() => Boolean(window.renderHarness));
    await page.evaluate(path => window.renderHarness.workspace(path), note);
    const slot = page.locator('.workspace');
    await expect(slot.locator('.cm-content')).toContainText('Original ending');
    files.set(note, { content: original.replace('Original ending', 'Disk ending'), revision: 'external' });
    await page.evaluate(async ({ note, text }) => {
      const { documents } = await import('/src/lib/documents.ts');
      const { synchronizeCalloutReferences } = await import('/src/lib/calloutReferenceTransactions.ts');
      const session = documents.get(note)!;
      session.setText(text);
      void synchronizeCalloutReferences(session).catch(() => {});
      await documents.refresh(note);
    }, { note, text: original.replace('[!proof]', '[!tip]') });
    const bar = slot.getByRole('region', { name: '磁盘版本审阅' });
    await expect.poll(() => lookups).toBe(1);
    await bar.getByRole('button', { name: '保留本机' }).click();
    await expect(bar.locator('m3e-loading-indicator')).toBeVisible();
    expect(writes).toEqual([]);
    releaseOrdinary();
    await expect(bar).toHaveCount(0);
    expect(writes.map(write => [write.path, write.baseRevision])).toEqual([['refs.md', 'ref'], [note, 'external']]);
    expect(files.get('refs.md')?.content).toBe('Reference [[^tip-energy]]\n');
    expect(files.get(note)?.content).toBe('---\ntags: ["automatic"]\n---\n' + original.replace('[!proof]', '[!tip]').replace('^proof-energy', '^tip-energy'));
  });
});
