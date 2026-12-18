import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { makePdfFixture } from './browser/fixtures/pdf.ts';

const [executablePath] = process.argv.slice(2);
if (!executablePath) throw new Error('Pass the fixed-certificate signed application executable');
const temporary = path.join(os.tmpdir(), '.agents'); await fs.mkdir(temporary, { recursive: true });
const directory = await fs.mkdtemp(path.join(temporary, 'shale-document-colors-'));
const vault = path.join(directory, 'vault'), profile = path.join(directory, 'profile');
const output = path.resolve(process.env.SHALE_COLOR_OUTPUT ?? path.join(directory, 'evidence'));
await fs.mkdir(vault); await fs.mkdir(profile); await fs.mkdir(output, { recursive: true });
const paper = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="64"><rect width="160" height="64" fill="white"/><path d="M30 40L55 25L80 40L105 25" fill="none" stroke="black" stroke-width="2"/><path d="M110 25H130" stroke="#e22" stroke-width="2"/><circle cx="138" cy="25" r="4" fill="#26c"/></svg>';
const source = '# 反应速率\n\n正文、`内联代码`、==高亮 $x^2$==。\n\n![[paper.svg|反应示意#width=160#dark]]\n\n| 表头 | 说明 |\n| --- | --- |\n| 速率 | $k$ |\n\n> [!info] 反应机理\n> ![[paper.svg|反应示意#width=160#dark]]\n>\n> ```text\n> k = A exp(−Ea/RT)\n> ```\n>\n> ```mermaid\n> flowchart LR\n> A[反应物] --> B[产物]\n> ```\n\n> [!proof] 推导\n> 温度升高时，越过势垒的粒子比例增大。\n\n```mermaid\nflowchart LR\nA[反应物] --> B[产物]\n```\n\n![[片段]]\n\nend';
await fs.writeFile(path.join(vault, '反应速率.md'), source);
await fs.writeFile(path.join(vault, '片段.md'), '# 片段\n\n嵌入内容与正文共用页面配色。');
await fs.writeFile(path.join(vault, 'paper.svg'), paper);
await fs.writeFile(path.join(vault, 'paper.pdf'), makePdfFixture({ pages: ['Paper'], outline: false }));
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const checks = [];
let app;
try {
  app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], cwd: directory, env, timeout: 120000 });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1460, height: 1600 });
  await expect(page.locator('.workspace-launcher')).toBeVisible({ timeout: 60000 });
  const primary = process.platform === 'darwin' ? 'Meta' : 'Control';
  const open = async name => {
    await page.keyboard.press(primary + '+o'); await page.locator('.palette-input').fill(name);
    await page.locator('.palette-item').filter({ hasText: name }).first().click();
    await expect(page.locator('.palette-backdrop')).toHaveCount(0);
  };
  const theme = async (mode, seed) => {
    await page.evaluate(({ mode, seed }) => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: {
      theme: 'shale-' + mode, themeColorSource: 'custom', themeSeed: seed,
    } } })), { mode, seed });
    await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + mode));
    await expect.poll(() => page.locator('#shale-dynamic-theme').textContent()).toContain('--md-sys-color-primary:');
  };
  const pixel = async (locator, center = false) => {
    const png = await locator.screenshot();
    return page.evaluate(async ({ encoded, center }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + encoded; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
      const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(center ? Math.floor(img.width / 2) : 10, 10, 1, 1).data].slice(0, 3);
    }, { encoded: png.toString('base64'), center });
  };
  const closePixel = (actual, expected, label) => assert.ok(actual.every((v, i) => Math.abs(v - expected[i]) <= 1), `${label}: ${actual} != ${expected}`);
  await open('反应速率');
  const document = page.locator('.workspace .main-pane [data-document-id="反应速率.md"]');
  await expect(document.locator('.md-callout')).toHaveCount(2);
  await expect(document.locator('[data-render-pending]')).toHaveCount(0, { timeout: 30000 });
  for (const mode of ['dark', 'light']) {
    const dark = mode === 'dark', values = dark ? [30, 37, 44] : [255, 250, 245];
    let firstUi;
    for (const seed of ['#456b55', '#7855a4', '#cc590c']) {
      await theme(mode, seed);
      // Theme tokens update before the Callout configuration re-resolves its
      // CSS-derived defaults. Wait for that public result before sampling.
      await expect(document.locator('.cm-callout-type').first()).toHaveCSS('color', dark ? 'rgb(2, 122, 255)' : 'rgb(8, 109, 221)');
      const palette = await document.evaluate(el => {
        const style = getComputedStyle(el), editor = el.querySelector('.cm-editor');
        const swatch = value => { const n = document.createElement('span'); n.style.color = value; el.append(n); const result = getComputedStyle(n).color; n.remove(); return result; };
        return { page: getComputedStyle(editor).backgroundColor, text: getComputedStyle(editor).color,
          callout: getComputedStyle(el.querySelector('.md-callout-spacing'), '::after').backgroundColor,
          nested: swatch(style.getPropertyValue('--document-nested-surface')),
          nestedCode: getComputedStyle(el.querySelector('.md-callout .cm-code,.md-callout .md-code')).backgroundColor,
          accent: swatch(style.getPropertyValue('--text-accent')),
          primary: swatch(style.getPropertyValue('--md-sys-color-primary')),
          neutralTokens: [0,5,10,20,25,30,35,40,50,60,70,100].map(n => style.getPropertyValue('--color-base-' + String(n).padStart(2,'0')).trim()),
          border: style.getPropertyValue('--document-border').trim(),
          header: getComputedStyle(el.querySelector('.cm-table th')).backgroundColor,
          ui: getComputedStyle(document.querySelector('.workspace')).backgroundColor,
          marker: getComputedStyle(el.querySelector('.cm-callout-type')).color,
          proof: getComputedStyle(el.querySelectorAll('.cm-callout-type')[1]).color,
          highlight: style.getPropertyValue('--text-highlight-bg').trim(),
          diagram: [...el.querySelectorAll('.pele-node > rect')].map(n => getComputedStyle(n).fill),
          embed: [...el.querySelectorAll('.markdown-embedded-view > .cm-editor')].map(n => getComputedStyle(n).backgroundColor) };
      });
      assert.equal(palette.page, `rgb(${values[0]}, ${values[0]}, ${values[0]})`);
      assert.equal(palette.callout, `rgb(${values[1]}, ${values[1]}, ${values[1]})`);
      assert.equal(palette.nested, `rgb(${values[2]}, ${values[2]}, ${values[2]})`);
      assert.equal(palette.nestedCode, palette.nested);
      assert.equal(palette.accent, palette.primary);
      assert.equal(palette.text, dark ? 'rgb(218, 218, 218)' : 'rgb(34, 34, 34)');
      assert.equal(palette.header, dark ? 'rgb(38, 38, 38)' : 'rgb(246, 246, 246)');
      assert.equal(palette.marker, dark ? 'rgb(2, 122, 255)' : 'rgb(8, 109, 221)');
      assert.equal(palette.proof, 'rgb(34, 197, 94)');
      assert(palette.embed.every(c => c === 'rgba(0, 0, 0, 0)'));
      assert(palette.diagram.includes(`rgb(${values[1]}, ${values[1]}, ${values[1]})`));
      assert(palette.diagram.includes(`rgb(${values[2]}, ${values[2]}, ${values[2]})`));
      if (firstUi) { assert.notEqual(palette.ui, firstUi); assert.deepEqual(palette.neutralTokens, checks.find(c => c.mode === mode).palette.neutralTokens); }
      else firstUi = palette.ui;
      const images = document.locator('.cm-image-wrap[data-image-dark] > img');
      await expect(images).toHaveCount(2);
      const bodyPixel = await pixel(images.nth(0)), calloutPixel = await pixel(images.nth(1));
      closePixel(bodyPixel, [values[0], values[0], values[0]], mode + ' body white');
      // Existing light-mode policy leaves source images untouched.
      closePixel(calloutPixel, dark ? [37, 37, 37] : [255, 255, 255], mode + ' Callout white');
      checks.push({ mode, seed, palette, bodyPixel, calloutPixel });
    }
    await page.screenshot({ path: path.join(output, 'document-' + mode + '.png') });
  }
  // The floating right sidebar covers the status controls while open.
  await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
  for (const [name, mode] of [['阅读视图','reading'], ['源码模式','source'], ['实时预览','live']]) {
    await page.getByRole('button', { name: /— 切换视图/ }).click();
    await page.getByRole('menuitemcheckbox', { name, exact: true }).click();
    await expect(document).toHaveAttribute('data-mode', mode);
    await expect(document.locator('> .cm-editor')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    if (mode !== 'source') await expect(document.locator('.md-callout')).toHaveCount(2);
  }
  const settings = page.locator('.settings-modal');
  const appearance = async () => {
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await settings.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click();
  };
  await appearance();
  const modeSelect = settings.getByRole('combobox', { name: '基础颜色', exact: true });
  await modeSelect.selectOption('shale-light');
  const editor = document.locator('> .cm-editor');
  await settings.locator('input[aria-label="浅色页面"]').fill('#f8f4e8');
  await expect(editor).toHaveCSS('background-color', 'rgb(248, 244, 232)');
  await settings.locator('input[aria-label="深色页面"]').fill('#182028');
  await expect(settings.locator('.page-color-preview').last()).toHaveCSS('background-color', 'rgb(24, 32, 40)');
  await settings.locator('.page-color-preview').last().scrollIntoViewIfNeeded();
  await settings.screenshot({ path: path.join(output, 'page-settings.png') });
  await modeSelect.selectOption('shale-dark');
  await expect(editor).toHaveCSS('background-color', 'rgb(24, 32, 40)');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(document.locator('.md-callout .cm-code,.md-callout .md-code').first()).toHaveCSS('background-color', 'rgb(38, 46, 54)');
  const papers = document.locator('.cm-image-wrap[data-image-dark] > img');
  closePixel(await pixel(papers.first()), [24, 32, 40], 'custom page white');
  closePixel(await pixel(papers.last()), [31, 39, 47], 'custom Callout white');
  await page.screenshot({ path: path.join(output, 'custom-dark.png') });
  await appearance();
  await expect(settings.locator('input[aria-label="浅色页面"]')).toHaveValue('#f8f4e8');
  await settings.getByRole('button', { name: '深色页面恢复默认' }).click();
  await expect(editor).toHaveCSS('background-color', 'rgb(30, 30, 30)');
  await modeSelect.selectOption('shale-light');
  await expect(editor).toHaveCSS('background-color', 'rgb(248, 244, 232)');
  await settings.getByRole('button', { name: '浅色页面恢复默认' }).click();
  await expect(editor).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  checks.push({ customPageColors: true });
  await theme('dark', '#7855a4');
  const custom = await page.addStyleTag({ content: '.theme-dark .md-callout-spacing { --document-surface: #26313b; }' });
  const image = document.locator('.md-callout .cm-image-wrap[data-image-dark] > img');
  await expect.poll(() => image.evaluate(el => getComputedStyle(el).filter)).toContain('url(');
  closePixel(await pixel(image), [38, 49, 59], 'colored Callout white');
  checks.push({ coloredCalloutWhite: await pixel(image) });
  await custom.evaluate(el => el.remove());
  await page.emulateMedia({ media: 'print' });
  for (const img of await document.locator('.cm-image-wrap[data-image-dark] > img').all()) await expect(img).toHaveCSS('filter', 'none');
  await page.emulateMedia({ media: 'screen' });
  await open('paper.pdf');
  const canvas = page.locator('.workspace .main-pane .pdf-page-paint canvas').first();
  await expect(canvas).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.workspace .main-pane .pdf-page-surface').first()).toHaveClass(/is-ready/);
  await expect(page.locator('.workspace .main-pane .pdf-page-surface').first()).toHaveAttribute('data-pdf-dark', 'true');
  // Under default dark page (#1e1e1e), .pdf-pages follows the page color rather than the purple theme surface.
  await expect(page.locator('.workspace .main-pane .pdf-pages')).toHaveCSS('background-color', 'rgb(30, 30, 30)');
  await expect.poll(() => canvas.evaluate(el => getComputedStyle(el).filter)).toContain('invert(');
  const pdfPaper = await page.locator('.workspace .main-pane .pdf-pages').evaluate(el => getComputedStyle(el).backgroundColor.match(/[\d.]+/g).slice(0,3).map(Number));
  // The PDF extends under the floating sidebars; sample its exposed center.
  closePixel(await pixel(canvas, true), pdfPaper, 'PDF default page white');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { pageColorDark: '#182028' } } })));
  await expect(page.locator('.workspace .main-pane .pdf-pages')).toHaveCSS('background-color', 'rgb(24, 32, 40)');
  await expect.poll(() => canvas.evaluate(el => getComputedStyle(el).filter)).toContain('url(');
  closePixel(await pixel(canvas, true), [24, 32, 40], 'PDF custom page white');
  checks.push({ pdfPaper, pdfWhite: await pixel(canvas, true) });
  await fs.writeFile(path.join(output, 'checks-native.json'), JSON.stringify(checks, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, themes: 6, checks: checks.length, output }));
} catch (error) {
  if (app) { const page = await app.firstWindow(); await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {}); }
  throw error;
} finally {
  if (app) await Promise.all([app.waitForEvent('close', { timeout: 25000 }), app.evaluate(({ app }) => { setImmediate(() => app.quit()); })]).catch(() => app.close());
  await fs.rm(directory, { recursive: true, force: true });
}
