import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const [executablePath, sample] = process.argv.slice(2);
if (!executablePath || !sample) throw new Error('Pass a signed application and an HTML sample');
const scratch = await fs.mkdtemp('/tmp/.agents/shale-html-layout-');
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(vault); await fs.mkdir(path.join(profile, 'server-data'), { recursive: true });
await fs.copyFile(sample, path.join(vault, 'sample.html'));
await fs.writeFile(path.join(vault, 'Layout.md'), '![[sample.html|#width=235#height=300]] ^html-layout-example\n\nend');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
await fs.writeFile(path.join(profile, 'server-data/uistate.json'), JSON.stringify({ tabs: [{ path: 'Layout.md' }], activePath: 'Layout.md' }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', '--shale-test-background'], env });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1350, height: 900 });
  const content = page.locator('.main-pane [data-document-id="Layout.md"] .cm-content').first();
  await expect(content).toBeVisible({ timeout: 60000 });
  await content.evaluate(element => { const view = element.cmTile.root.view; view.dispatch({ selection: { anchor: view.state.doc.length } }); });
  const wrap = page.locator('.main-pane .cm-html-attachment'), frame = wrap.frameLocator('iframe');
  await expect(frame.locator('.dil-root')).toBeVisible({ timeout: 30000 });
  await expect(wrap.locator('.cm-html-content')).toHaveCSS('height', '300px');
  const font = await content.evaluate(node => getComputedStyle(node).fontSize);
  const text = frame.locator('strong:visible,d-text:visible,.dil-text:visible').filter({ hasText: /\S/ }).first(); await expect(text).toBeVisible(); await expect(text).toHaveCSS('font-size', font);
  const read = () => frame.locator('body').evaluate(body => ({ width: body.getBoundingClientRect().width,
    height: body.getBoundingClientRect().height, background: getComputedStyle(body).backgroundColor,
    textNodes: body.querySelectorAll('d-text,.dil-text').length, grids: [...body.querySelectorAll('.dil-grid')].map(node => getComputedStyle(node).gridTemplateColumns) }));
  const narrow = await read(); assert.ok(narrow.textNodes > 0); assert.equal(narrow.background, 'rgba(0, 0, 0, 0)');
  const firstText = await text.boundingBox(), viewport = await wrap.locator('.cm-html-content').boundingBox();
  assert.ok(firstText.y < viewport.y + viewport.height && firstText.y + firstText.height > viewport.y, 'The first real text must be visible inside the explicit-height viewport');
  const id = page.locator('.main-pane .cm-blockid'); const box = await id.boundingBox(); assert.ok(box.width > 100 && box.height < 40);
  await content.evaluate(element => { const view = element.cmTile.root.view; const source = view.state.doc.toString(); view.dispatch({ changes: { from: 0, to: source.length, insert: source.replace('#width=235', '#width=700') } }); });
  await expect.poll(async () => (await read()).width).toBe(700);
  await expect(text).toHaveCSS('font-size', font);
  const wide = await read(); assert.ok(wide.height < narrow.height, 'HTML text must reflow rather than scale or remain stuck in a narrow column');
  const receipt = { narrow, wide, font, explicitHeight: 300, horizontalId: true, sourceWasCopiedReadOnly: true };
  if (process.env.SHALE_HTML_LAYOUT_OUTPUT) {
    await fs.mkdir(process.env.SHALE_HTML_LAYOUT_OUTPUT, { recursive: true });
    await page.screenshot({ path: path.join(process.env.SHALE_HTML_LAYOUT_OUTPUT, 'html-layout.png') });
    await fs.writeFile(path.join(process.env.SHALE_HTML_LAYOUT_OUTPUT, 'checks.json'), JSON.stringify(receipt, null, 2));
  }
  console.log('PASS actual HTML layout, fonts, width reflow, height and ID', JSON.stringify(receipt));
} finally { await app?.close().catch(() => {}); await fs.rm(scratch, { recursive: true, force: true }); }
