import { resolve } from 'node:path';
import { test, expect } from './test';
import { installFramePresentation } from '../../packages/markdown-core/src/framePresentation';

test('HTML content shrinks, adopts page typography and native math, and survives preceding layout changes', async ({ page }, info) => {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:20px;background:black;min-height:640px}.dil-root{font-family:system-ui;color:black;--dil-text:black}</style></head><body>
    <main class="dil-root"><h3>电极附近的浓度梯度与通量方向</h3>
    <img data-d-component="svg" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><text x="20" y="40" fill="currentColor">电极 c(x)</text><path stroke="currentColor" d="M20 150H580"/><path stroke="#1296a2" d="M20 150L300 60H580"/></svg>')}">
    <math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\alpha+\\text{电极}</annotation></semantics></math>
    <div id="extra" style="height:240px"></div><button onclick="document.querySelector('#extra').remove();this.remove()">收起</button></main></body></html>`;
  await page.route('**/preview.html?*', route => {
    const token = new URL(route.request().url()).searchParams.get('resizeToken');
    return route.fulfill({ contentType: 'text/html', body: html.replace('</body>', () => `<script>(${installFramePresentation.toString()})(${JSON.stringify(token)});</script></body>`) });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { mountHtmlAttachment } = await import('/src/lib/htmlAttachment.ts');
    const host = document.createElement('div'); host.id = 'html-feedback'; host.className = 'theme-dark';
    host.style.cssText = 'width:700px;color:rgb(221,221,221);font:18px "MathJax_Main","MathJax_Math","Noto Serif SC",serif;--text-normal:#ddd;--text-muted:#aaa;--background-primary:#1e1e1e;--background-primary-alt:#252525;background:#1e1e1e';
    document.body.prepend(host); mountHtmlAttachment(host, '/preview.html', '图示', () => {});
  });
  const frame = page.frameLocator('#html-feedback iframe');
  await expect(frame.locator('[data-shale-svg]')).toBeVisible();
  await expect(frame.locator('[data-shale-math-output] mjx-container')).toHaveCount(1);
  await expect.poll(() => frame.locator('body').evaluate(body => getComputedStyle(body).color)).toBe('rgb(221, 221, 221)');
  expect(await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await frame.locator('svg[data-shale-svg] text').evaluate(text => getComputedStyle(text).fill)).toBe('rgb(221, 221, 221)');
  expect(await frame.locator('svg[data-shale-svg] text').evaluate(text => getComputedStyle(text).fontFamily)).toContain('MathJax_Main');
  expect(await frame.locator('svg[data-shale-svg] path').last().getAttribute('stroke')).toBe('#1296a2');
  const height = () => page.locator('#html-feedback iframe').evaluate(frame => frame.getBoundingClientRect().height);
  await expect.poll(height).toBeLessThan(640);
  const before = await height();
  await frame.getByRole('button', { name: '收起' }).click();
  await expect.poll(height).toBeLessThan(before - 200);
  await page.evaluate(() => {
    const host = document.querySelector('#html-feedback')!;
    const space = document.createElement('div'); space.style.height = '150px'; host.before(space); (host as HTMLElement).style.width = '480px';
  });
  await expect(frame.locator('h3')).toBeVisible();
  await expect(frame.locator('[data-shale-math-output] mjx-container')).toHaveCount(1);
  const measured = await frame.locator('body').evaluate(body => Math.ceil(body.getBoundingClientRect().height));
  await expect.poll(height).toBe(measured);
  await page.screenshot({ path: info.outputPath('html-typography.png'), fullPage: true });
});

test('recreated interactive math reuses native output instead of requesting a new render on every operation', async ({ page }) => {
  const math = '<math><semantics><mi>x</mi><annotation encoding="application/x-tex">x+1</annotation></semantics></math>';
  await page.route('**/cached-math.html?*', route => {
    const token = new URL(route.request().url()).searchParams.get('resizeToken');
    const body = `<!doctype html><html><body><div id="math">${math}</div><button>update</button><script>let count=0;document.querySelector('button').onclick=()=>{document.querySelector('#math').innerHTML=${JSON.stringify(math)};document.querySelector('button').dataset.count=String(++count)};(${installFramePresentation.toString()})(${JSON.stringify(token)});</script></body></html>`;
    return route.fulfill({ contentType: 'text/html', body });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { mountHtmlAttachment } = await import('/src/lib/htmlAttachment.ts');
    (window as any).mathRequests = 0;
    window.addEventListener('message', event => { if (event.data?.type === 'shale-frame-math') (window as any).mathRequests++; });
    const host = document.createElement('div'); host.id = 'cached-math'; host.className = 'theme-dark'; document.body.prepend(host);
    mountHtmlAttachment(host, '/cached-math.html', 'Math', () => {});
  });
  const frame = page.frameLocator('#cached-math iframe');
  await expect(frame.locator('[data-shale-math-output] mjx-container')).toHaveCount(1);
  const requests = await page.evaluate(() => (window as any).mathRequests);
  for (let index = 1; index <= 5; index++) {
    await frame.getByRole('button', { name: 'update' }).click();
    await expect(frame.getByRole('button', { name: 'update' })).toHaveAttribute('data-count', String(index));
    await expect(frame.locator('[data-shale-math-output] mjx-container')).toHaveCount(1);
  }
  expect(await page.evaluate(() => (window as any).mathRequests)).toBe(requests);
});


test('portable SVG keeps its declared small width beside text', async ({ page }) => {
  await page.goto('/__render-test');
  const result = await page.evaluate(async url => {
    const { installFramePresentation } = await import(url);
    document.body.innerHTML = `<main class="dil-root"><div style="display:flex"><img data-d-component="svg" style="width:130px" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 160 90'%3E%3Cpath d='M0 0L160 90'/%3E%3C/svg%3E"><span>Visible body text</span></div></main>`;
    installFramePresentation('fixture');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const svg = document.querySelector('svg')!, text = document.querySelector('span')!;
    return { width: svg.getBoundingClientRect().width, textWidth: text.getBoundingClientRect().width };
  }, '/@fs/' + resolve('packages/markdown-core/src/framePresentation.ts').replaceAll('\\', '/'));
  expect(result.width).toBe(130); expect(result.textWidth).toBeGreaterThan(50);
});


test('portable SVG wrapper recovers the declared percentage beside its text column', async ({ page }) => {
  await page.goto('/__render-test');
  const result = await page.evaluate(async url => {
    const { installFramePresentation } = await import(url);
    document.body.innerHTML = `<main class="dil-root"><div class="dil-row" style="display:flex;width:500px"><span style="display:block;width:100%"><svg xmlns="http://www.w3.org/2000/svg" width="44%" viewBox="0 0 152 88" style="width:100%;height:auto"></svg></span><div style="min-width:0;flex:1">Body text beside diagram</div></div></main>`;
    installFramePresentation('fixture');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const svg = document.querySelector('svg')!, text = document.querySelector('.dil-row > div')!;
    return { svgWidth: svg.getBoundingClientRect().width, textWidth: text.getBoundingClientRect().width };
  }, '/@fs/' + resolve('packages/markdown-core/src/framePresentation.ts').replaceAll('\\', '/'));
  expect(result.svgWidth).toBe(220); expect(result.textWidth).toBe(280);
});
