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
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], env });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1350, height: 1000 });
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
  const cardSource = '![[card.html|#width=561#height=520]]\n\nend';
  await reset(cardSource);
  const wrap = page.locator('.main-pane .cm-html-attachment'), frame = wrap.frameLocator('iframe');
  const card = frame.locator('[data-shale-frame-fill]');
  await expect(card).toHaveCSS('height', '520px', { timeout: 30000 });
  await expect(card).toHaveCSS('width', '561px');
  const handle = await wrap.locator('.cm-image-resize-bottom').boundingBox();
  await page.keyboard.down('Shift');
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 4); await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 84, { steps: 5 });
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
