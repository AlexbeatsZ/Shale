import { makeVisualPdf } from './fixtures/agentVisual';
import { makePdfFixture } from './fixtures/pdf';
import { test, expect } from './test';
import type { Locator, Page } from '@playwright/test';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const { PNG } = require(path.join(path.dirname(require.resolve('playwright-core/package.json')), 'lib/utilsBundle.js'));
const pixels = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="white"/><rect x="120" width="120" height="160" fill="red"/></svg>';
const files = ['figure.png', 'other.png', 'my-dark-Wiki.png'].map(name => 'image-properties/' + name).concat('paper.pdf');
const mergedTable = readFileSync('tests/fixtures/personal-merged-table.js', 'utf8');
let customCss: string;

test.beforeEach(async ({ page }) => {
  customCss = '.embed-property-framed > img { outline: 3px solid rgb(120, 80, 210); }';
  await page.route('**/image-properties/**', route => route.fulfill({ contentType: 'image/svg+xml', body: pixels }));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/settings/embed-properties') return route.fulfill({ json: {
      path: 'embeds.css', exists: true, content: customCss, revision: 'fixture', vault: 'browser-fixture',
    } });
    return route.fulfill({ json: { hits: [], backlinks: [], enabled: false } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
});

test.afterEach(async ({ page }) => {
  if (page.isClosed()) return;
  const errors = await page.evaluate(() => {
    const fixture = (window as any).imagePropertiesFixture;
    fixture?.stopBlocks?.(); fixture?.stopProperties?.(); fixture?.store.getState().closeContextMenu(); fixture?.root.unmount(); fixture?.host.remove();
    return fixture?.errors ?? [];
  });
  expect(errors).toEqual([]);
});

async function reset(page: Page, source: string, blockEffects = false) {
  // The final tiny source edit rebuilds reference widgets after injecting the
  // harness's file resolver and real menu services into its render context.
  await page.evaluate(source => window.renderHarness.reset(source + '\n'), source);
  await expect(page.locator('[data-slot="1"] .cm-content').first()).toContainText('end');
  await page.evaluate(async ({ files, blockEffects }) => {
    const load = (name: string) => import(name);
    const [React, ReactDOM, menu, store, cm, state, context, properties] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/ContextMenu.tsx'), load('/src/lib/store.ts'),
      load('/node_modules/.vite/deps/@codemirror_view.js'), load('/node_modules/.vite/deps/@codemirror_state.js'),
      load('/src/lib/renderContext.ts'), load('/src/lib/embedProperties.ts'),
    ]);
    const previous = (window as any).imagePropertiesFixture;
    previous?.stopBlocks?.(); previous?.stopProperties?.(); previous?.root.unmount(); previous?.host.remove();
    document.querySelectorAll('[data-embed-properties]').forEach(element => element.remove());
    const errors: string[] = [], host = document.createElement('div');
    host.id = 'image-properties-menu'; document.body.append(host);
    const root = (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host);
    root.render((React.default ?? React).createElement(menu.default));
    const stopProperties = properties.initializeEmbedProperties((message: string) => errors.push(message));
    (window as any).imagePropertiesFixture = { root, host, stopProperties, errors, store: store.useStore };
    for (const element of document.querySelectorAll<HTMLElement>('[data-slot] > .cm-host > .cm-editor')) {
      const view = cm.EditorView.findFromDOM(element)!;
      const original = view.state.facet(context.renderContext);
      const services = { ...original, files: () => files,
        allowBlockEffects: blockEffects || original.allowBlockEffects, allowScriptExecution: blockEffects || original.allowScriptExecution,
        rawUrl: (target: string) => target.startsWith('/') ? target : '/' + target,
        openMenu: (value: unknown) => store.useStore.getState().openContextMenu(value),
        reportError: (message: string) => errors.push(message),
      };
      services.mountFragment = (host: HTMLElement, source: string, options: any) => original.mountFragment(host, source, {
        ...options, context: { ...services, ...options.context },
      });
      view.dispatch({ effects: state.StateEffect.appendConfig.of(state.Prec.highest(context.renderContext.of({
        ...services,
      }))) });
    }
  }, { files, blockEffects });
  await page.evaluate(source => {
    window.renderHarness.edit(0, [{ from: source.length, to: source.length + 1, insert: '' }]);
    window.renderHarness.cursor(0, source.length);
  }, source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
  });
}

const slot = (page: Page, index = 0) => page.locator(`[data-slot="${index}"]`);

async function openImageProperties(page: Page, method: 'hover' | 'keyboard' | 'click' = 'hover') {
  await slot(page).locator('.cm-image-wrap > img').first().click({ button: 'right' });
  const add = page.getByRole('menuitem', { name: '添加属性', exact: true });
  await expect(add).toBeVisible();
  if (method === 'hover') await add.hover();
  else if (method === 'keyboard') { await add.focus(); await page.keyboard.press('ArrowRight'); }
  else await add.click();
  await expect(page.getByRole('menuitemcheckbox', { name: '深色背景适配 (dark)', exact: true })).toBeVisible();
}

