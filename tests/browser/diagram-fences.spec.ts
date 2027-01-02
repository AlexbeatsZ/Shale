import { expect, test } from './test';
import type { Page } from '@playwright/test';
import path from 'node:path';

const { PNG } = require(path.join(path.dirname(require.resolve('playwright-core/package.json')), 'lib/utilsBundle.js'));

const fence = (language: string, body: string) => ['```' + language, body, '```'].join('\n');
const interactive = fence('html', `<div style="height:140px"><input type="range" min="0" max="10" value="0" oninput="document.querySelector('output').value=this.value">
<output></output></div><script>document.querySelector("output").value="ready"</script>`);
const outer = '#diagram-fixture .cm-html-preview.is-rendered iframe.html-attachment-frame';
const content = (page: Page) => page.frameLocator(outer).frameLocator('iframe.agent-html-content');

async function mount(page: Page, source: string, mode: 'answer' | 'note' | 'draft' | 'question' = 'answer', dark = false) {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async ({ source, mode, interactive, dark }) => {
    const { mountMarkdownFragment } = await import('/src/components/MarkdownFragment.tsx');
    const { nonExecutingContext } = await import('/src/lib/renderContext.ts');
    const host = document.createElement('section');
    host.id = 'diagram-fixture'; host.className = dark ? 'theme-dark' : 'theme-light'; host.style.cssText = 'width:600px;background:var(--background-primary)';
    document.body.prepend(host);
    const original = {
      sourcePath: 'diagram.md', allowScriptExecution: true, allowHtmlExecution: true,
      openLink() {}, openMenu() {}, rawUrl: (path: string) => path, files: () => [],
      tags: async () => [], properties: async () => [], propertyTypes: () => ({}),
      setPropertyType: async () => ({}), renderEmbed: async () => null,
    };
    const context = mode === 'note' ? original : { ...nonExecutingContext({ ...original, renderEmbed: async () => ({
      path: 'nested.md', context: { ...original, agentHtmlPreview: true, sourcePath: 'nested.md' },
      read: () => ({ source: interactive, from: 0 }), subscribe: () => () => {},
    }) }), agentHtmlPreview: mode !== 'question', answerMode: mode === 'answer' ? 'saved' : undefined };
    mountMarkdownFragment(host, source, { id: 'diagram.md', mode: mode === 'draft' ? 'live' : 'reading', context });
  }, { source: 'intro\n\n' + source, mode, interactive, dark });
  await expect(page.locator('#diagram-fixture .cm-editor').first()).toBeVisible();
}

test('answer tables share the parent editor for text and formulas without losing rich cells', async ({page}) => {
  const rows = Array.from({length:7}, (_,i) => '| ' + i + ' | \\(d^' + (i+2) + '\\) | 轨道 |');
  await mount(page, ['| 数 | 电子排布 | 说明 |','|---|---|---|',...rows,'| 9 | $x$ | **加粗** |'].join('\n'));
  const table = page.locator('#diagram-fixture .cm-table');
  await expect(table.locator('.cm-answer-cell mjx-container')).toHaveCount(8);
  await expect(table.locator('.cm-editor')).toHaveCount(1);
  await expect(table.locator('.cm-strong')).toHaveText('加粗');
  await expect(table.locator('.cm-answer-cell [data-render-pending]')).toHaveCount(0);
});

test('SVG stays an inert image, preserves local gradients and tracks the document surface', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://example.invalid/**', route => { requests.push(route.request().url()); return route.abort(); });
  const svg = `<svg width="200" height="80" onload="alert(1)"><style>@import "https://example.invalid/style"</style>
    <defs><linearGradient id="tone"><stop stop-color="#f00"/></linearGradient></defs>
    <rect width="200" height="80" fill="url(#tone)"/><script>alert(1)</script><animate dur="1s"/>
    <image href="https://example.invalid/image"/><use href="https://example.invalid/drawing"/>
    <foreignObject><div>unsafe</div></foreignObject></svg>`;
  await mount(page, [fence('svg', svg), fence('svg', '<svg><broken></svg>'), fence('mermaid', 'flowchart TD\nA-->B')].join('\n\n'));
  const image = page.locator('#diagram-fixture .cm-svg-diagram > img');
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(200);
  const xml = decodeURIComponent((await image.getAttribute('src'))!);
  expect(xml).toContain('url(#tone)');
  expect(xml).not.toMatch(/onload|script|foreignObject|example.invalid|animate/);
  await expect(page.locator('#diagram-fixture .cm-svg-diagram > pre')).toHaveText('<svg><broken></svg>');
  await expect(page.locator('#diagram-fixture .cm-mermaid > div > svg')).toBeVisible();
  await expect(image).toHaveCSS('filter', 'none');
  await page.locator('#diagram-fixture').evaluate(host => {
    host.className = 'theme-dark'; host.style.background = '#1e1e1e';
  });
  await expect(image).not.toHaveCSS('filter', 'none');
  expect(requests).toEqual([]);
});

