import { expect, test } from './test';
import type { Page } from '@playwright/test';

const fence = (language: string, body: string) => ['```' + language, body, '```'].join('\n');
const interactive = fence('html', `<div style="height:140px"><input type="range" min="0" max="10" value="0" oninput="document.querySelector('output').value=this.value">
<output></output></div><script>document.querySelector("output").value="ready"</script>`);
const outer = '#diagram-fixture .cm-html-preview.is-rendered iframe.html-attachment-frame';
const content = (page: Page) => page.frameLocator(outer).frameLocator('iframe.agent-html-content');

async function mount(page: Page, source: string, mode: 'answer' | 'note' | 'draft' | 'question' = 'answer') {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async ({ source, mode, interactive }) => {
    const { mountMarkdownFragment } = await import('/src/components/MarkdownFragment.tsx');
    const { nonExecutingContext } = await import('/src/lib/renderContext.ts');
    const host = document.createElement('section');
    host.id = 'diagram-fixture'; host.className = 'theme-light'; host.style.cssText = 'width:600px;background:white';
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
    }) }), agentHtmlPreview: mode !== 'question' };
    mountMarkdownFragment(host, source, { id: 'diagram.md', mode: mode === 'draft' ? 'live' : 'reading', context });
  }, { source: 'intro\n\n' + source, mode, interactive });
  await expect(page.locator('#diagram-fixture .cm-editor').first()).toBeVisible();
}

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

test.describe('answer navigation policy', () => {
  test.use({ expectedErrors: ["connect-src 'none'", "frame-src 'none'", "Fetch API cannot load https://example.invalid/data"] });
  test('blocks outgoing requests and self-navigation', async ({ page }) => {
    const requests: string[] = [];
    await page.route('https://example.invalid/**', route => { requests.push(route.request().url()); return route.abort(); });
    await mount(page, fence('html', `<script src="https://example.invalid/code"></script>
      <button onclick="location.href='https://example.invalid/redirect'">go</button>
      <script>fetch('https://example.invalid/data').catch(() => document.body.dataset.blocked = 'yes')</script>`));
    await expect(content(page).locator('body')).toHaveAttribute('data-blocked', 'yes');
    await content(page).getByRole('button').click();
    await expect.poll(() => page.frames().some(frame => frame.url().startsWith('chrome-error:'))).toBe(true);
    expect(requests).toEqual([]);
  });
});