test('English parameters render numbered alias-first captions and figure links follow equation alias rules', async ({ page }) => {
  const source = '# Empty\n\nNo figures here.\n\n# First\n\n'
    + '![[/image-properties/figure.png|别名#width=120#dark]]\n\n'
    + '[[/image-properties/figure.png]] [[/image-properties/figure.png|]] [[/image-properties/figure.png|参见示意]]\n\n'
    + '![[/image-properties/figure.png|重复#width=100]]\n\n[[/image-properties/figure.png]]\n\n'
    + '# Second\n\n![[/image-properties/other.png|第二张#width=90]]\n\n[[/image-properties/other.png]]\n\nend';
  await reset(page, source);
  for (const index of [0, 1]) {
    const host = slot(page, index);
    await expect(host.locator('.cm-image-caption')).toHaveText(['Fig. 2-1 别名', 'Fig. 2-2 重复', 'Fig. 3-1 第二张']);
    await expect(host.locator('[data-image-reference]')).toHaveText(['Fig. 2-1', '', '参见示意', 'Fig. 2-2', 'Fig. 3-1']);
    await expect(host.locator('[data-image-number="2-1"]')).toHaveAttribute('data-image-dark');
    await expect(host.locator('[data-image-number="2-1"] > img')).toHaveAttribute('width', '120');
    expect(await host.locator('.cm-image-caption').first().evaluate(element => parseFloat(getComputedStyle(element).fontSize)))
      .toBeLessThan(await host.locator('.cm-content').first().evaluate(element => parseFloat(getComputedStyle(element).fontSize)));
  }
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await slot(page, 1).locator('.cm-image-wrap > img').first().hover();
  await page.waitForTimeout(350);
  await expect(page.locator('.cm-link-preview')).toHaveCount(0);
  await slot(page, 1).locator('[data-image-reference]').first().hover();
  await page.waitForTimeout(350);
  await expect(page.locator('.cm-link-preview')).toHaveCount(0);
});

test('property menus toggle only the clicked instance and preserve unknown parameters through undo', async ({ page }) => {
  const source = '![[/image-properties/figure.png|别名#width=120#dark#mystery=a\\#b]]\n\n'
    + '![[/image-properties/figure.png|另一个#width=90#dark]]\n\nend';
  await reset(page, source);
  await openImageProperties(page);
  const dark = page.getByRole('menuitemcheckbox', { name: '深色背景适配 (dark)', exact: true });
  await expect(dark).toHaveAttribute('aria-checked', 'true');
  await dark.click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0)))
    .toBe('![[/image-properties/figure.png|别名#width=120#mystery=a\\#b]]\n\n![[/image-properties/figure.png|另一个#width=90#dark]]\n\nend');
  await expect(slot(page).locator('.cm-image-wrap').first()).not.toHaveAttribute('data-image-dark');
  await expect(slot(page).locator('.cm-image-wrap').nth(1)).toHaveAttribute('data-image-dark');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(slot(page).locator('.cm-image-wrap').first()).toHaveAttribute('data-image-dark');
});

test('numeric property editing and enum submenus write canonical embed parameters', async ({ page }) => {
  const source = '![[/image-properties/figure.png|别名#width=120]]\n\nend';
  await reset(page, source);
  await openImageProperties(page, 'keyboard');
  await page.getByRole('menuitemcheckbox', { name: '宽度 (width)', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.locator('input').fill('180');
  await dialog.getByRole('button', { name: '确定', exact: true }).click();
  await expect(slot(page).locator('.cm-image-wrap > img')).toHaveAttribute('width', '180');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('#width=180');
  await openImageProperties(page, 'click');
  await page.getByRole('menuitemcheckbox', { name: '对齐 (align)', exact: true }).hover();
  await page.getByRole('menuitemcheckbox', { name: '居中', exact: true }).click();
  await expect(slot(page).locator('.cm-image-wrap')).toHaveAttribute('data-image-align', 'center');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('#align=center');
});

test('Vault CSS properties appear in the same menu and reload their visual definition', async ({ page }) => {
  await reset(page, '![[/image-properties/figure.png|别名#width=120]]\n\nend');
  await openImageProperties(page);
  const framed = page.getByRole('menuitemcheckbox', { name: 'framed', exact: true });
  await expect(framed).toBeVisible();
  await framed.click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('#framed');
  const image = slot(page).locator('.embed-property-framed > img');
  await expect(image).toHaveCSS('outline-color', 'rgb(120, 80, 210)');
  customCss = '.embed-property-framed > img { outline: 4px solid rgb(20, 160, 90); filter: brightness(0.8); }';
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('vault-configuration-changed', {
    detail: { path: '.shale/embeds.css' },
  })));
  await expect(image).toHaveCSS('outline-color', 'rgb(20, 160, 90)');
  await expect(image).toHaveCSS('outline-width', '4px');
  await page.emulateMedia({ media: 'print' });
  await expect(image).toHaveCSS('filter', 'brightness(0.8)');
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => (window as any).imagePropertiesFixture.stopProperties());
  await expect(image).toHaveCSS('outline-style', 'none');
});

