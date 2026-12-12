import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const [executablePath, output] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the packaged application executable');
const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, { recursive: true });
const scratch = await fs.mkdtemp(path.join(base, 'shale-review-fixes-'));
const vault = path.join(scratch, 'vault');
const profile = path.join(scratch, 'profile');
const folder = path.join(vault, 'notes.v1');
const note = path.join(vault, 'Review.md');
const writing = path.join(vault, '.shale', 'writing.jsonc');
const original = '# Review\n\nOriginal line.\n\nKeep this paragraph.\n';
const mine = original.replace('Original line.', 'Local revision.');
const theirs = original.replace('Original line.', 'Disk revision.');
const prefix = 'Another edit before the review block.\n\n';
const binary = Buffer.from([137, 80, 78, 71, 0, 255, 83]);
const keep = Buffer.from([0, 127, 1, 2]);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let app;

try {
  await fs.mkdir(profile, { recursive: true });
  await fs.mkdir(folder, { recursive: true });
  await fs.mkdir(path.dirname(writing), { recursive: true });
  await fs.mkdir(path.join(vault, 'alternate-snippets'));
  if (output) await fs.mkdir(output, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false })),
    fs.writeFile(path.join(folder, 'README'), 'Preserved extensionless file\n'),
    fs.writeFile(path.join(folder, 'image.png'), binary),
    fs.writeFile(path.join(folder, 'image copy.png'), keep),
    fs.writeFile(note, original),
    fs.writeFile(writing, JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} })),
  ]);
  app = await electron.launch({ executablePath, cwd: scratch, env, timeout: 120000, args: [
    `--user-data-dir=${profile}`, '--use-mock-keychain',
    ...(process.platform === 'darwin' ? ['--shale-test-background'] : []),
  ] });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.setViewportSize({ width: 1350, height: 880 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  await page.evaluate(async () => {
    const { vault } = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: {
      'Content-Type': 'application/json', 'X-Vault-Identity': vault,
    }, body: JSON.stringify({ ui: { vimEnabled: false, vimInputMethod: false } }) });
    if (!response.ok) throw new Error('Unable to configure the isolated workspace');
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
  });
  const capture = async name => {
    if (output) await page.screenshot({ path: path.join(output, name), animations: 'disabled' });
  };
  const row = name => page.locator(`.tree-row[data-path="${name}"]`);
  if (!await page.locator('.dock-left').evaluate(el => el.classList.contains('is-open')))
    await page.getByRole('button', { name: '折叠/展开左侧边栏', exact: true }).click();
  if (!await row('notes.v1/README').isVisible()) await row('notes.v1').click();
  for (const source of ['README', 'image.png']) {
    await row(`notes.v1/${source}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: '创建副本', exact: true }).click();
  }
  await expect(row('notes.v1/README copy')).toBeVisible();
  await expect(row('notes.v1/image copy 1.png')).toBeVisible();
  assert.equal(await fs.readFile(path.join(folder, 'README copy'), 'utf8'), 'Preserved extensionless file\n');
  assert.deepEqual(await fs.readFile(path.join(folder, 'image copy 1.png')), binary);
  assert.deepEqual(await fs.readFile(path.join(folder, 'image copy.png')), keep);
  await capture('file-copies.png');
  console.log('PASS file-tree duplicates: original bytes and existing sibling preserved');

  let failDraft = true;
  let failArchive = true;
  let draftDirectory = '';
  await page.route('**/api/drafts', async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const body = request.postDataJSON();
    if (body.path === 'Review.md' && body.kind === 'draft' && failDraft) {
      return route.fulfill({ status: 507, json: { error: '测试：暂时无法保存恢复草稿' } });
    }
    if (body.path === 'Review.md' && body.kind === 'disk' && failArchive) {
      failArchive = false;
      return route.fulfill({ status: 507, json: { error: '测试：暂时无法保存磁盘版本备份' } });
    }
    const response = await route.fetch();
    if (response.ok() && body.path === 'Review.md' && body.kind === 'draft') draftDirectory = (await response.json()).directory;
    return route.fulfill({ response });
  });
  await row('Review.md').click();
  const content = page.locator('.workspace .main-pane .cm-content').first();
  await expect(content).toContainText('Original line.');
  const editorText = () => content.evaluate(el => el.cmTile.root.view.state.doc.toString());
  const change = edit => content.evaluate((el, edit) => el.cmTile.root.view.dispatch({ changes: edit, userEvent: 'input.type' }), edit);
  const start = original.indexOf('Original line.');
  await change({ from: start, to: start + 'Original line.'.length, insert: 'Local revision.' });
  await fs.writeFile(note, theirs);
  const review = page.getByRole('region', { name: '磁盘版本审阅' });
  const recoveryToast = page.locator('.toast:not([aria-hidden="true"])').filter({ hasText: /恢复草稿保存失败|在磁盘上有另一个版本|磁盘版本备份失败/ });
  await expect(review).toContainText('恢复草稿保存失败');
  await expect(recoveryToast).toHaveCount(0);
  await row('notes.v1/README').click();
  await expect(review).toHaveCount(0);
  await expect(recoveryToast).toContainText('恢复草稿保存失败');
  await row('Review.md').click();
  await expect(review).toContainText('恢复草稿保存失败');
  await expect(recoveryToast).toHaveCount(0);
  failDraft = false;
  await review.getByRole('button', { name: '重试保存草稿' }).click();
  await expect(review).toContainText('恢复草稿已保存');
  await expect(recoveryToast).toHaveCount(0);
  await expect.poll(() => fs.readFile(path.join(draftDirectory, 'draft.txt'), 'utf8')).toBe(mine);
  await change({ from: 0, insert: prefix });
  await expect.poll(() => fs.readFile(path.join(draftDirectory, 'draft.txt'), 'utf8')).toBe(prefix + mine);
  await page.locator('.native-review-candidate').getByRole('button', { name: '接受', exact: true }).click();
  await expect.poll(editorText).toBe(prefix + theirs);
  const retryReview = review.getByRole('button', { name: '重试保存', exact: true });
  await expect(retryReview).toBeVisible();
  await expect(review).toContainText('磁盘版本备份失败');
  await expect(recoveryToast).toHaveCount(0);
  assert.equal(await fs.readFile(note, 'utf8'), theirs);
  await capture('disk-review-retry.png');
  await retryReview.click();
  await expect.poll(() => fs.readFile(note, 'utf8')).toBe(prefix + theirs);
  await expect(review).toHaveCount(0);
  await expect(recoveryToast).toHaveCount(0);
  const archives = (await fs.readdir(draftDirectory)).filter(name => name.startsWith('disk-'));
  assert.equal(archives.length, 1);
  assert.equal(await fs.readFile(path.join(draftDirectory, archives[0]), 'utf8'), theirs);
  console.log('PASS disk review: latest draft on disk, mapped Accept and retry-only final save');

  await page.getByRole('button', { name: '设置', exact: true }).click();
  const settings = page.locator('.settings-modal');
  const showWriting = () => settings.getByRole('button', { name: '公式与片段', exact: true }).click();
  await showWriting();
  const snippet = settings.getByRole('textbox', { name: '片段文件／文件夹', exact: true });
  const savedPath = async () => JSON.parse(await fs.readFile(writing, 'utf8')).latex.snippetsFileLocation;
  await snippet.fill('alternate-snippets');
  await expect(snippet).toBeFocused();
  await expect.poll(savedPath).toBe('alternate-snippets');
  await expect(snippet).toBeFocused();
  await snippet.fill('repair-snippets');
  await expect(settings.getByText(/找不到规则文件/)).toBeVisible();
  const retryWriting = settings.getByRole('button', { name: '重试保存', exact: true });
  await expect(retryWriting).toBeVisible();
  await retryWriting.scrollIntoViewIfNeeded();
  await capture('writing-settings-retry.png');
  await fs.mkdir(path.join(vault, 'repair-snippets'));
  await retryWriting.click();
  await expect.poll(savedPath).toBe('repair-snippets');
  await snippet.fill('alternate-snippets');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect.poll(savedPath).toBe('alternate-snippets');
  console.log('PASS writing settings: debounce with focus, visible failure, retry and close flush wrote JSONC');
} finally {
  if (app) {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await app.close().catch(() => {});
  }
  await fs.rm(scratch, { recursive: true, force: true });
}
