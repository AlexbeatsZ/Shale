import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const dir = await fs.mkdtemp(path.join(base, 'shale-renderer-recovery-'));
const vault = path.join(dir, 'vault'), profile = path.join(dir, 'profile');
const data = path.join(profile, 'server-data');
const note = path.join(vault, 'Recovery.md');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(note, 'original text');
  await fs.writeFile(path.join(vault, 'Other.md'), 'other document');
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({
    vaultPath: vault, trustedPlugins: process.env.SHALE_TEST_TRUSTED === '1',
  }));
  await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({
    tabs: [{ path: 'Other.md' }, { path: 'Recovery.md' }], activePath: 'Recovery.md',
  }));
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), env,
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'] });
  const page = await app.firstWindow();
  const editor = '[data-document-id="Recovery.md"] .cm-content';
  const content = page.locator(editor).first();
  await expect(content).toBeVisible({ timeout: 60000 });
  await content.evaluate(element => {
    const view = element.cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'saved before crash' } });
  });
  await expect.poll(() => fs.readFile(note, 'utf8'), { timeout: 10000 }).toBe('saved before crash');
  const origin = new URL(page.url()).origin;
  const health = async () => (await (await fetch(origin + '/healthz')).json()).pid;
  const pid = await health();
  const windowId = await app.evaluate(({ BrowserWindow, dialog }) => {
    globalThis.prompts = [];
    dialog.showMessageBox = async (_win, options) => {
      globalThis.prompts.push(options.message);
      return { response: 1, checkboxChecked: false };
    };
    return BrowserWindow.getAllWindows()[0].id;
  });
  const crash = () => app.evaluate(({ BrowserWindow }, id) => {
    BrowserWindow.fromId(id).webContents.forcefullyCrashRenderer();
  }, windowId);
  // The original Playwright page target can be gone after a process crash.
  const state = () => app.evaluate(async ({ BrowserWindow }, { id, editor }) => {
    const win = BrowserWindow.fromId(id);
    if (!win || win.webContents.isCrashed() || win.webContents.isLoadingMainFrame()) return null;
    return win.webContents.executeJavaScript(`({
      text: document.querySelector(${JSON.stringify(editor)})?.innerText,
      other: !!document.querySelector('[data-tab-path="Other.md"]'),
      origin: location.origin
    })`).catch(() => null);
  }, { id: windowId, editor });
  const verify = async count => {
    await expect.poll(async () => (await fs.readFile(path.join(profile, 'logs/server.log'), 'utf8'))
      .split('renderer recovered').length - 1, { timeout: 25000 }).toBe(count);
    await expect.poll(state, { timeout: 15000 }).toEqual({ text: 'saved before crash', other: true, origin });
    assert.equal(await health(), pid);
  };
  for (let n = 1; n <= 2; n++) { await crash(); await verify(n); }
  await crash();
  await expect.poll(() => app.evaluate(() => globalThis.prompts)).toEqual(['无法自动恢复工作区。']);
  assert.equal(await state(), null);
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById('app:reload').click());
  await verify(3);
  assert.equal(await fs.readFile(note, 'utf8'), 'saved before crash');
  console.log('PASS same window, two recoveries, cutoff, menu retry, saved document, tabs and service PID');
} finally {
  await app?.close().catch(() => {});
  await fs.rm(dir, { recursive: true, force: true });
}