test('dark maps white to the current paper, preserves red identity and excludes filename heuristics', async ({ page }) => {
  await reset(page, '![[/image-properties/figure.png|适配#width=120#dark]]\n\n'
    + '![[/image-properties/my-dark-Wiki.png|原图#width=120]]\n\nend');
  const host = slot(page, 1), image = host.locator('[data-image-dark] > img');
  await expect(image).toHaveCSS('filter', 'none');
  await page.evaluate(() => { document.querySelector('[data-slot="0"]')!.parentElement!.className = 'theme-dark'; });
  await expect(image).toHaveCSS('filter', /invert\([\d.]+\) hue-rotate\(180deg\)/);
  await expect(host.locator('[data-image-source="/image-properties/my-dark-Wiki.png"] > img')).toHaveCSS('filter', 'none');
  const screenshot = PNG.sync.read(await image.screenshot());
  const sample = (x: number) => [...screenshot.data.subarray((Math.floor(screenshot.height / 2) * screenshot.width + Math.floor(screenshot.width * x)) * 4,
    (Math.floor(screenshot.height / 2) * screenshot.width + Math.floor(screenshot.width * x)) * 4 + 3)];
  for (const channel of sample(0.25)) expect(Math.abs(channel - 30)).toBeLessThanOrEqual(2);
  const [red, green, blue] = sample(0.75);
  expect(red).toBeGreaterThan(200); expect(red - green).toBeGreaterThan(60); expect(red - blue).toBeGreaterThan(60);
  await expect(host.locator('.cm-image-caption').first()).toHaveCSS('filter', 'none');
  await page.emulateMedia({ media: 'print' });
  await expect(image).toHaveCSS('filter', 'none');
  await page.emulateMedia({ media: 'screen' });
  await expect(image).toHaveCSS('filter', /invert/);
});

