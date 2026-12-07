import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const scratch = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-quit-recovery-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(vault); await fs.mkdir(path.join(profile, 'server-data'), { recursive: true });
await fs.writeFile(path.join(vault, 'Recovery.md'), 'original');
await fs.writeFile(path.join(vault, 'Other.md'), 'other note');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
await fs.writeFile(path.join(profile, 'server-data', 'uistate.json'), JSON.stringify({ tabs: [{ path: 'Recovery.md' }, { path: 'Other.md' }], activePath: 'Recovery.md' }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath: process.argv[2], args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], env });
  const page = await app.firstWindow();
  const content = page.locator('[data-document-id="Recovery.md"] .cm-content').first();
  await expect(content).toBeVisible({ timeout: 60000 });
  console.log('READY');
  const origin = new URL(page.url()).origin;
  const marker = 'draft survives cancelled quit';
  await content.evaluate((element, marker) => {
    const view = element.cmTile.root.view; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: marker } });
    window.recoveryVeto = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', window.recoveryVeto);
  }, marker);
  // The only stub suppresses the native diagnostic box so automation can proceed.
  // beforeunload, save coordination, window events and HTTP shutdown are real.
  await app.evaluate(({ dialog, app }) => {
    globalThis.recoveryErrors = [];
    dialog.showErrorBox = (title, message) => globalThis.recoveryErrors.push({ title, message });
    setTimeout(() => app.quit(), 0);
  });
  console.log('QUIT REQUESTED');
  await expect.poll(() => app.evaluate(() => globalThis.recoveryErrors.length)).toBe(1);
  assert.equal(await fs.readFile(path.join(vault, 'Recovery.md'), 'utf8'), marker);
  await expect.poll(async () => (await fetch(origin + '/healthz')).status).toBe(200);
  assert.equal(await page.evaluate(() => !!document.getElementById('root')?.inert), false);
  await page.evaluate(() => window.shaleDesktop.userscripts.request('list'));
  await page.locator('[data-tab-path="Other.md"]').click();
  await expect(page.locator('[data-document-id="Other.md"] .cm-content')).toBeVisible();
  await page.locator('[data-tab-path="Recovery.md"]').click();
  await expect(content).toBeVisible();
  await content.evaluate(element => {
    const view = element.cmTile.root.view; view.dispatch({ changes: { from: view.state.doc.length, insert: '\nsaved after cancellation' } });
    view.focus();
  });
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  await expect.poll(() => fs.readFile(path.join(vault, 'Recovery.md'), 'utf8')).toBe(marker + '\nsaved after cancellation');
  await page.evaluate(() => window.removeEventListener('beforeunload', window.recoveryVeto));
  const exited = new Promise(resolve => app.on('close', resolve));
  await app.evaluate(({ app }) => { setTimeout(() => app.quit(), 0); }).catch(() => {});
  let deadline;
  try { await Promise.race([exited, new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('Normal quit timed out')), 25000); })]); }
  finally { clearTimeout(deadline); }
  const receipt = { platform: process.platform, savedBeforeVeto: true, httpSurvivedVeto: true, rendererReleased: true, userscriptIpcSurvived: true, switchedTabs: true, savedAfterVeto: true, retryQuitSucceeded: true };
  if (process.env.SHALE_QUIT_RECEIPT) await fs.writeFile(process.env.SHALE_QUIT_RECEIPT, JSON.stringify(receipt, null, 2) + '\n');
  console.log('PASS', JSON.stringify(receipt));
} finally {
  if (app) {
    let deadline;
    try { await Promise.race([app.close().catch(() => {}), new Promise(resolve => {
      deadline = setTimeout(() => { app.process().kill('SIGKILL'); resolve(); }, 5000);
    })]); } finally { clearTimeout(deadline); }
  }
  await fs.rm(scratch, { recursive: true, force: true });
}
