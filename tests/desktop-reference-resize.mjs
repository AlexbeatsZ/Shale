import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const [executablePath, sample] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the signed application executable');
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-reference-resize-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(path.join(vault, '.shale'), { recursive: true });
await fs.mkdir(path.join(profile, 'server-data'), { recursive: true });
const html = '<!doctype html><html><body><main id="interactive-root"><div class="card" style="box-sizing:border-box;border:1px solid #aaa;border-radius:18px;padding:12px"><svg viewBox="0 0 340 250" style="width:100%;height:auto"><circle cx="170" cy="125" r="90" fill="#789"/></svg><label>Angle <input type="range" min="0" max="180" value="55"></label><p>' + 'Visible content '.repeat(80) + '</p></div></main></body></html>';
if (sample) await fs.copyFile(sample, path.join(vault, 'card.html')); else await fs.writeFile(path.join(vault, 'card.html'), html);
const formulas = Array.from({ length: 6 }, (_, n) => '# Chapter ' + (n + 1)).join('\n\n') + '\n\n'
  + Array.from({ length: 13 }, (_, n) => '$$x=' + (n + 1) + '$$' + (n === 10 ? ' ^eq-eleven' : '')).join('\n\n') + '\n\nend\n\n';
await fs.writeFile(path.join(vault, 'Feedback.md'), formulas);
await fs.writeFile(path.join(vault, '.shale', 'writing.jsonc'), JSON.stringify({ version: 1, latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippets: '[]', snippetVariables: '{}' }, linter: {}, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
await fs.writeFile(path.join(profile, 'server-data', 'uistate.json'), JSON.stringify({ tabs: [{ path: 'Feedback.md' }], activePath: 'Feedback.md' }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const receipt = { platform: process.platform, actualSample: !!sample, checks: [] };
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], env });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1350, height: 1000 });
  if (process.platform !== 'darwin') await page.bringToFront();
  const content = page.locator('.main-pane [data-document-id="Feedback.md"] .cm-content').first();
  await expect(content).toBeVisible({ timeout: 60000 });
  const source = () => content.evaluate(element => element.cmTile.root.view.state.doc.toString());
  const reset = raw => content.evaluate((element, raw) => {
    const view = element.cmTile.root.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: raw }, selection: { anchor: raw.length } }); view.focus();
  }, raw);
  for (const scope of ['~', 'Feedback.md', '']) {
    await reset(formulas);
    await page.keyboard.type('[[' + scope + '^6-1');
    await expect(page.locator('.suggestion-title')).toHaveCount(5);
    for (const number of [1, 10, 11, 12, 13]) await expect(page.locator('.suggestion-title').filter({ hasText: '(6-' + number + ')' })).toHaveCount(1);
    await page.locator('.suggestion-title').filter({ hasText: '(6-11)' }).click();
    await expect.poll(source).toContain('[[^eq-eleven]]');
    receipt.checks.push('number-prefix-' + (scope || 'global'));
  }
  // Confirm the already supported TeX delimiter replacement in the real editor.
  await reset('\\(x+1\\)');
  await content.evaluate(element => { const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: 1, head: 2 } }); view.focus(); });
  await page.keyboard.type('['); await expect.poll(source).toBe('\\[x+1\\]');
  receipt.checks.push('existing-delimiter-replacement');
  // Production commands and real keydown paths; no appended extensions/handlers.
  for (const vimEnabled of [false, true]) {
    await page.evaluate(async vimEnabled => {
      const identity = await (await fetch('/api/vault-identity')).json();
      const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui: { vimEnabled } }) });
      window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
    }, vimEnabled);
    for (const fixture of [
      { raw: String.raw`\(\boxed{[x+(y)]}\)`, selected: String.raw`\(\boxed{[`, key: 'Alt+BracketLeft', expected: String.raw`\[\boxed{[x+(y)]}\]` },
      { raw: '(a[b]c)', selected: ']c)', key: 'Alt+Shift+Digit9', expected: '(a(b)c)' },
      { raw: '(a[b]c)', selected: '(a[b]', key: 'Alt+Shift+BracketLeft', expected: '{a[b]c}' },
      { raw: String.raw`\([x+(y)]\)`, selected: String.raw`]\)`, key: 'Alt+Minus', expected: String.raw`\(x+(y)\)` },
    ]) {
      await reset(fixture.raw);
      const from = fixture.raw.indexOf(fixture.selected);
      await content.evaluate((element, from) => { const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: from } }); view.focus(); }, from);
      if (vimEnabled) { await page.keyboard.press('Escape'); await page.keyboard.press('v'); }
      const count = fixture.selected.length - (vimEnabled ? 1 : 0);
      for (let i = 0; i < count; i++) await page.keyboard.press(vimEnabled ? 'ArrowRight' : 'Shift+ArrowRight');
      const selected = await content.evaluate(element => { const view = element.cmTile.root.view; return view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to); });
      assert.equal(selected, fixture.selected, 'The keyboard must actually select the requested source');
      await page.keyboard.press(fixture.key);
      await expect.poll(source).toBe(fixture.expected);
      await content.evaluate(element => element.cmTile.root.view.focus());
      if (vimEnabled) { await page.keyboard.press('Escape'); await page.keyboard.press('u'); }
      else await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
      await expect.poll(source).toBe(fixture.raw);
    }
    receipt.checks.push('production-bracket-commands-wide-selection-and-undo-vim-' + vimEnabled);
    for (const [raw, pos, key, expected, after] of [
      ['(abc) z', 1, 'Alt+BracketLeft', '[abc] z', 1],
      ['(a[b]c)', 5, 'Alt+Shift+Digit9', '(a(b)c)', 5],
      ['（甲）乙', 3, 'Alt+Shift+BracketLeft', '{甲}乙', 3],
      ['(a[b]c)', 5, 'Alt+Minus', '(abc)', 3],
      [String.raw`\(x\) z`, 2, 'Alt+BracketLeft', String.raw`\[x\] z`, 2],
      ['(abc)', 0, 'Alt+Minus', '(abc)', 0],
      ['(abc)', 4, 'Alt+BracketLeft', '(abc)', 4],
      [String.raw`\(x\) z`, 1, 'Alt+Minus', String.raw`\(x\) z`, 1],
    ]) {
      await reset(raw);
      if (vimEnabled) await page.keyboard.press('Escape');
      await content.evaluate((element, anchor) => {
        const view = element.cmTile.root.view;
        view.dispatch({ selection: { anchor } }); view.focus();
      }, pos);
      const caret = () => content.evaluate(element => {
        const { anchor, head } = element.cmTile.root.view.state.selection.main;
        return [anchor, head];
      });
      assert.deepEqual(await caret(), [pos, pos]);
      await page.keyboard.press(key);
      await expect.poll(source).toBe(expected);
      assert.deepEqual(await caret(), [after, after]);
      if (expected !== raw) {
        await page.keyboard.press(vimEnabled ? 'u' : process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
        await expect.poll(source).toBe(raw);
      }
    }
    receipt.checks.push('production-bracket-commands-caret-and-undo-vim-' + vimEnabled);
  }
  await page.evaluate(async () => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui: { vimEnabled: false } }) });
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
  });
  const cardSource = '![[card.html|#width=561#height=520]]\n\nend';
  await reset(cardSource);
  const wrap = page.locator('.main-pane .cm-html-attachment'), frame = wrap.frameLocator('iframe');
  const card = frame.locator('[data-shale-frame-fill]');
  await expect(card).toHaveCSS('height', '520px', { timeout: 30000 });
  // Windows display scaling may round a frame viewport to a physical pixel.
  await expect.poll(async () => Math.abs(await card.evaluate(element => parseFloat(getComputedStyle(element).width)) - 561)).toBeLessThan(1);
  await wrap.locator('.cm-image-resize-bottom').scrollIntoViewIfNeeded();
  const handle = await wrap.locator('.cm-image-resize-bottom').boundingBox();
  const pointer = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  assert.equal(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.cm-image-resize-bottom'), pointer), true, 'Drag must hit the actual resize handle');
  await page.keyboard.down('Shift');
  await page.mouse.move(pointer.x, pointer.y); await page.mouse.down();
  await page.mouse.move(pointer.x, pointer.y + 80, { steps: 5 });
  await expect(card).toHaveCSS('height', '600px');
  await page.mouse.up(); await page.keyboard.up('Shift');
  await expect.poll(source).toContain('#height=600');
  await expect(card).toHaveCSS('height', '600px');
  assert.equal(await card.evaluate(element => element.scrollHeight > element.clientHeight), true);
  receipt.checks.push('card-boundary-during-drag-and-after-commit');
  const range = frame.locator('input[type="range"]').first();
  const before = await range.inputValue(); await range.focus(); await page.keyboard.press('ArrowRight');
  await expect.poll(() => range.inputValue()).not.toBe(before);
  receipt.checks.push('interactive-range-survives-resize');
  await content.evaluate(element => element.cmTile.root.view.focus());
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
  await expect.poll(source).toBe(cardSource); await expect(card).toHaveCSS('height', '520px');
  receipt.checks.push('resize-undo');
  await reset('![[card.html|#width=561]]\n\nend');
  await content.evaluate(element => { const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.length } }); view.scrollDOM.scrollTop = 0; });
  await expect(wrap).toBeVisible();
  await expect(frame.locator('[data-shale-frame-fill]')).toHaveCount(0);
  await expect.poll(async () => {
    const body = await frame.locator('body').evaluate(element => Math.ceil(element.getBoundingClientRect().height));
    const height = (await wrap.locator('iframe').boundingBox()).height;
    return { body, height, measured: body > 0 && Math.abs(body - height) < 1 };
  }).toMatchObject({ measured: true });
  receipt.checks.push('natural-height-restored');
  if (process.env.SHALE_FEEDBACK_OUTPUT) {
    await fs.mkdir(process.env.SHALE_FEEDBACK_OUTPUT, { recursive: true });
    await fs.writeFile(path.join(process.env.SHALE_FEEDBACK_OUTPUT, 'checks.json'), JSON.stringify(receipt, null, 2));
    await reset(cardSource); await expect(card).toHaveCSS('height', '520px');
    await page.screenshot({ path: path.join(process.env.SHALE_FEEDBACK_OUTPUT, 'content-resize.png') });
  }
  console.log('PASS', JSON.stringify(receipt));
} finally { await app?.close().catch(() => {}); await fs.rm(scratch, { recursive: true, force: true }); }