test('dark also maps white to a colored paper without changing image source bytes', async ({ page }) => {
  const source = '![[/image-properties/figure.png|色纸#width=120#dark]]\n\nend';
  await reset(page, source);
  await page.evaluate(() => {
    const theme = document.querySelector('[data-slot="0"]')!.parentElement as HTMLElement;
    theme.className = 'theme-dark'; theme.style.setProperty('--background-primary', 'rgb(30, 40, 50)');
    // PRD1.108 isolates document paper from theme roles. Apply this deliberately
    // colored test paper to the actual document hosts, where it is painted.
    theme.querySelectorAll<HTMLElement>('.markdown-source-view,.markdown-preview')
      .forEach(host => host.style.setProperty('--background-primary', 'rgb(30, 40, 50)'));
  });
  const image = slot(page, 1).locator('[data-image-dark] > img');
  await expect(image).toHaveCSS('filter', /url\(/);
  const screenshot = PNG.sync.read(await image.screenshot());
  const at = (Math.floor(screenshot.height / 2) * screenshot.width + Math.floor(screenshot.width / 4)) * 4;
  const actual = [...screenshot.data.subarray(at, at + 3)];
  for (const [index, expected] of [30, 40, 50].entries()) expect(Math.abs(actual[index] - expected)).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.screenshot({ path: test.info().outputPath('image-properties-colored-paper.png') });
});

test('table images keep escaped aliases, figure links and cell boundaries after property menu edits', async ({ page }) => {
  const source = '| Image | References |\n| --- | --- |\n'
    + '| ![[/image-properties/figure.png\\|别名\\|部分#width=120#height=80#dark#mystery=a\\#b]] | '
    + '[[/image-properties/figure.png]] [[/image-properties/figure.png\\|]] [[/image-properties/figure.png\\|参见\\|示意]] |\n\nend';
  await reset(page, source);
  // Existing cells mounted before the harness injected Vault/menu services.
  // Re-enter their normal render path with the fixture's scoped context.
  await page.evaluate(() => { window.renderHarness.mode(0, 'source'); window.renderHarness.mode(1, 'source'); });
  await expect(page.locator('.cm-table')).toHaveCount(0);
  await page.evaluate(() => { window.renderHarness.mode(0, 'live'); window.renderHarness.mode(1, 'reading'); });
  for (const index of [0, 1]) {
    const host = slot(page, index);
    await expect(host.locator('.cm-image-caption')).toHaveText('Fig. 0-1 别名|部分');
    await expect(host.locator('[data-image-reference]')).toHaveText(['Fig. 0-1', '', '参见|示意']);
    await expect(host.locator('tbody tr')).toHaveCount(1);
    await expect(host.locator('tbody td')).toHaveCount(2);
    await host.locator('.cm-table').evaluate(table => { (table as HTMLElement).style.width = '40px'; });
    await expect(host.locator('.cm-image-wrap > img')).toHaveCSS('width', '120px');
  }
  await openImageProperties(page);
  const dark = page.getByRole('menuitemcheckbox', { name: '深色背景适配 (dark)', exact: true });
  await expect(dark).toBeEnabled();
  await expect(dark).toHaveAttribute('aria-checked', 'true');
  await dark.click();
  const changed = source.replace('#height=80#dark#mystery', '#height=80#mystery');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(changed);
  for (const index of [0, 1]) {
    const host = slot(page, index);
    await expect(host.locator('.cm-image-caption')).toHaveText('Fig. 0-1 别名|部分');
    await expect(host.locator('tbody td')).toHaveCount(2);
    await expect(host.locator('.cm-image-wrap')).not.toHaveAttribute('data-image-dark');
    await expect(host.locator('[data-image-reference]')).toHaveText(['Fig. 0-1', '', '参见|示意']);
  }
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(slot(page).locator('.cm-image-wrap')).toHaveAttribute('data-image-dark');
});

test('explicit dimensions and fit control the displayed image rectangle', async ({ page }) => {
  await reset(page, '![[/image-properties/figure.png|裁切#width=120#height=120#fit=cover]]\n\nend');
  for (const index of [0, 1]) {
    const image = slot(page, index).locator('.cm-image-wrap > img');
    await expect(image).toHaveCSS('width', '120px');
    await expect(image).toHaveCSS('height', '120px');
    await expect(image).toHaveCSS('object-fit', 'cover');
  }
});

test('touch-sized property menus keep nested choices inside the viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  await reset(page, '![[/image-properties/figure.png|小屏#width=100]]\n\nend');
  await openImageProperties(page, 'click');
  const properties = page.getByRole('menuitemcheckbox', { name: '对齐 (align)', exact: true });
  await properties.click();
  const right = page.getByRole('menuitemcheckbox', { name: '右对齐', exact: true });
  await expect(right).toBeVisible();
  const bounds = await right.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await right.click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('#align=right');
});

test('personal exTable source spans give identical image cells independent numbers and parent-owned property edits', async ({ page }) => {
  await page.route('**/api/native-features/blocks', route => route.fulfill({ json: { vault: 'browser-fixture', definitions: [
    { names: ['exTable'], classes: [], script: 'merged-table.js', code: mergedTable },
  ] } }));
  const image = '![[/image-properties/figure.png\\|Same#width=90#dark#mystery=a\\#b]]';
  const source = '# Chapter\n\n[exTable|Merged measurements]\n\n| Images | < |\n| --- | --- |\n| ' + image + ' | ' + image + ' |\n\nend';
  await reset(page, source, true);
  await page.evaluate(async () => {
    const load = (name: string) => import(name);
    const [effects, runtime] = await Promise.all([
      load('/src/lib/blocks/runtime.ts'), load('/src/lib/shale/runtime.ts'),
    ]);
    (window as any).imagePropertiesFixture.stopBlocks = effects.installBlockEffects(runtime.sharedApp);
  });
  for (const index of [0, 1]) {
    await expect(slot(page,index).locator('.native-block-effect .cm-table-caption')).toHaveText('Table 1-1 Merged measurements');
    const table = slot(page, index).locator('.native-block-effect table');
    await expect(table).toHaveCount(1);
    await expect(table.locator('th')).toHaveAttribute('colspan', '2');
    await expect(table.locator('.cm-image-caption')).toHaveText(['Fig. 1-1 Same', 'Fig. 1-2 Same']);
    await expect(table.locator('[data-image-dark]')).toHaveCount(2);
  }
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await slot(page).locator('.native-block-effect [data-image-number="1-2"] > img').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '添加属性', exact: true }).hover();
  const dark = page.getByRole('menuitemcheckbox', { name: '深色背景适配 (dark)', exact: true });
  await expect(dark).toBeEnabled(); await dark.click();
  const changed = source.replace(image + ' |\n', image.replace('#dark', '') + ' |\n');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(changed);
  for (const index of [0, 1]) {
    const table = slot(page, index).locator('.native-block-effect table');
    await expect(table.locator('.cm-image-caption')).toHaveText(['Fig. 1-1 Same', 'Fig. 1-2 Same']);
    await expect(table.locator('[data-image-number="1-1"]')).toHaveAttribute('data-image-dark');
    await expect(table.locator('[data-image-number="1-2"]')).not.toHaveAttribute('data-image-dark');
    await expect(table.locator('td')).toHaveCount(2);
  }
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(slot(page).locator('.native-block-effect [data-image-dark]')).toHaveCount(2);
  await slot(page, 1).locator('.native-block-effect [data-image-number="1-2"] > img').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '添加属性', exact: true }).hover();
  await expect(page.getByRole('menuitemcheckbox', { name: '深色背景适配 (dark)', exact: true })).toBeDisabled();
});

