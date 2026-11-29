import { test, expect } from './test';

// The refused first save is the controlled failure under test.
test.use({ expectedErrors: ['409 (Conflict)'] });

const base = '# 笔记\n\n第一段\n\n第二段\n';
const mine = '# 笔记\n\n第一段（本机）\n\n第二段\n';
const theirs = '# 笔记\n\n第一段\n\n第二段（磁盘）\n';

// A save that meets a different disk version is never refused: the text stays, the versions are reviewed hunk by hunk,
// the replaced disk version is backed up, and the final write is based on the disk revision.
test('reviews a differing disk version instead of refusing the save', async ({ page }) => {
  const writes: { content: string; baseRevision?: string }[] = [];
  const drafts: { kind: string; content: string }[] = [];
  let disk = { content: base, revision: 'r1' };
  await page.route('**/api/vault-identity', route => route.fulfill({ json: { vault: 'v' } }));
  await page.route('**/api/drafts**', route => { if (route.request().method() === 'POST') drafts.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
  await page.route('**/api/files/content**', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { path: 'a.md', ...disk, vault: 'v' } });
    const body = route.request().postDataJSON();
    if (body.baseRevision !== disk.revision) return route.fulfill({ status: 409, json: { error: 'File changed outside this session', code: 'REVISION_CONFLICT' } });
    writes.push(body); disk = { content: body.content, revision: 'r3' };
    return route.fulfill({ json: { ok: true, revision: 'r3' } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async ({ mine }) => {
    const { documents } = await import('/src/lib/documents.ts');
    const session = await documents.open('a.md');
    session.setText(mine);
    (window as any).__session = session;
  }, { mine });
  // Another device changes the file after this session opened it.
  disk = { content: theirs, revision: 'r2' };
  await page.evaluate(async () => { await (window as any).__session.save().catch(() => {}); });
  await page.waitForFunction(() => (window as any).__session.snapshot.conflict === true);
  await page.evaluate(source => window.renderHarness.reset(source), mine);
  await page.evaluate(async () => {
    const { EditorView } = await import('/node_modules/.vite/deps/@codemirror_view.js');
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { reviewExtension } = await import('/src/lib/review/view.ts');
    const { diskReviewSource } = await import('/src/lib/review/disk.ts');
    const view = EditorView.findFromDOM(document.querySelector('[data-slot="0"] .cm-editor')!);
    view.dispatch({ effects: StateEffect.appendConfig.of(reviewExtension('a.md', diskReviewSource)) });
  });
  const slot = page.locator('[data-slot="0"]');
  await expect(slot.locator('.native-review-bar')).toContainText('磁盘版本不同');
  await expect(slot.locator('.native-review-bar')).toContainText('剩余 2 块');
  expect(drafts).toContainEqual({ path: 'a.md', content: mine, kind: 'draft' });
  await slot.locator('.native-review-candidate').first().getByRole('button', { name: '拒绝' }).click();
  await expect(slot.locator('.native-review-bar')).toContainText('剩余 1 块');
  await slot.locator('.native-review-candidate').first().getByRole('button', { name: '拒绝' }).click();
  await expect.poll(() => writes).toEqual([{ path: 'a.md', content: mine, baseRevision: 'r2' }]);
  expect(drafts).toContainEqual({ path: 'a.md', content: theirs, kind: 'disk' });
  await expect(slot.locator('.native-review-bar')).toHaveCount(0);
});
