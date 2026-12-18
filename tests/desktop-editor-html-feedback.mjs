import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { saveClipboard, restoreClipboard, readClipboardText } from './support/electron-clipboard.mjs';

const [executablePath] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the signed application executable');
const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const scratch = await fs.mkdtemp(path.join(base, 'shale-editor-html-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(vault); await fs.mkdir(profile); await fs.mkdir(path.join(vault, '.shale'));
const output = process.env.SHALE_EDITOR_HTML_OUTPUT || scratch; await fs.mkdir(output, { recursive: true });
const numberSource = Array.from({ length: 8 }, (_, n) => '# Chapter ' + (n + 1)).join('\n\n') + '\n\n'
  + Array.from({ length: 27 }, (_, n) => '$$x=' + (n + 1) + '$$' + (n === 1 ? ' ^eq-only-two' : '')).join('\n\n') + '\n\nend\n\n';
const groupSource = '$$\\boxed{a}$$\n\n# First\n\n$$\\boxed{b+\\boxed{c}}$$ ^eq-keep\n\n####### Leaf\n\n# Second\n\n$$\\boxed{d}$$\n\nend';
const inlineSource = '\\( \\eta_{\\mathrm{conc}}\n\n\n=\\varphi_{\\mathrm{eq}}^{\\mathrm s}\n\n\n-\\varphi_{\\mathrm{eq}}^{\\mathrm b} \\)';
const vector = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><text x="20" y="40" fill="currentColor">电极 c(x)</text><path stroke="currentColor" d="M20 150H580"/><path stroke="#1296a2" d="M20 150L300 60H580"/></svg>';
const fallback = '<!doctype html><html><head><meta charset="utf-8"></head><body><main class="dil-root"><h3>电极附近的浓度梯度与通量方向</h3><img data-d-component="svg" src="data:image/svg+xml,' + encodeURIComponent(vector)
  + '"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\alpha+\\text{电极}</annotation></semantics></math><div id="extra" style="height:240px"></div><button onclick="document.querySelector(\'#extra\').remove();this.remove()">收起</button></main></body></html>';
const html = process.env.SHALE_EDITOR_HTML_SAMPLE ? await fs.readFile(process.env.SHALE_EDITOR_HTML_SAMPLE, 'utf8') : fallback;
for (const [file, text] of Object.entries({
  'Groups.md': groupSource, 'Numbers.md': numberSource, 'Lookup.md': 'end\n\n', 'Inline.md': inlineSource,
  'Html.md': 'Before\n\n![[diagram.html]]\n\nend', 'diagram.html': html,
  'Media.md': '![Figure](image.svg)\n\n```mermaid\ngraph TD\nA-->B\n```\n\nend', 'image.svg': vector,
  'unused.html': '<!doctype html><html><body>Unused export</body></html>',
})) await fs.writeFile(path.join(vault, file), text);
if (process.env.SHALE_EDITOR_JS_SAMPLE) await fs.copyFile(process.env.SHALE_EDITOR_JS_SAMPLE, path.join(vault, 'Widget.md'));
await fs.writeFile(path.join(vault, '.shale', 'writing.jsonc'), JSON.stringify({ version: 1, latex: {}, linter: { lintOnSave: false }, hotkeys: {} }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
let app, page, editor; const checks = [];
const check = async (name, work) => { const result = await work(); checks.push({ name, result }); console.log('PASS', name, JSON.stringify(result)); };
const open = async name => {
  await page.locator('.tab-add').focus(); await page.keyboard.press(primary + '+o');
  await page.locator('.palette-input').fill(name);
  await page.getByRole('option', { name: `${name} ${name}.md`, exact: true }).click();
  editor = page.locator(`.workspace .main-pane [data-document-id="${name}.md"]`).first();
  await expect(editor.locator('.cm-content').first()).toBeVisible();
};
const setSource = async text => editor.locator('.cm-content').first().evaluate((element, text) => {
  const view = element.cmTile.root.view;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: text.length }, scrollIntoView: true, userEvent: 'input.fixture' }); view.focus();
}, text);
const raw = () => editor.locator('.cm-content').first().evaluate(element => element.cmTile.root.view.state.doc.toString());
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain',
    ...(process.platform === 'darwin' || process.env.SHALE_TEST_BACKGROUND === '1' ? ['--shale-test-background'] : [])], cwd: scratch, env, timeout: 120000 });
  page = await app.firstWindow(); await page.setViewportSize({ width: 1350, height: 900 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 }); await saveClipboard(app);
  await page.evaluate(async () => {
    const identity = await (await fetch('/api/vault-identity')).json();
    const response = await fetch('/api/settings/', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ ui: { theme: 'shale-dark', vimEnabled: false } }) });
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: await response.json() }));
  });
  await open('Groups'); await page.getByRole('button', { name: '变量表', exact: true }).click();
  await check('Variable H1 groups collapse and unbox every command at the source', async () => {
    const groups = page.locator('.boxed-equation-group'); await expect(groups.locator('summary')).toHaveText(['无标题', 'First', 'Second']);
    await groups.nth(1).locator('summary').click(); await expect(groups.nth(1).locator('article')).not.toBeVisible();
    await expect(groups.nth(0).locator('article')).toBeVisible(); await groups.nth(1).locator('summary').click();
    await expect(groups.nth(1).locator('.boxed-equation-actions svg')).toHaveCount(4);
    await groups.nth(1).getByRole('button', { name: '解除 boxed', exact: true }).click();
    await expect(groups.locator('summary')).toHaveText(['无标题', 'Second']);
    await expect.poll(() => fs.readFile(path.join(vault, 'Groups.md'), 'utf8')).toContain('$${b+{c}}$$ ^eq-keep');
    await page.screenshot({ path: path.join(output, 'variable-groups.png') }); return { groups: ['无标题', 'First', 'Second'], keptId: true };
  });
  await page.getByRole('button', { name: '大纲', exact: true }).click();
  await check('H7 outline uses a full-width bottom rule', async () => {
    const leaf = page.locator('.outline-tree-row[data-heading-level="7"] .outline-item > span'); await expect(leaf).toHaveText('Leaf');
    const style = await leaf.evaluate(element => ({
      bottom: getComputedStyle(element).borderBottomWidth,
      start: getComputedStyle(element).borderInlineStartWidth,
      color: getComputedStyle(element).borderBottomColor,
    }));
    assert.equal(style.bottom, '1px'); assert.equal(style.start, '0px'); return style;
  });
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  await open('Inline');
  await page.keyboard.press(primary + '+p'); await page.locator('.palette-input').fill('格式化当前文档'); await page.keyboard.press('Enter');
  await check('Reported multiline inline formula formats to one line', async () => {
    await expect.poll(async () => (await raw()).trimEnd()).not.toContain('\n\n'); assert.ok((await raw()).includes('\\eta_{\\mathrm{conc}}')); return await raw();
  });
  for (const scope of ['', 'Numbers.md', '~']) {
    await open('Numbers'); await setSource(numberSource);
    if (scope !== '~') { await open('Lookup'); await setSource('end\n\n'); }
    await editor.locator('.cm-content').first().evaluate(element => {
      const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true }); view.focus();
    });
    await page.keyboard.type('[[' + scope + '^8-27');
    await check('Unidentified equation number search: ' + (scope || 'global'), async () => {
      await expect(page.locator('.suggestion-title')).toHaveCount(1); await expect(page.locator('.suggestion-title')).toContainText('8-27');
      await expect(page.locator('.suggestion-equation-preview mjx-container')).toHaveAttribute('aria-label', 'x=27');
      await page.keyboard.press('Enter'); await expect.poll(raw).toMatch(/\[\[\^eq-[\w-]+\]\]/);
      return { matched: '8-27', stableReference: true };
    });
  }
  await open('Media');
  await editor.locator('.cm-content').first().evaluate(element => { const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true }); });
  await check('Image implicit reference creates fig identity and copies it', async () => {
    const image = editor.locator('.cm-image-wrap'); await image.hover();
    await image.getByRole('button', { name: '复制隐式引用', exact: true }).click();
    await expect.poll(() => readClipboardText(app)).toMatch(/^\[\[\^fig-/); assert.match(await raw(), /\^fig-/);
    const appearance = await image.locator('.cm-block-controls').evaluate(element => ({ background: getComputedStyle(element).backgroundColor, shadow: getComputedStyle(element).boxShadow }));
    assert.deepEqual(appearance, { background: 'rgba(0, 0, 0, 0)', shadow: 'none' }); return appearance;
  });
  await check('Rendered code copies a stable code reference', async () => {
    const code = editor.locator('.cm-mermaid'); await code.hover(); await code.getByRole('button', { name: '复制隐式引用', exact: true }).click();
    await expect.poll(() => readClipboardText(app)).toMatch(/^\[\[\^code-/); return { copied: true };
  });
  await open('Html');
  const frame = page.frameLocator('.workspace .main-pane .html-attachment-frame');
  await check('Real HTML uses transparent background, page fonts and native math without a height tail', async () => {
    await expect(frame.locator('.dil-root')).toBeVisible({ timeout: 30000 });
    await expect(frame.locator('svg')).not.toHaveCount(0);
    await expect(frame.locator('[data-shale-math-output] mjx-container')).not.toHaveCount(0);
    await frame.locator('body').evaluate(() => document.fonts.ready);
    const appearance = await frame.locator('body').evaluate(body => ({ background: getComputedStyle(body).backgroundColor,
      color: getComputedStyle(body).color, family: getComputedStyle(body).fontFamily, height: Math.ceil(body.getBoundingClientRect().height),
      textFill: getComputedStyle(document.querySelector('.dil-root svg text')).fill,
      fonts: [...document.fonts].filter(font => font.status === 'loaded').map(font => font.family) }));
    assert.equal(appearance.background, 'rgba(0, 0, 0, 0)'); assert.ok(appearance.family.includes('MathJax_Main'));
    assert.notEqual(appearance.textFill, 'rgb(0, 0, 0)'); assert.ok(appearance.fonts.includes('noto serif sc'));
    await expect.poll(() => editor.locator('iframe').evaluate(element => Math.ceil(element.getBoundingClientRect().height))).toBe(appearance.height);
    await page.screenshot({ path: path.join(output, 'html-document.png') }); return appearance;
  });
  await check('HTML remains rendered after blank lines are inserted before it', async () => {
    await editor.locator('.cm-content').first().evaluate(element => {
      const view = element.cmTile.root.view; view.dispatch({ changes: { from: 0, insert: '\n\n\n\n\n' }, userEvent: 'input.type' });
    });
    await expect(frame.locator('svg')).not.toHaveCount(0); await expect(frame.locator('[data-shale-math-output] mjx-container')).not.toHaveCount(0);
    const height = await frame.locator('body').evaluate(body => Math.ceil(body.getBoundingClientRect().height));
    await expect.poll(() => editor.locator('iframe').evaluate(element => Math.ceil(element.getBoundingClientRect().height))).toBe(height); return { rendered: true, height };
  });
  await check('Existing cleanup preserves referenced exports and guards unproven dynamic dependencies', async () => {
    await editor.locator('.cm-content').first().focus(); await page.keyboard.press(primary + '+s');
    const preview = () => page.evaluate(async () => {
      const identity = await (await fetch('/api/vault-identity')).json();
      const response = await fetch('/api/attachments/scan', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: '{}' });
      if (!response.ok) throw new Error(await response.text()); return response.json();
    });
    let scan, result, guarded;
    // The preceding actual save/conversion still has asynchronous watcher echoes.
    // A rejected generation moves nothing; obtain a new ticket after they settle.
    await expect.poll(async () => {
      scan = await preview();
      if (!scan.canExecute) {
        const blockers = scan.issues.filter(item => item.blocking);
        if (blockers.some(item => item.code === 'changed')) return false;
        assert.ok(blockers.length && blockers.every(item => ['dynamic-reference', 'css-syntax'].includes(item.code)), JSON.stringify(blockers));
        guarded = blockers.map(item => ({ path: item.path, code: item.code })); return true;
      }
      assert.ok(scan.candidates.some(item => item.path === 'unused.html')); assert.ok(!scan.candidates.some(item => item.path === 'diagram.html'));
      const response = await page.evaluate(async token => {
        const identity = await (await fetch('/api/vault-identity')).json();
        const response = await fetch('/api/attachments/execute', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': identity.vault }, body: JSON.stringify({ token, paths: ['unused.html'], confirm: true }) });
        return { ok: response.ok, body: await response.json() };
      }, scan.token);
      if (!response.ok) { assert.match(response.body.error, /Vault 在预览后发生变化/); return false; }
      result = response.body; return true;
    }, { timeout: 10000, intervals: [500, 1000, 1500] }).toBe(true);
    if (guarded) {
      assert.ok((await fs.readFile(path.join(vault, 'unused.html'), 'utf8')).includes('Unused export'));
      assert.equal(await fs.readFile(path.join(vault, 'diagram.html'), 'utf8'), html);
      return { guarded, candidatesUnchanged: true };
    }
    assert.equal(result.failed.length, 0); assert.equal(result.moved.length, 1);
    assert.ok((await fs.readFile(path.join(vault, result.moved[0].trashPath), 'utf8')).includes('Unused export'));
    assert.equal(await fs.readFile(path.join(vault, 'diagram.html'), 'utf8'), html); return { moved: result.moved.length, referencedExportKept: true };
  });
  if (process.env.SHALE_EDITOR_JS_SAMPLE) {
    await open('Widget');
    const widget = page.frameLocator('.workspace .main-pane .interactive-js-frame');
    await check('Original note widget keeps page typography and converts into working HTML', async () => {
      await expect(widget.locator('#interactive-root')).toHaveAttribute('data-export-state', 'ready', { timeout: 30000 });
      await expect(widget.locator('[data-shale-math-output] mjx-container')).not.toHaveCount(0);
      await expect(widget.locator('svg text').first()).toBeVisible();
      const color = await widget.locator('svg text').first().evaluate(element => getComputedStyle(element).fill);
      assert.notEqual(color, 'rgb(0, 0, 0)');
      await editor.locator('.cm-block-controls [data-action="convert-html"]').click();
      await expect(editor.locator('.html-attachment-frame')).toHaveCount(1);
      const converted = page.frameLocator('.workspace .main-pane .html-attachment-frame');
      await expect(converted.locator('#interactive-root')).toHaveAttribute('data-export-state', 'ready', { timeout: 30000 });
      await expect(converted.locator('[data-shale-math-output] mjx-container')).not.toHaveCount(0);
      const height = await converted.locator('body').evaluate(body => Math.ceil(body.getBoundingClientRect().height));
      await expect.poll(() => editor.locator('iframe').evaluate(element => Math.ceil(element.getBoundingClientRect().height))).toBe(height);
      await page.screenshot({ path: path.join(output, 'converted-original-widget.png') }); return { color, height, source: await raw() };
    });
  }
  await fs.writeFile(path.join(output, 'checks.json'), JSON.stringify({ checks, scratch, actualSample: !!process.env.SHALE_EDITOR_HTML_SAMPLE }, null, 2));
} finally {
  if (app) { await restoreClipboard(app).catch(() => {}); await app.close().catch(() => {}); }
  if (output !== scratch) await fs.rm(scratch, { recursive: true, force: true });
}