async function dragImage(page: Page, wrap: Locator, dx: number, dy = 0, shift = false, corner = true) {
  await wrap.hover();
  const handle = wrap.locator(corner ? '.cm-image-resize-bottom-right' : '.cm-image-resize-right');
  await expect(handle).toBeVisible();
  const box = await handle.boundingBox();
  const x = box!.x + box!.width / 2, y = box!.y + box!.height / 2;
  if (shift) await page.keyboard.down('Shift');
  try {
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 }); await page.mouse.up();
  } finally { if (shift) await page.keyboard.up('Shift'); }
}
const dimensions = (wrap: Locator) => wrap.locator(':scope > img').evaluate(img => ({
  width: img.getBoundingClientRect().width, height: img.getBoundingClientRect().height,
}));

for (const syntax of ['wiki', 'markdown', 'reference']) test(`drag resize writes ${syntax} dimensions atomically and restores after undo/redo/reopen`, async ({ page }) => {
  const image = syntax === 'wiki' ? '![[/image-properties/figure.png|Caption#width=120#height=80#scale=1.5#dark#mystery=a\\#b]]'
    : syntax === 'markdown' ? '![Caption#width=120#height=80#scale=1.5#dark#mystery=a\\#b](/image-properties/figure.png "Title")'
    : '![Caption#width=120#height=80#scale=1.5#dark#mystery=a\\#b][photo]';
  const source = image + (syntax === 'reference' ? '\n\n[photo]: /image-properties/figure.png "Title"' : '') + '\n\nend';
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap').first();
  const before = await dimensions(wrap);
  await dragImage(page, wrap, 60, 10);
  const changed = source.replace('#width=120#height=80#scale=1.5#dark', '#dark#width=160#height=107#scale=1.5');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(changed);
  const after = await dimensions(wrap);
  expect(after.width - before.width).toBeCloseTo(60, 0);
  expect(after.height / after.width).toBeCloseTo(before.height / before.width, 2);
  await page.evaluate(() => window.renderHarness.save(0));
  expect(await page.evaluate(() => window.renderHarness.writes.at(-1))).toBe(changed);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(wrap.locator('img')).toHaveAttribute('width', '120');
  await page.evaluate(() => window.renderHarness.focus(0));
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(changed);
  await reset(page, changed);
  await expect(wrap.locator('img')).toHaveAttribute('height', '107');
  await expect(wrap.locator('img')).toHaveCSS('zoom', '1.5');
});

test('Shift changes both dimensions, retains explicit fit and actual overflow is persisted as full', async ({ page }) => {
  const source = '![[/image-properties/figure.png|Caption#width=120#height=80#fit=cover#custom]]\n\nend';
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap');
  await dragImage(page, wrap, 50, 60, true);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('#width=120#height=80', '#width=170#height=140'));
  expect(await dimensions(wrap)).toEqual({ width: 170, height: 140 });
  await expect(wrap.locator('img')).toHaveCSS('object-fit', 'cover');
  await wrap.locator('img').screenshot({ path: test.info().outputPath('shift-cover.png') });
  const bodyWidth = await slot(page).locator('.cm-content').evaluate(element => element.getBoundingClientRect().width);
  await dragImage(page, wrap, bodyWidth, 0, false, false);
  const saved = await page.evaluate(() => window.renderHarness.source(0));
  expect(saved).toContain('#full');
  expect((await dimensions(wrap)).width).toBeGreaterThan(bodyWidth);
  await expect(wrap).toHaveAttribute('data-image-full');
  await reset(page, saved);
  expect((await dimensions(wrap)).width).toBeGreaterThan(bodyWidth);
});

test('resize supports nested callouts and parent-owned native table source without damaging cells', async ({ page }) => {
  const image = '![[/image-properties/figure.png|Caption#width=120#height=80#mystery=a\\#b]]';
  const source = '> [!tip] Outer\n> > [!note] Inner\n> > ' + image + '\n\n'
    + '| Image | Other |\n| --- | --- |\n| ' + image.replace('|Caption', '\\|Caption') + ' | keep |\n\nend';
  await reset(page, source);
  // Remount the table after the fixture installs its context services.
  await page.evaluate(() => { window.renderHarness.mode(0, 'source'); });
  await expect(slot(page).locator('.cm-table')).toHaveCount(0);
  await page.evaluate(() => { window.renderHarness.mode(0, 'live'); });
  const wraps = slot(page).locator('.cm-image-wrap');
  await dragImage(page, wraps.first(), 30, 10);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('#width=120#height=80', '#width=150#height=100'));
  await dragImage(page, slot(page).locator('.cm-table .cm-image-wrap'), 60, 0);
  const changed = await page.evaluate(() => window.renderHarness.source(0));
  expect(changed).toContain('\\|Caption#width=180#height=120#mystery');
  await expect(slot(page).locator('tbody td')).toHaveCount(2);
  await expect(slot(page).locator('tbody td').last()).toContainText('keep');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect(slot(page).locator('.cm-table .cm-embed-image')).toHaveAttribute('width', '120');
});

