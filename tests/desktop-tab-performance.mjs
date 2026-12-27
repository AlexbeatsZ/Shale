import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-tab-performance-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const data = path.join(profile, 'server-data');
let app, releaseRead;
let busy = true;
try {
  await fs.mkdir(vault); await fs.mkdir(data, { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  for (const name of ['A', 'B']) await fs.writeFile(path.join(vault, name + '.md'), '# ' + name + '\n\n' + name.repeat(1500));
  await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({ tabs: ['A.md', 'B.md'].map(path => ({ path })), activePath: 'A.md' }));
  const [executablePath, ...launchArgs] = process.argv.slice(2);
  app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--use-mock-keychain',
    ...(process.platform === 'darwin' ? ['--shale-test-background'] : []), ...launchArgs],
    env: { ...process.env, HOME: root, USERPROFILE: root }, timeout: 120000 });
  const page = await app.firstWindow();
  await expect(page.locator('.workspace .main-pane [data-document-id="A.md"]')).toBeVisible({ timeout: 60000 });
  const tab = name => page.locator('[data-tab-path="' + name + '.md"]');
  const visible = name => page.locator('.workspace .main-pane [data-document-id="' + name + '.md"]');
  await tab('B').click(); await expect(visible('B')).toBeVisible();
  await tab('A').click(); await expect(visible('A')).toBeVisible();
  let getCount = 0, heldReads = 0, busyWrites = 0;
  const readGate = new Promise(resolve => { releaseRead = resolve; });
  let holdReads = false;
  await page.route('**/api/files/content*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'GET' && url.searchParams.get('path')?.endsWith('.md')) {
      getCount++;
      if (holdReads && url.searchParams.get('path') === 'A.md') { heldReads++; await readGate; }
    }
    if (request.method() === 'PUT' && request.postDataJSON()?.path === 'B.md' && busy) {
      busyWrites++;
      return route.fulfill({ status: 409, json: { error: 'Vault busy (fixture)', code: 'VAULT_BUSY' } });
    }
    return route.continue();
  });
  // Use the same DOM click-to-first-active-content measure as the investigation.
  const switchTime = name => page.evaluate(name => new Promise((resolve, reject) => {
    const start = performance.now(), button = document.querySelector('[data-tab-path="' + name + '.md"]');
    button.click();
    const frame = () => {
      if (document.querySelector('.workspace .main-pane [data-document-id="' + name + '.md"]')) resolve(performance.now() - start);
      else if (performance.now() - start > 3500) reject(new Error('tab activation did not complete: ' + name));
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }), name);
  const warm = [];
  for (const name of ['B', 'A', 'B', 'A', 'B', 'A']) warm.push(await switchTime(name));
  assert.equal(getCount, 0, 'Rapid warm switches must not read either target again');

  // Expire the cache, then hold the real target GET indefinitely. The tab must
  // become visible BEFORE the test unblocks its background read.
  await new Promise(resolve => setTimeout(resolve, 5100));
  await switchTime('B');
  holdReads = true;
  const duringRead = await switchTime('A');
  await expect.poll(() => heldReads).toBe(1);
  await expect(visible('A')).toBeVisible();
  releaseRead(); holdReads = false;
  await switchTime('B');

  // Ordinary tab selection waits for AppData, not the formal writer.
  const content = visible('B').locator('.cm-content');
  await content.click();
  await content.press('End');
  await page.keyboard.insertText(' RETAINED-TAB-DRAFT');
  await expect(content).toContainText('RETAINED-TAB-DRAFT');
  const duringBusy = await switchTime('A');
  const draftRoot = path.join(data, 'drafts');
  const roots = await fs.readdir(draftRoot);
  const draft = await fs.readFile(path.join(draftRoot, roots[0], 'B.md', 'draft.txt'), 'utf8');
  assert.ok(draft.includes('RETAINED-TAB-DRAFT'));
  assert.ok(!(await fs.readFile(path.join(vault, 'B.md'), 'utf8')).includes('RETAINED-TAB-DRAFT'));
  await expect.poll(() => busyWrites, { timeout: 10000 }).toBeGreaterThanOrEqual(3);
  busy = false;
  await expect.poll(async () => (await fs.readFile(path.join(vault, 'B.md'), 'utf8')).includes('RETAINED-TAB-DRAFT'), { timeout: 15000 }).toBe(true);
  console.log(JSON.stringify({ warmMs: warm, warmGets: 0, heldReadMs: duringRead, heldReads, busySwitchMs: duringBusy, busyWrites, saved: true }));
} finally {
  releaseRead?.();
  busy = false;
  await app?.close().catch(() => {});
  await fs.rm(root, { recursive: true, force: true });
}
