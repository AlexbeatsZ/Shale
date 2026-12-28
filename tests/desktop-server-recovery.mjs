import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const scratch = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-server-recovery-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
const data = path.join(profile, 'server-data'), note = path.join(vault, 'Recovery.md');
const endpoint = async () => JSON.parse(await fs.readFile(path.join(data, 'operations-endpoint.json'), 'utf8'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(data, { recursive: true });
  await fs.writeFile(note, 'original');
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({ tabs: [{ path: 'Recovery.md' }], activePath: 'Recovery.md' }));
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]),
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'], env });
  const page = await app.firstWindow();
  const content = page.locator('[data-document-id="Recovery.md"] .cm-content').first();
  await expect(content).toBeVisible({ timeout: 60000 });
  const origin = new URL(page.url()).origin;
  await app.evaluate(({ dialog }) => {
    globalThis.stopped = [];
    dialog.showErrorBox = title => globalThis.stopped.push(title);
  });
  await page.evaluate(() => { window.originalPage = true; });
  const health = async () => {
    try {
      const response = await fetch(origin + '/healthz', { signal: AbortSignal.timeout(1500) });
      if (response.ok) return (await response.json()).pid;
    } catch { /* listener down */ }
    return null;
  };
  const crashChild = async () => {
    const { pid, url } = await endpoint();
    assert.equal(url, origin);
    assert.equal(pid, await health());
    assert.notEqual(pid, app.process().pid);
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    // Only the disposable profile's own healthy server is terminated.
    process.kill(pid, 'SIGKILL');
    await expect.poll(health, { intervals: [10, 20, 50] }).toBeNull();
    return pid;
  };
  const edit = text => content.evaluate((element, text) => {
    const view = element.cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  }, text);
  const recovered = async previous => {
    await expect.poll(async () => {
      const pid = await health();
      return !!pid && pid !== previous;
    }, { timeout: 25000 }).toBe(true);
    assert.equal((await endpoint()).url, origin);
    assert.equal(await page.evaluate(() => window.originalPage), true);
    assert.deepEqual(await app.evaluate(() => globalThis.stopped), []);
  };

  const first = await crashChild();
  await edit('draft typed offline');
  await recovered(first);
  await expect.poll(() => fs.readFile(note, 'utf8'), { timeout: 20000 }).toBe('draft typed offline');
  const second = await crashChild();
  await edit('draft with conflicting disk edit');
  await fs.writeFile(note, 'external revision');
  await recovered(second);
  await expect(content).toContainText('draft with conflicting disk edit');
  await expect.poll(async () => (await fs.readFile(path.join(profile, 'logs', 'server.log'), 'utf8'))
    .split('server recovered on original port').length - 1).toBe(2);
  await page.waitForTimeout(3000);
  assert.equal(await fs.readFile(note, 'utf8'), 'external revision');
  await expect(content).toContainText('draft with conflicting disk edit');
  await crashChild();
  await expect.poll(() => app.evaluate(() => globalThis.stopped)).toEqual(['本地服务已停止']);
  assert.equal(await health(), null);
  assert.equal(await page.evaluate(() => window.originalPage), true);
  await expect(content).toContainText('draft with conflicting disk edit');
  console.log('PASS same origin, no reload, offline autosave, conflict preservation, crash-loop cutoff');
} finally {
  // Deliberately no server remains to acknowledge a close after the third crash.
  if (app) {
    const exited = new Promise(resolve => app.process().once('exit', resolve));
    if (app.process().kill('SIGKILL')) await exited;
  }
  await fs.rm(scratch, { recursive: true, force: true });
}