test('configured table resize targets its own source cell and shares parent history', async ({ page }) => {
  await page.route('**/api/native-features/blocks', route => route.fulfill({ json: { vault: 'browser-fixture', definitions: [
    { names: ['exTable'], classes: [], script: 'merged-table.js', code: mergedTable },
  ] } }));
  const image = '![[/image-properties/figure.png\\|Same#width=90#height=60#mystery=a\\#b]]';
  const source = '[exTable]\n\n| Images | < |\n| --- | --- |\n| ' + image + ' | ' + image + ' |\n\nend';
  await reset(page, source, true);
  await page.evaluate(async () => {
    const load = (name: string) => import(name);
    const [effects, runtime] = await Promise.all([load('/src/lib/blocks/runtime.ts'), load('/src/lib/shale/runtime.ts')]);
    (window as any).imagePropertiesFixture.stopBlocks = effects.installBlockEffects(runtime.sharedApp);
  });
  const wraps = slot(page).locator('.native-block-effect .cm-image-wrap');
  await expect(wraps).toHaveCount(2);
  await dragImage(page, wraps.nth(1), 45, 0);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace(image + ' |\n', image.replace('#width=90#height=60', '#width=135#height=90') + ' |\n'));
  await expect(wraps.first().locator('img')).toHaveAttribute('width', '90');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('pointer cancellation and unrelated source edits cancel preview without stale writes', async ({ page }) => {
  const source = '![[/image-properties/figure.png|Caption#width=120#height=80]]\n\nend';
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap');
  await wrap.hover();
  const handle = await wrap.locator('.cm-image-resize-right').boundingBox();
  await page.mouse.move(handle!.x + 3, handle!.y + 3); await page.mouse.down();
  await page.mouse.move(handle!.x + 70, handle!.y + 3);
  await page.keyboard.press('Escape'); await page.mouse.up();
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  expect(await dimensions(wrap)).toEqual({ width: 120, height: 80 });
  await page.mouse.move(handle!.x + 3, handle!.y + 3); await page.mouse.down();
  await page.mouse.move(handle!.x + 70, handle!.y + 3);
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 0, insert: 'prefix\n\n' }]));
  await page.mouse.up();
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('prefix\n\n' + source);
});

test('touch pointer drag preserves the current ratio and cancellation restores the source and display', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 720 });
  const source = '![[/image-properties/figure.png|Caption#width=120#height=80]]\n\nend';
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap');
  const box = await wrap.locator('.cm-image-resize-bottom-right').boundingBox();
  const x = box!.x + 5, y = box!.y + 5;
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 60, y: y + 5 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('#width=120#height=80', '#width=180#height=120#full'));
  expect(await dimensions(wrap)).toEqual({ width: 180, height: 120 });
  const next = await wrap.locator('.cm-image-resize-bottom-right').boundingBox();
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: next!.x + 5, y: next!.y + 5 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: next!.x + 35, y: next!.y + 10 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  expect(await dimensions(wrap)).toEqual({ width: 180, height: 120 });
  expect(await page.evaluate(() => window.renderHarness.source(0))).toContain('#width=180#height=120');
  await client.detach();
});

