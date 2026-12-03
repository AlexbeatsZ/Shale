import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { restoreClipboard, saveClipboard } from './support/electron-clipboard.mjs';

// External release source is an explicit fixture input, never an app asset.
const [executablePath, userscriptFile] = process.argv.slice(2);
if (!executablePath || !userscriptFile) throw new Error('Usage: node tests/desktop-userscript-formula.mjs <Shale> <published.chatgpt.user.js>');
const source = await fs.readFile(userscriptFile, 'utf8');
const name = /^\/\/\s*@name\s+(.+)$/m.exec(source)?.[1];
const combinedCopy = source.includes('data-cgpt-markdown-copy');
const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const fixture = await fs.mkdtemp(path.join(base, 'shale-userscript-formula-'));
const profile = path.join(fixture, 'profile'), vault = path.join(fixture, 'vault');
await fs.mkdir(profile); await fs.mkdir(vault);
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const tex = String.raw`\begin{aligned}\Delta G=t_-[&\mu_{\ce{H+},1}+\mu_{\ce{Cl-},1}\\&-\mu_{\ce{H+},2}-\mu_{\ce{Cl-},2}]\end{aligned}`;
const html = `<!doctype html><html><head><title>Formula fixture</title></head><body><div data-message-author-role="assistant"><div class="markdown"><p><span class="katex-display"><span class="katex"><math><semantics><mrow><mtext>broken</mtext></mrow><annotation encoding="application/x-tex">${tex.replaceAll('&','&amp;')}</annotation></semantics></math><span class="katex-html" style="color:rgb(204, 0, 0)">\\ce</span></span></span></p></div></div></body></html>`;
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], cwd: fixture, env, timeout: 120000 });
  await app.evaluate(({ session }, html) => session.fromPartition('persist:shale-webviewer').protocol.handle('https', request =>
    new Response(new URL(request.url).hostname === 'chatgpt.com' ? html : '', { headers: { 'Content-Type': 'text/html' } })), html);
  const page = await app.firstWindow();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
  await page.keyboard.press(`${primary}+p`); await page.locator('.palette-input').fill('内置浏览器：管理用户脚本'); await page.keyboard.press('Enter');
  const settings = page.getByRole('region', { name: '内置浏览器用户脚本' });
  await expect(settings).toBeVisible();
  await settings.getByLabel('从文件导入用户脚本').setInputFiles({ name: 'renderer.user.js', mimeType: 'text/javascript', buffer: Buffer.from(source) });
  const entry = settings.locator('.setting-group').filter({ has: page.getByRole('heading', { name, exact: true }) });
  await entry.getByText('匹配、权限与兼容提示', { exact: true }).click();
  await entry.getByRole('checkbox', { name: '已检查当前源码、匹配范围与权限' }).check();
  await entry.getByRole('button', { name: '批准当前版本权限' }).click();
  await entry.getByRole('checkbox', { name: '启用脚本' }).click();
  await expect(entry.getByRole('checkbox', { name: '启用脚本' })).toBeChecked();
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.locator('.workspace').getByRole('button', { name: '打开网页浏览器', exact: true }).click();
  const address = page.locator('.main-pane').getByRole('textbox', { name: '网页地址' });
  await address.fill('https://chatgpt.com/'); await address.press('Enter');
  const guest = await page.locator('.main-pane webview').evaluate(element => element.getWebContentsId());
  const run = expression => app.evaluate(({ webContents }, { guest, expression }) => webContents.fromId(guest).executeJavaScript(expression, true), { guest, expression });
  await expect.poll(() => run('document.querySelectorAll("alr-math .alr-copy-button").length'), { timeout: 30000 }).toBe(2);
  assert.equal(await run('navigator.clipboard.writeText("must be denied").then(()=>"unexpected success",e=>e.name)'), 'NotAllowedError');
  assert.deepEqual(await page.evaluate(() => [document.querySelector('alr-math') === null, document.documentElement.hasAttribute('data-alr-runtime'), typeof window.GM_getValue]), [true, false, 'undefined']);
  await saveClipboard(app);
  const click = async (selector, modifiers = []) => {
    const point = await run(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
    await app.evaluate(({ webContents }, { guest, point, modifiers }) => {
      const contents = webContents.fromId(guest); contents.focus();
      contents.sendInputEvent({ type: 'mouseMove', ...point });
      contents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, modifiers, ...point });
      contents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, modifiers, ...point });
    }, { guest, point, modifiers });
  };
  await click('.alr-copy-button[data-copy-format="wrapped"]');
  const expectedTex = combinedCopy ? '\\[' + tex + '\\]' : tex;
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(expectedTex);
  await click('.alr-copy-button[data-copy-format="raw"]');
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(tex);
  await app.evaluate(({ clipboard }) => clipboard.writeText('pending Alt-click'));
  await click('.alr-copy', ['alt']);
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(expectedTex);
  assert.equal(await run('document.querySelectorAll("textarea").length'), 0);
  if (combinedCopy) {
    assert.equal(await run('document.documentElement.hasAttribute("data-cgpt-markdown-copy")'), true);
    await run(`document.body.insertAdjacentHTML('beforeend', \`
      <article data-turn-key="mixed">
        <div class="markdown" data-message-author-role="assistant">
          <p>Before</p>
          <table><tr><th>Title</th></tr><tr><td>Body</td></tr></table>
          <p>After</p>
        </div>
        <div class="turn-action-controls"><button id="mixed-copy" aria-label="Copy response">Copy</button></div>
      </article>
    \`)`);
    await click('#mixed-copy');
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('Before\n\n| Title |\n| --- |\n| Body |\n\nAfter');
  }
  console.log(`PASS external userscript in packaged WebViewer: exact TeX with clipboard permission denied${combinedCopy ? ', mixed Markdown with table' : ''}, Markdown host remains isolated`);
} finally {
  if (app) {
    await restoreClipboard(app).catch(() => {});
    await app.evaluate(({ app }) => { setImmediate(() => app.quit()); }).catch(() => {});
    await app.close().catch(() => {});
  }
  await fs.rm(fixture, { recursive: true, force: true });
}
