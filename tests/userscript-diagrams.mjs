import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium, _electron as electron, expect } from '@playwright/test';

// The independent published userscript is an explicit test input, not an app asset.
const [mode, executablePath, userscriptFile] = process.argv.slice(2);
if (!['--chrome', '--desktop'].includes(mode) || !executablePath || !userscriptFile)
  throw new Error('Usage: node tests/userscript-diagrams.mjs <--chrome|--desktop> <executable> <copy-fix.user.js>');
const source = await fs.readFile(userscriptFile, 'utf8');
const name = /^\/\/\s*@name\s+(.+)$/m.exec(source)?.[1];
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 280" width="340" height="280"><rect width="340" height="280" fill="#192533"/><ellipse cx="170" cy="140" rx="95" ry="36" fill="#547cb4"/><text x="90" y="240" fill="white">轨道 d xy &amp; z</text></svg>';
const next = svg.replace('d xy', 'd z²');
const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
const html = `<!DOCTYPE html><meta charset="utf-8"><title>Diagram source fixture</title><style>body{font:16px system-ui;margin:24px;background:#f5f7fa;color:#172330}img,svg{display:block;width:340px;height:280px}[data-math-source] svg{width:16px;height:16px}#stream svg{width:80px;height:80px}.card{display:inline-flex;flex-direction:column;gap:8px;padding:16px;border:1px solid #aaa}button{font:inherit;padding:6px}</style><div data-turn-key="test"><div data-markdown-text-style="assistant-message"><p id="selected">Existing reply selection.</p><div class="card" data-d-component="card"><h3>轨道源码验收</h3><button id="option">切换轨道</button><img id="drawing" data-d-component="svg" src="${uri}"></div><span data-math-source="x"><svg data-d-component="svg"><text>x</text></svg></span><input id="draft" value="Draft stays here"></div></div><div id="stream"></div><script>document.querySelector('#option').onclick=()=>document.querySelector('#drawing').src=${JSON.stringify('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(next))};</script>`;
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), '.agents/shale-diagram-source-'));
let app, browser, run, click, readClipboard, savedClipboard, page;
const restoreClipboard = async () => {
  if (app && savedClipboard) await app.evaluate(({ clipboard }, formats) => {
    clipboard.clear(); for (const [type, bytes] of formats) clipboard.writeBuffer(type, Buffer.from(bytes));
  }, savedClipboard);
};
try {
  if (mode === '--desktop') {
    const profile = path.join(fixture, 'profile'), vault = path.join(fixture, 'vault');
    await fs.mkdir(profile); await fs.mkdir(vault);
    await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], cwd: fixture, env, timeout: 120000 });
    savedClipboard = await app.evaluate(({ clipboard }) => clipboard.availableFormats().map(type => [type, Array.from(clipboard.readBuffer(type))]));
    await app.evaluate(({ session }, html) => session.fromPartition('persist:shale-webviewer').protocol.handle('https', () => new Response(html, { headers: { 'Content-Type': 'text/html' } })), html);
    page = await app.firstWindow(); await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
    await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
    const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
    await page.keyboard.press(`${primary}+p`); await page.locator('.palette-input').fill('内置浏览器：管理用户脚本'); await page.keyboard.press('Enter');
    const settings = page.getByRole('region', { name: '内置浏览器用户脚本' });
    await settings.getByLabel('从文件导入用户脚本').setInputFiles({ name: 'copy-fix.user.js', mimeType: 'text/javascript', buffer: Buffer.from(source) });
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
    run = expression => app.evaluate(({ webContents }, { guest, expression }) => webContents.fromId(guest).executeJavaScript(expression, true), { guest, expression });
    click = async selector => {
      const point = await run(`(()=>{const node=document.querySelector(${JSON.stringify(selector)});node.scrollIntoView({block:'center'});const r=node.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
      await app.evaluate(({ webContents }, { guest, point }) => {
        const contents = webContents.fromId(guest); contents.focus();
        contents.sendInputEvent({ type: 'mouseMove', ...point });
        contents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point });
        contents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point });
      }, { guest, point });
    };
    readClipboard = () => app.evaluate(({ clipboard }) => clipboard.readText());
    assert.equal(await run('navigator.clipboard.writeText("permission check").then(()=>"unexpected success",e=>e.name)'), 'NotAllowedError');
    assert.equal(await page.evaluate(() => document.querySelector('.cgpt-copy-svg-source') === null), true);
  } else {
    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1000, height: 800 } });
    await context.route('https://chatgpt.com/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    page = await context.newPage(); await page.goto('https://chatgpt.com/'); await page.addScriptTag({ content: source });
    run = expression => page.evaluate(expression);
    click = selector => page.locator(selector).click();
    readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
  }
  await expect.poll(() => run('document.querySelectorAll(".cgpt-copy-svg-source").length')).toBe(1);
  await click('.cgpt-copy-svg-source');
  await expect.poll(readClipboard).toBe(svg);
  await click('#option'); await click('.cgpt-copy-svg-source');
  await expect.poll(readClipboard).toBe(next);
  // Real fallback copy must not serialize a stale assistant selection instead.
  await run(`(()=>{document.querySelector('#draft').focus();const r=document.createRange();r.selectNodeContents(document.querySelector('#selected'));const s=getSelection();s.removeAllRanges();s.addRange(r);navigator.clipboard.writeText=async()=>{throw new DOMException('denied','NotAllowedError')};})()`);
  await click('.cgpt-copy-svg-source');
  await expect.poll(() => run('document.querySelector(".cgpt-copy-svg-source").textContent')).toBe('已复制 SVG 源码');
  await expect.poll(readClipboard).toBe(next);
  assert.equal(await run('document.querySelector("#draft").value'), 'Draft stays here');
  assert.equal(await run('getSelection().toString()'), 'Existing reply selection.');
  await run(`document.querySelector('#stream').innerHTML='<div data-d-component="chart"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="5"/></svg></div>'`);
  await expect.poll(() => run('document.querySelectorAll(".cgpt-copy-svg-source").length')).toBe(2);
  await click('#stream .cgpt-copy-svg-source');
  await expect.poll(readClipboard).toContain('<circle');
  const standalone = await readClipboard();
  assert.equal(await run(`new DOMParser().parseFromString(${JSON.stringify(standalone)},'image/svg+xml').querySelector('parsererror')===null`), true);
  assert.match(standalone, /<circle/);
  if (process.env.DIAGRAM_SCREENSHOT) {
    await run('window.scrollTo(0,0)');
    if (app) {
      const image = await app.evaluate(async ({ webContents }, output) => {
        const guest = webContents.getAllWebContents().find(w => w.getURL() === 'https://chatgpt.com/');
        const image = await guest.capturePage(); return image.toPNG().toString('base64');
      }, null);
      await fs.writeFile(process.env.DIAGRAM_SCREENSHOT, Buffer.from(image, 'base64'));
    } else await page.screenshot({ path: process.env.DIAGRAM_SCREENSHOT });
  }
  console.log(`PASS ${mode}: exact SVG, current option, clipboard permission fallback, original selection/draft, streamed native SVG and Markdown host isolation`);
} finally {
  if (app) {
    await restoreClipboard().catch(() => {});
    await app.evaluate(({ app }) => { setImmediate(() => app.quit()); }).catch(() => {});
    await app.close().catch(() => {});
  }
  await browser?.close();
  await fs.rm(fixture, { recursive: true, force: true });
}
