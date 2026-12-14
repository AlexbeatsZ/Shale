import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-split-focus-'));
const server = createServer((_req, res) => res.writeHead(200, { 'Content-Type': 'text/html' })
  .end('<!doctype html><title>Fixture</title><input id="draft"><div contenteditable></div>'));
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const bindings = {
  'editor:focus-left': [{ modifiers: ['Alt'], key: 'Z' }],
  'editor:focus-right': [{ modifiers: ['Alt'], key: 'X' }],
  'workspace:swap-group-previous': [{ modifiers: ['Alt', 'Shift'], key: 'Z' }],
  'workspace:swap-group-next': [{ modifiers: ['Alt', 'Shift'], key: 'X' }],
};
const web = (title, groupOrder) => ({ path: 'webviewer://' + randomUUID(), webUrl: origin + '/' + title,
  title, groupColor: 'red', groupOrder });
async function check(mode, vim, reverse) {
  const profile = await fs.mkdtemp(path.join(fixture, 'profile-')), vault = path.join(profile, 'vault');
  await fs.mkdir(path.join(profile, 'server-data')); await fs.mkdir(path.join(vault, '.shale'), { recursive: true });
  await fs.writeFile(path.join(vault, '.shale/hotkeys.jsonc'), JSON.stringify({ version: 1, bindings }));
  await fs.writeFile(path.join(vault, 'Note.md'), 'sample note\n');
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  const a = web('A', 0), b = web('B', 2), note = { path: 'Note.md', title: 'Note', groupColor: 'red', groupOrder: 1 };
  await fs.writeFile(path.join(profile, 'server-data/uistate.json'), JSON.stringify({
    tabs: [a, note, b], activePath: reverse ? note.path : a.path, splitPath: reverse ? a.path : note.path,
    splitDirection: 'right', leftOpen: false, rightOpen: false, viewOptions: { 'Note.md': { mode } },
  }));
  const app = await electron.launch({ executablePath: process.argv[2], args: [...process.argv.slice(3), '--user-data-dir=' + profile, '--use-mock-keychain', '--shale-test-background'] });
  try {
    const page = await app.firstWindow();
    const home = reverse ? '.main-pane' : '.split-pane', other = reverse ? '.split-pane' : '.main-pane';
    const pane = page.locator('.workspace ' + home), editor = pane.locator('.cm-editor').first();
    await expect(pane).toContainText('sample note', { timeout: 30000 });
    await expect(page.locator(other + ' webview')).toBeVisible();
    if (vim) {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { vimEnabled: true, vimInputMethod: true } } })));
      await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
    }
    if (mode === 'reading') await pane.click();
    else await editor.locator('.cm-content').focus();
    if (vim === 'insert') await page.keyboard.press('i');
    if (vim === 'visual') await page.keyboard.press('v');
    if (vim) await expect(editor).toHaveAttribute('data-vim-mode', vim);
    const target = async (where, tab) => {
      const guest = page.locator(where + ' webview');
      await expect(page.locator(where + ' .webviewer-toolbar input')).toHaveValue(tab.webUrl);
      await expect.poll(() => guest.evaluate(view => ({
        active: document.activeElement.tagName, owner: document.activeElement === view, selected: view.id
      })), { message: [home, mode, vim, where, tab.title].join(' '), timeout: 2000 })
        .toEqual({ active: 'WEBVIEW', owner: true, selected: 'shale-active-webviewer' });
      await expect.poll(() => guest.evaluate(view => view.getURL())).toBe(tab.webUrl);
      return guest.evaluate(view => view.getWebContentsId());
    };
    const guestKey = async (key, shift = true) => {
      const id = await page.evaluate(() => document.activeElement.getWebContentsId());
      await app.evaluate(({ webContents }, { id, key, shift }) => {
        const guest = webContents.fromId(id);
        const modifiers = shift ? ['alt', 'shift'] : ['alt'];
        for (const type of ['keyDown', 'keyUp']) guest.sendInputEvent({ type, keyCode: key, modifiers });
      }, { id, key, shift });
    };
    await page.keyboard.press('Alt+Shift+X'); // note -> B (first visit)
    const id = await target(home, b);
    await guestKey('X'); // B -> A, both visible, swap
    await target(home, a);
    await guestKey('Z'); // A -> B, both visible, swap back
    assert.equal(await target(home, b), id);
    await guestKey('Z'); // B -> note
    await expect(pane).toContainText('sample note');
    await page.keyboard.press('Alt+Shift+X'); // note -> retained B
    assert.equal(await target(home, b), id);
    await guestKey(reverse ? 'X' : 'Z', false);
    await target(other, a);
    await guestKey(reverse ? 'Z' : 'X', false);
    assert.equal(await target(home, b), id);
    console.log('PASS', home, mode, vim || 'off');
  } finally { await app.close(); }
}
try {
  for (const reverse of [false, true]) {
    for (const mode of ['live', 'source', 'reading']) {
      for (const vim of mode === 'reading' ? [null] : [null, 'normal', 'insert', 'visual']) await check(mode, vim, reverse);
    }
  }
} finally {
  server.close();
  await fs.rm(fixture, { recursive: true, force: true });
}