test('continuous Markdown resize updates only its real source and survives chapter unmount and reload', async ({ page }) => {
  const folder = 'Image book';
  const files = Array.from({ length: 12 }, (_, i) => ({ path: `${folder}/Chapter-${i + 1}.md`, title: `Chapter ${i + 1}`,
    kind: 'markdown', size: 10000, headings: [{ text: `Chapter ${i + 1}`, level: 1 }] }));
  const collection = { path: folder, title: 'Image book', revision: 'fixture', streams: [{ title: 'MD', files }] };
  const original = '# Chapter 1\n\n![[/image-properties/figure.png|Caption#width=120#height=80]]\n\n' + 'Body text.\n\n'.repeat(100);
  const sources = new Map(files.map((file, i) => [file.path, i === 0 ? original : `# Chapter ${i + 1}\n\n` + 'Other chapter.\n\n'.repeat(100)]));
  const writes: string[] = [];
  await page.route('**/api/files/content*', async route => {
    const path = route.request().method() === 'PUT' ? route.request().postDataJSON().path
      : new URL(route.request().url()).searchParams.get('path')!;
    if (path?.endsWith('figure.png')) return route.fulfill({ contentType: 'image/svg+xml', body: pixels });
    if (route.request().method() === 'PUT') { sources.set(path, route.request().postDataJSON().content); writes.push(path); }
    return route.fulfill({ json: { path, content: sources.get(path) ?? '', revision: String(writes.length), vault: 'browser-fixture' } });
  });
  const mount = async () => {
    await page.evaluate(async collection => {
      const load = (path: string) => import(path);
      const [React, ReactDOM, component, reading, store] = await Promise.all([
        load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'),
        load('/src/components/VirtualDocumentView.tsx'), load('/src/lib/virtualReading.ts'), load('/src/lib/store.ts'),
      ]);
      store.useStore.setState({ defaultViewMode: 'live', filePaths: collection.streams[0].files.map((f: { path: string }) => f.path) });
      document.getElementById('root')!.hidden = true;
      const host = document.createElement('div'); host.id = 'image-book'; host.style.cssText = 'position:fixed;inset:0'; document.body.append(host);
      function Probe() { (window as any).imageReader = reading.useVirtualReading(collection.path, 'main'); return null; }
      const h = (React.default ?? React).createElement;
      (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host).render(h('div', { className: 'theme-light', style: { height: '100%' } },
        h(component.default, { document: collection }), h(Probe)));
    }, collection);
    await page.waitForFunction(() => !!(window as any).imageReader);
    await page.evaluate(path => (window as any).imageReader.go({ path, line: 0 }), files[0].path);
  };
  await mount();
  const chapter = page.locator('[data-virtual-source]').filter({ has: page.locator('.cm-image-wrap') });
  const wrap = chapter.locator('.cm-image-wrap');
  await expect(wrap.locator('img')).toBeVisible();
  await wrap.locator('img').evaluate(img => (img as HTMLImageElement).decode());
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await dragImage(page, wrap, 60, 0);
  const expected = original.replace('#width=120#height=80', '#width=180#height=120');
  await expect.poll(() => sources.get(files[0].path)).toBe(expected);
  expect([...new Set(writes)]).toEqual([files[0].path]);
  await page.evaluate(path => (window as any).imageReader.go({ path, line: 0 }), files.at(-1)!.path);
  await expect(page.locator(`[data-virtual-source="${files.at(-1)!.path}"] .cm-content`)).toBeVisible();
  await expect(page.locator(`[data-virtual-source="${files[0].path}"]`)).toHaveAttribute('data-mounted', 'false');
  await page.evaluate(path => (window as any).imageReader.go({ path, line: 0 }), files[0].path);
  await expect(wrap.locator('img')).toHaveAttribute('width', '180');
  await page.reload(); await page.waitForFunction(() => !!window.renderHarness);
  await mount();
  await expect(wrap.locator('img')).toHaveAttribute('height', '120');
  expect(await dimensions(wrap)).toEqual({ width: 180, height: 120 });
});

test('resize corners stay on the image when the caption wraps and read-only images have no handles', async ({ page }) => {
  await reset(page, '![[/image-properties/figure.png|A very long caption that wraps across several lines#width=90#height=60]]\n\nend');
  const wrap = slot(page).locator('.cm-image-wrap');
  await expect(slot(page, 1).locator('.cm-image-resize')).toHaveCount(0);
  await wrap.hover();
  await expect.poll(async () => {
    const image = await wrap.locator('img').boundingBox(), handle = await wrap.locator('.cm-image-resize-bottom-right').boundingBox();
    return Math.abs(image!.y + image!.height - handle!.y - handle!.height);
  }).toBeLessThan(1);
  const source = await page.evaluate(() => window.renderHarness.source(0));
  await wrap.locator('.cm-image-resize-bottom-right').click();
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await dragImage(page, wrap, 30, 0);
  await expect(wrap.locator('img')).toHaveAttribute('height', '80');
});

const stretchPixels = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><rect width="240" height="160" fill="white"/><rect width="24" height="160" fill="blue"/><rect x="120" width="120" height="160" fill="red"/></svg>';
async function expectStretchedPixels(image: Locator) {
  const png = PNG.sync.read(await image.screenshot());
  const sample = (x: number, y: number) => {
    const at = (Math.floor(png.height * y) * png.width + Math.floor(png.width * x)) * 4;
    return [...png.data.subarray(at, at + 3)];
  };
  // contain leaves a gap at the top; cover crops away the narrow blue edge.
  // fill preserves that edge and puts actual colored pixels at the top too.
  expect(sample(0.075, 0.08)).toEqual([0, 0, 255]);
  expect(sample(0.9, 0.08)).toEqual([255, 0, 0]);
}