test('canvas snapshots the document foreground before its first draw', async ({page})=>{
  await mount(page, fence('html', `<canvas width="1" height="1"></canvas><script>
    const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d');
    canvas.dataset.first=getComputedStyle(canvas).color;
    ctx.fillStyle=canvas.dataset.first;ctx.fillRect(0,0,1,1);
    </script>`), 'answer', true);
  const canvas=content(page).locator('canvas');
  await expect(content(page).locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(canvas).toHaveAttribute('data-first', /rgb/);
  expect(Number((await canvas.getAttribute('data-first'))!.match(/\d+/)![0])).toBeGreaterThan(140);
  expect(await canvas.getAttribute('data-first')).toBe(await canvas.evaluate(el=>getComputedStyle(el).color));
});

test('only closed HTML answer fences run offline, without the widget bridge', async ({ page }) => {
  await mount(page, [interactive, fence('js-widget', 'container.textContent="widget";'), '```html\n<p>unfinished'].join('\n\n'));
  await expect(page.locator('#diagram-fixture iframe')).toHaveCount(1);
  await expect(page.locator(outer)).toHaveAttribute('sandbox', 'allow-scripts');
  const frame = content(page);
  await expect(frame.locator('output')).toHaveText('ready');
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(() => page.locator(outer).evaluate(el => el.clientHeight)).toBe(140);
  const slider = frame.locator('input');
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + 7, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(frame.locator('output')).toHaveText('10');
  await page.locator('#diagram-fixture').evaluate(host => { host.className = 'theme-dark'; });
  await expect(frame.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(frame.locator('html')).toHaveCSS('color-scheme','normal');
  await expect(frame.locator('body')).toHaveCSS('color-scheme','dark');
  await page.locator(outer).evaluate(el => { el.parentElement!.style.background = 'rgb(9, 12, 19)'; });
  const { data, width, height } = PNG.sync.read(await page.locator(outer).screenshot());
  const offset = ((height - 12) * width + width - 12) * 4;
  expect([...data.subarray(offset, offset + 3)]).toEqual([9, 12, 19]);
  await expect(frame.locator('output')).toHaveText('10');
  expect(await frame.locator('body').evaluate(() => [window.origin, typeof window.shaleDesktop, typeof RTCPeerConnection])).toEqual(['null', 'undefined', 'undefined']);
});

test('ordinary notes still require a click and questions and drafts stay inert', async ({ page }) => {
  await mount(page, interactive, 'note');
  await expect(page.locator(outer)).toHaveCount(0);
  await page.locator('#diagram-fixture .cm-html-render-btn').click();
  await expect(page.frameLocator(outer).locator('output')).toHaveText('ready');
  for (const mode of ['question', 'draft'] as const) {
    await mount(page, interactive, mode);
    await expect(page.locator('#diagram-fixture iframe, #diagram-fixture .cm-html-render-btn')).toHaveCount(0);
  }
});

test('transcluded notes cannot inherit the answer preview or enable HTML attachments', async ({ page }) => {
  await mount(page, '![[nested.md]]\n\n![[diagram.html]]');
  await expect(page.locator('#diagram-fixture .cm-note-embed')).toContainText('output');
  await expect(page.locator('#diagram-fixture iframe, #diagram-fixture .cm-html-render-btn')).toHaveCount(0);
});

test('answer previews can load declared resources and Workers without a host bridge', async ({ page }) => {
  const requests: string[] = [];
  await page.route('https://example.invalid/**', async route => {
    requests.push(route.request().url());
    if (route.request().url().endsWith('/chart.js'))
      return route.fulfill({ contentType: 'application/javascript', body: 'window.externalChartLoaded = true;' });
    if (route.request().url().endsWith('/data'))
      return route.fulfill({ contentType: 'application/json', body: '{"value":42}' });
    return route.abort();
  });
  await mount(page, fence('html', `<script src="https://example.invalid/chart.js"></script>
    <div id="state">pending</div><script>(async () => {
      const worker = new Worker(URL.createObjectURL(new Blob(['postMessage("worker-ok")'], { type: 'text/javascript' })));
      worker.onmessage = event => document.body.dataset.worker = event.data;
      const response = await fetch('https://example.invalid/data');
      document.body.dataset.data = String((await response.json()).value);
      document.body.dataset.external = String(window.externalChartLoaded === true);
      document.body.dataset.host = String(typeof window.shaleDesktop);
      try { window.parent.document.body.dataset.escaped = 'yes'; }
      catch { document.body.dataset.parent = 'blocked'; }
      document.querySelector('#state').textContent = 'ready';
    })()</script>`));
  const frame = content(page);
  await expect(frame.locator('#state')).toHaveText('ready');
  await expect(frame.locator('body')).toHaveAttribute('data-external', 'true');
  await expect(frame.locator('body')).toHaveAttribute('data-data', '42');
  await expect(frame.locator('body')).toHaveAttribute('data-worker', 'worker-ok');
  await expect(frame.locator('body')).toHaveAttribute('data-host', 'undefined');
  await expect(frame.locator('body')).toHaveAttribute('data-parent', 'blocked');
  expect(await frame.locator('body').evaluate(() => window.origin)).toBe('null');
  expect(requests).toEqual(['https://example.invalid/chart.js', 'https://example.invalid/data']);
});

test('photochemistry labels use actual MathJax boxes in the four diagram surfaces', async ({ page }) => {
  const formula = String.raw`$\dfrac{\dfrac{k_{\mathrm{IC}}}{k_{\mathrm F}}}{1+\dfrac{1}{x}}$`;
  const drawing = '<svg viewBox="0 0 600 90" width="100%" font-family="sans-serif"><text x="30" y="55">能量</text><text x="300" y="55" text-anchor="middle">激发态 $S_1$</text></svg>';
  await mount(page, [
    fence('mermaid', 'flowchart LR\nA["基态 $S_0$"] -->|"荧光 ' + formula + '"| B["' + formula + '"]'),
    fence('svg', drawing),
    fence('html', '<div>光子 $h\\nu$ <code>$not$</code></div>' + drawing),
    fence('python', 'print("$S_0$")'),
  ].join('\n\n'));
  const diagram = page.locator('#diagram-fixture .cm-mermaid');
  await expect(diagram.locator('.pele-math')).toHaveCount(3, {timeout: 15000});
  for (const selector of ['.pele-edge-label', '.pele-node:last-child']) {
    const item = diagram.locator(selector);
    const box = (await item.locator(':scope > rect').boundingBox())!;
    const math = (await item.locator('.pele-math > svg').boundingBox())!;
    expect(math.height).toBeGreaterThan(30);
    expect(math.y).toBeGreaterThanOrEqual(box.y - 0.5);
    expect(math.y + math.height).toBeLessThanOrEqual(box.y + box.height + 0.5);
    expect(math.width).toBeLessThan(box.width);
  }
  const standalone = page.frameLocator('#diagram-fixture .cm-svg-diagram iframe');
  const html = content(page);
  for (const frame of [standalone, html]) {
    await expect(frame.locator('[data-shale-label] mjx-container')).toBeVisible();
    await expect(frame.locator('text').first()).toHaveCSS('font-family', /MathJax_Main/i);
    await expect(frame.locator('[data-shale-label]')).toHaveCSS('font-family', /MathJax_Main/i);
  }
  await expect(html.locator('mjx-container')).toHaveCount(2);
  await expect(html.locator('code')).toHaveText('$not$');
  await expect(page.locator('#diagram-fixture')).toContainText('print("$S_0$")');
  await page.locator('#diagram-fixture').screenshot({ path: test.info().outputPath('photochemistry.png') });
  await page.locator('#diagram-fixture').evaluate(el => el.style.setProperty('--font-text-size','22px'));
  await expect(standalone.locator('text').first()).toHaveCSS('font-size','22px');
  await expect(diagram.locator('svg.pele')).toHaveCSS('font-size','22px');
});

test('formula labels track vault macros and dynamic SVG text without running SVG scripts', async ({ page }) => {
  const svg = String.raw`<svg viewBox="0 0 480 100"><text x="60" y="52">$\diagramTest$</text><script>document.body.id='bad'</script></svg>`;
  await mount(page, [
    fence('mermaid', String.raw`flowchart LR
A["$\diagramTest$"] -->|"吸收 $h\nu$"| B["$\diagramTest$"]`),
    fence('svg', svg),
    fence('html', String.raw`<p>$\diagramTest$</p>` + svg.replace(/<script>.*<\/script>/, '')),
  ].join('\n\n'));
  const html = content(page), standalone = page.frameLocator('#diagram-fixture .cm-svg-diagram iframe');
  const chart = page.locator('#diagram-fixture .pele-node .pele-math');
  await expect(chart).toHaveCount(2, { timeout: 15000 });
  await page.evaluate(async () => {
    const { prepareMathProfile } = await import('/src/lib/mathPreamble.ts');
    const { activateMathProfile } = await import('/src/lib/mathjax.ts');
    await activateMathProfile(await prepareMathProfile({ preamble: String.raw`\newcommand{\diagramTest}{\frac{a}{b}}` }));
  });
  await expect(chart.locator('[data-mml-node="mfrac"]')).toHaveCount(2);
  await expect(standalone.locator('body')).not.toHaveAttribute('id','bad');
  await expect(standalone.locator('[data-mml-node="mfrac"]')).toHaveCount(1);
  await expect(html.locator('[data-mml-node="mfrac"]')).toHaveCount(2);
  await html.locator('svg > text').first().evaluate(node => { node.textContent = '基态 $S_0$'; });
  await expect(html.locator('[data-shale-label] mjx-container')).toHaveAttribute('aria-label', 'S_0');
  await expect(html.locator('[data-shale-label]')).toHaveCount(1);
});

test('local SVG attachments keep image sizing while projecting TeX in isolation', async ({ page }) => {
  await page.route('**/api/files/content?*', r => r.fulfill({ contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 70"><text x="20" y="40">振动 $v=1$</text></svg>' }));
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { bindSvgAttachment } = await import('/src/lib/svgDiagram.ts');
    const host = document.createElement('div'), image = document.createElement('img');
    host.id = 'saved-chart'; host.style.position = 'relative';
    image.src = '/api/files/content?path=diagram.svg&raw=1'; image.width = 300;
    host.append(image); document.body.prepend(host);
    bindSvgAttachment(host, image);
  });
  const frame = page.locator('#saved-chart iframe');
  await expect(frame.contentFrame().locator('mjx-container')).toHaveAttribute('aria-label', 'v=1');
  await expect(frame).toHaveCSS('width', '300px');
  await page.locator('#saved-chart img').evaluate((img: HTMLImageElement) => img.width = 240);
  await expect(frame).toHaveCSS('width', '240px');
});

test('SVG use instances typeset definition labels at each origin without duplicating IDs', async ({ page }) => {
  await mount(page, fence('svg', `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 600 240">
    <defs>
      <g id="levels" fill="currentColor"><path id="axis" d="M0 0H100"/>
        <g font-size="15"><text x="115" y="4">$S_2$</text></g></g>
      <symbol id="energy" viewBox="0 0 100 40"><text data-shale-math="E" x="25" y="24">E</text></symbol>
      <g id="combined"><use href="#levels"/><use href="#energy" y="20" width="100" height="40"/></g>
      <path id="plain" d="M0 160H500"/>
      <text id="unused">$T_1$</text>
    </defs>
    <g transform="translate(20 40)"><use href="#levels"/></g>
    <use xlink:href="#levels" transform="translate(200 10)" x="20" y="30"/>
    <use href="#combined" x="20" y="120"/>
    <use href="#plain"/>
  </svg>`));
  const frame = page.frameLocator('#diagram-fixture .cm-svg-diagram iframe');
  const math = frame.locator('[data-shale-label] mjx-container');
  await expect(math).toHaveCount(4, {timeout:15000});
  await expect(frame.locator('defs [data-shale-label]')).toHaveCount(0);
  await expect(frame.locator('#axis')).toHaveCount(1);
  await expect(frame.locator('use[href="#plain"]')).toHaveCount(1);
  const boxes = await math.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
  const scale = await frame.locator('svg[viewBox="0 0 600 240"]').evaluate(el => el.getBoundingClientRect().width / 600);
  expect(Math.abs(boxes[1].x - boxes[0].x - 200 * scale)).toBeLessThan(1);
  expect(Math.abs(boxes[1].y - boxes[0].y)).toBeLessThan(1);
  expect(Math.abs(boxes[2].y - boxes[0].y - 80 * scale)).toBeLessThan(1);
  await page.locator('#diagram-fixture').evaluate(el => {
    el.className = 'theme-dark'; el.style.setProperty('--font-text-size','24px');
  });
  await expect(frame.locator('[data-shale-label]').first()).toHaveCSS('font-size', '20px');
  await expect(math).toHaveCount(4, {timeout:15000});
});

test('diagram math survives a hidden draft re-render', async ({page}) => {
  await mount(page, fence('mermaid', 'flowchart LR\nA["第一激发单重态 $S_1$"] -->|"荧光 $k_{F}$"| B["$S_0$"]'), 'draft');
  const host = page.locator('#diagram-fixture');
  const diagram = host.locator('.cm-mermaid');
  await expect(diagram.locator('.pele-math')).toHaveCount(3);
  await host.evaluate(el => {
    el.style.display = 'none';
    el.style.setProperty('--font-text-size','23px');
  });
  await expect(diagram.locator('svg.pele')).toHaveCSS('font-size','23px');
  await host.evaluate(el => { el.style.display = ''; });
  await expect(diagram.locator('.pele-math')).toHaveCount(3);
  await expect(diagram).not.toContainText('$$');
});