for (const syntax of ['wiki', 'markdown', 'reference']) test(`Shift stretches unconfigured ${syntax} image pixels and persists fill through history and reopen`, async ({ page }) => {
  await page.route('**/image-properties/stretch.png', route => route.fulfill({ contentType: 'image/svg+xml', body: stretchPixels }));
  const alt = 'Caption#width=120#height=80#scale=1.5#custom';
  const source = (syntax === 'wiki' ? `![[/image-properties/stretch.png|${alt}]]`
    : syntax === 'markdown' ? `![${alt}](/image-properties/stretch.png "Title")` : `![${alt}][stretch]`)
    + (syntax === 'reference' ? '\n\n[stretch]: /image-properties/stretch.png "Title"' : '') + '\n\nend';
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap'), image = wrap.locator(':scope > img');
  const handle = wrap.locator('.cm-image-resize-bottom-right');
  await wrap.hover();
  const box = await handle.boundingBox(), x = box!.x + 5, y = box!.y + 5;
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 75, y + 90, { steps: 6 });
    await expect(image).toHaveCSS('object-fit', 'fill');
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
    await expectStretchedPixels(image);
    await page.mouse.up();
  } finally { await page.keyboard.up('Shift'); }
  const changed = source.replace(alt, 'Caption#width=170#height=140#scale=1.5#fit=fill#custom');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(changed);
  expect(await dimensions(wrap)).toEqual({ width: 255, height: 210 });
  await expectStretchedPixels(image);
  await page.evaluate(() => window.renderHarness.save(0));
  expect(await page.evaluate(() => window.renderHarness.writes.at(-1))).toBe(changed);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(image).toHaveCSS('object-fit', 'contain');
  await page.evaluate(() => window.renderHarness.focus(0));
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(changed);
  await expectStretchedPixels(image);
  await reset(page, changed);
  await expect(image).toHaveCSS('object-fit', 'fill');
  await expectStretchedPixels(image);
  await image.screenshot({ path: test.info().outputPath('shift-fill-pixels.png') });
});

for (const fit of ['contain', 'cover']) test(`Shift keeps an explicit ${fit} instead of overriding it with fill`, async ({ page }) => {
  const source = `![[/image-properties/figure.png|Caption#width=120#height=80#fit=${fit}]]\n\nend`;
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap');
  await dragImage(page, wrap, 50, 60, true);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('#width=120#height=80', '#width=170#height=140'));
  await expect(wrap.locator('img')).toHaveCSS('object-fit', fit);
});

test('proportional Shift dragging and cancelled stretching do not add fill', async ({ page }) => {
  const source = '![[/image-properties/figure.png|Caption#width=120#height=80]]\n\nend';
  await reset(page, source);
  const wrap = slot(page).locator('.cm-image-wrap');
  await dragImage(page, wrap, 60, 40, true);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('#width=120#height=80', '#width=180#height=120'));
  await reset(page, source);
  await wrap.hover();
  const box = await wrap.locator('.cm-image-resize-bottom-right').boundingBox();
  await page.keyboard.down('Shift');
  try {
    await page.mouse.move(box!.x + 5, box!.y + 5); await page.mouse.down();
    await page.mouse.move(box!.x + 55, box!.y + 65, { steps: 4 });
    await expect(wrap.locator('img')).toHaveCSS('object-fit', 'fill');
    await page.keyboard.press('Escape'); await page.mouse.up();
  } finally { await page.keyboard.up('Shift'); }
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(wrap.locator('img')).toHaveCSS('object-fit', 'contain');
  expect(await dimensions(wrap)).toEqual({ width: 120, height: 80 });
});

test('fit menu exposes the same persistent fill parameter', async ({ page }) => {
  const source = '![[/image-properties/figure.png|Caption#width=120#height=140]]\n\nend';
  await reset(page, source);
  await openImageProperties(page);
  await page.getByRole('menuitemcheckbox', { name: '图片适应方式 (fit)', exact: true }).hover();
  await page.getByRole('menuitemcheckbox', { name: '拉伸填满', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.replace('#height=140', '#height=140#fit=fill'));
  await expect(slot(page).locator('.cm-image-wrap > img')).toHaveCSS('object-fit', 'fill');
});

test('image and page citations keep one visible projection while editing their source', async ({ page }) => {
  const pdf = makeVisualPdf(makePdfFixture);
  await page.route('**/api/files/content?**', route => route.fulfill({ contentType: 'application/pdf',
    body: route.request().method() === 'HEAD' ? Buffer.alloc(0) : pdf }));
  for (const ref of ['![[image-properties/figure.png]]', '![alt](image-properties/figure.png)',
    '![alt][fig]', '![[paper.pdf#page=2]]', '![[paper.pdf#page=2&rect=0.25,0.45,0.25,0.2]]', '![[paper.pdf#page=2&object=image-1]]']) {
    const source = ref + '\n\nend' + (ref === '![alt][fig]' ? '\n\n[fig]: image-properties/figure.png' : '');
    await reset(page, source);
    const selector = ref.includes('.pdf') ? '.cm-paged-embed canvas' : '.cm-image-wrap > img';
    await expect(slot(page).locator(selector), ref).toBeVisible();
    await page.evaluate(() => window.renderHarness.cursor(0, 3));
    await expect(slot(page).locator('.cm-content')).toContainText(ref);
    await expect(slot(page).locator(selector), ref).toBeVisible();
    await expect(slot(page, 1).locator(selector)).toBeVisible();
    await expect(slot(page, 1).locator('.cm-content')).not.toContainText(ref);
    await page.evaluate(n => window.renderHarness.cursor(0, n), source.length);
    await expect(slot(page).locator('.cm-content')).not.toContainText(ref);
    await expect(slot(page).locator(selector)).toHaveCount(1);
  }
});
