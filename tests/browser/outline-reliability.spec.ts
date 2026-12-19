import { test, expect } from './test';
import type { Page } from '@playwright/test';

test.setTimeout(120_000);

test('H7 survives real typing, source/reading, save, undo and reopen', async ({ page }) => {
  const raw = '# Chapter\n\n####### Original\n\nBody\n\n## Section\n';
  await page.goto('/__render-test'); await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(raw => { window.renderHarness.reset(raw); window.renderHarness.mode(0, 'source'); }, raw);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).indexOf('Original')));
  const content = page.locator('[data-slot="0"] .cm-content');
  await content.focus(); await content.press('Shift+End'); await page.keyboard.type('Updated $x$[^n] #tag');
  const expected = raw.replace('Original', 'Updated $x$[^n] #tag');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(expected);
  await page.evaluate(() => window.renderHarness.undo(0));
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(raw);
  await content.press('ControlOrMeta+Shift+z');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(expected);
  await page.evaluate(async () => { await window.renderHarness.save(0); window.renderHarness.mode(0, 'reading'); });
  await page.evaluate(() => window.renderHarness.navigate(0, { fragment: 'Updated $x$[^n] #tag' }));
  await expect(page.locator('[data-slot="0"] .cm-body-heading')).toBeInViewport();
  const saved = await page.evaluate(() => window.renderHarness.source(0));
  await page.evaluate(saved => window.renderHarness.reset(saved), saved);
  await page.evaluate(() => window.renderHarness.navigate(1, { fragment: 'Updated $x$[^n] #tag' }));
  await expect(page.locator('[data-slot="1"] .cm-body-heading')).toBeInViewport();
  expect(saved).toBe(expected);
});

async function fixture(page: Page, content: Record<string, string>, options: { mode?: 'live' | 'reading'; collection?: unknown; open?: string; delay?: string } = {}) {
  let release!: () => void;
  const delayed = new Promise<void>(resolve => { release = resolve; });
  const writes: { path: string; content: string }[] = [];
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname.replace(/\/$/, '') === '/api/uistate') return route.fulfill({ json: {} });
    if (url.pathname === '/api/files/content') {
      if (request.method() === 'PUT') { const write = request.postDataJSON(); writes.push(write); content[write.path] = write.content; return route.fulfill({ json: { ok: true, revision: 'saved' } }); }
      const path = url.searchParams.get('path')!;
      if (path === options.delay) await delayed;
      return route.fulfill({ json: { path, content: content[path] ?? '', revision: 'initial', vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/resolve' && url.searchParams.get('target') === 'child')
      return route.fulfill({ json: { path: 'child.md', status: 'resolved' } });
    if (url.pathname === '/api/property-types') return route.fulfill({ json: { types: {} } });
    return route.fulfill({ json: { hits: [], matches: [], backlinks: [], outgoing: [], enabled: false } });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async ({ paths, options }) => {
    const load = (path: string) => import(path);
    const [React, ReactDOM, { default: Workspace }, { default: RightSidebar }, { useStore }, { documents }, { publishVirtualDocuments }, navigation, { getVirtualReading }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'), load('/src/components/Workspace.tsx'),
      load('/src/components/RightSidebar.tsx'), load('/src/lib/store.ts'), load('/src/lib/documents.ts'), load('/src/lib/virtualDocuments.ts'), load('/src/lib/fragmentNavigation.ts'), load('/src/lib/virtualReading.ts'),
    ]);
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div'); host.id = 'outline-fixture'; host.style.cssText = 'position:fixed;inset:0'; document.body.append(host);
    const collection = options.collection as { path: string; title: string } | undefined;
    const tree = { name: 'Fixture', path: '', type: 'folder', children: collection ? [{ name: collection.title, path: collection.path, type: 'folder', virtualDocument: collection }]
      : paths.map(path => ({ name: path, path, type: 'file', ext: '.md' })) };
    await useStore.getState().loadUiState(); publishVirtualDocuments(tree);
    useStore.setState({ tree, filePaths: paths, rightOpen: true, rightPanel: 'outline', rightTabs: [], rightActiveId: null, defaultViewMode: options.mode ?? 'reading' });
    await useStore.getState().openFile(options.open ?? collection?.path ?? paths[0]);
    const h = (React.default ?? React).createElement;
    const root = (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host);
    function Sidebar() { const open = useStore(state => state.rightOpen); return h(RightSidebar, { open }); }
    root.render(h('div', { className: 'app theme-dark' }, h(Workspace), h(Sidebar)));
    (window as any).outlineFixture = { useStore, documents, navigation, getVirtualReading };
  }, { paths: Object.keys(content), options });
  return { host: page.locator('#outline-fixture'), release, writes };
}

for (const mode of ['live', 'reading'] as const) test(`ordinary outline has native rows and reaches rich headings inside a folded chapter (${mode})`, async ({ page }, info) => {
  const title = '现在考虑 HCl $a_1$[^n] #电化学';
  const raw = `# Nernst–Planck 方程\n\n####### ${title}\n\nfirst body\n\n` + '前文。\n\n'.repeat(90)
    + `####### ${title}\n\n目标正文。\n\n` + '中间正文。\n\n'.repeat(80) + '## 后续章节\n\n结尾。\n\n[^n]: 注释\n';
  const { host, writes } = await fixture(page, { 'note.md': raw }, { mode });
  const outline = host.getByRole('navigation', { name: '文档大纲' });
  const row = outline.getByRole('button', { name: title, exact: true }).nth(1);
  await expect(row).toBeVisible();
  await expect(row.locator('> span')).toHaveCSS('border-bottom-width', '1px');
  await expect(row.locator('> span')).toHaveCSS('border-inline-start-width', '0px');
  for (const button of [row, outline.getByRole('button', { name: '收起 Nernst–Planck 方程', exact: true })]) {
    await expect(button).toHaveCSS('border-top-width', '0px');
    await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await host.locator('.pane .cm-heading-controls').first().getByRole('button', { name: '折叠标题章节' }).click();
  await row.click();
  const target = host.locator('.pane .cm-line').filter({ hasText: '现在考虑 HCl' }).last();
  await expect(target).toBeInViewport();
  await expect.poll(() => page.evaluate(() => (window as any).outlineFixture.navigation.navigationView('note.md', 'main')?.state.selection.main.head))
    .toBe(raw.lastIndexOf('####### ' + title));
  await expect(target.locator('mjx-container')).toBeVisible();
  expect(await page.evaluate(() => (window as any).outlineFixture.documents.get('note.md').snapshot.raw)).toBe(raw);
  expect(writes).toEqual([]);
  await page.screenshot({ path: info.outputPath(`ordinary-outline-${mode}.png`) });
  // Reopen through the workspace and make the same actual sidebar click.
  await page.evaluate(async () => {
    const { useStore } = (window as any).outlineFixture;
    await useStore.getState().openFile('other.md'); await useStore.getState().openFile('note.md');
  });
  await row.click(); await expect(target).toBeInViewport();
});

test('sidebar folds and scroll survive hiding, panel changes and returning to an open document', async ({ page }) => {
  const raw = '# Chapter\n\n## Child\n\n$$\\boxed{x}$$\n\n' + Array.from({ length: 24 }, (_, index) => `# Part ${index}\n\n## Item ${index}\n\n$$\\boxed{x_${index}}$$\n\n`).join('');
  const { host } = await fixture(page, { 'note.md': raw, 'other.md': '# Other\n\n## Child\n' });
  const set = async (patch: Record<string, unknown>) => page.evaluate(patch => (window as any).outlineFixture.useStore.setState(patch), patch);
  const outline = host.getByRole('navigation', { name: '文档大纲' });
  await outline.getByRole('button', { name: '收起 Chapter', exact: true }).click();
  await outline.evaluate(node => { node.scrollTop = 120; node.dispatchEvent(new Event('scroll')); });
  await set({ rightOpen: false }); await expect(outline).not.toBeVisible();
  await page.waitForTimeout(220); await set({ rightOpen: true });
  await expect(outline.getByRole('button', { name: '展开 Chapter', exact: true })).toBeVisible();
  await expect.poll(() => outline.evaluate(node => node.scrollTop)).toBe(120);
  await set({ rightPanel: 'variables' });
  const groups = host.locator('.boxed-equation-group'); await expect(groups).toHaveCount(25);
  await groups.first().locator('summary').click();
  await host.locator('.boxed-equation-list').evaluate(node => { node.scrollTop = 180; node.dispatchEvent(new Event('scroll')); });
  await set({ rightPanel: 'outline' });
  await expect(outline.getByRole('button', { name: '展开 Chapter', exact: true })).toBeVisible();
  await set({ rightPanel: 'variables' });
  await expect(groups.first()).not.toHaveAttribute('open');
  await expect.poll(() => host.locator('.boxed-equation-list').evaluate(node => node.scrollTop)).toBe(180);
  await page.evaluate(async () => {
    const { useStore } = (window as any).outlineFixture;
    await useStore.getState().openFile('other.md'); await useStore.getState().openFile('note.md');
  });
  await expect(groups.first()).not.toHaveAttribute('open');
  await page.evaluate(async () => {
    const { useStore } = (window as any).outlineFixture;
    await useStore.getState().closeTab('note.md'); await useStore.getState().openFile('note.md');
  });
  await expect(groups.first()).toHaveAttribute('open');
});

test('continuous outline reaches the second identical H7 through folds and late predecessor growth', async ({ page }, info) => {
  const folder = 'Outline Book', title = '局部 $x$[^n] #标签';
  const before = 'Outline Book/Before.md', path = 'Outline Book/Target.md';
  const raw = '# Chapter\n\n####### ' + title + '\n\nfirst body\n\n' + 'middle paragraph\n\n'.repeat(180)
    + '####### ' + title + '\n\nsecond body\n\n## After\n\n' + 'tail\n\n'.repeat(50) + '[^n]: note\n';
  const files = [
    { path: before, title: 'Before', kind: 'markdown', size: 200, headings: [{ text: 'Predecessor', level: 1 }] },
    { path, title: 'Target', kind: 'markdown', size: raw.length, headings: [{ text: 'Chapter', level: 1 }, { text: title, level: 7 }, { text: title, level: 7 }, { text: 'After', level: 2 }] },
  ];
  const collection = { path: folder, title: folder, revision: 'fixture', streams: [{ title: 'MD', files }] };
  const { host, release, writes } = await fixture(page, { [before]: '# Predecessor\n\n' + 'A long late chapter.\n\n'.repeat(550), [path]: raw }, { collection, delay: before });
  const outline = host.getByRole('navigation', { name: '连续文档大纲' });
  const destination = outline.locator(`[data-outline-source="${path}"]`).getByRole('button', { name: title, exact: true }).nth(1);
  await destination.click();
  const source = host.locator(`[data-virtual-source="${path}"]`);
  const second = source.locator('.cm-line').filter({ hasText: '局部' }).filter({ has: page.locator('mjx-container') }).last();
  await expect(second).toBeInViewport();
  const anchor = raw.lastIndexOf('####### ' + title);
  await expect.poll(() => page.evaluate(path => (window as any).outlineFixture.navigation.navigationView(path, 'main')?.state.selection.main.head, path)).toBe(anchor);
  release();
  await expect(host.locator(`[data-virtual-source="${before}"] [data-virtual-loading]`)).toHaveCount(0);
  await expect(host.locator(`[data-virtual-source="${before}"] .cm-content`)).toBeAttached();
  await expect(second).toBeInViewport();
  await page.waitForTimeout(700); await expect(second).toBeInViewport();
  await outline.locator(`[data-outline-source="${path}"]`).getByRole('button', { name: 'Chapter', exact: true }).click();
  await source.getByRole('button', { name: '折叠标题章节' }).first().click();
  await destination.click(); await expect(second).toBeInViewport();
  await expect.poll(() => page.evaluate(path => (window as any).outlineFixture.navigation.navigationView(path, 'main')?.state.selection.main.head, path)).toBe(anchor);
  expect(await page.evaluate(path => (window as any).outlineFixture.documents.get(path).snapshot.raw, path)).toBe(raw);
  expect(writes).toEqual([]);
  await page.screenshot({ path: info.outputPath('continuous-outline.png') });
});

test('dirty ordinary split jumps without saving or replacing the pane', async ({page}) => {
  const raw = '# Start\n\n' + 'ordinary paragraph\n\n'.repeat(160) + '## Last section\n\nend';
  const { host, writes } = await fixture(page, { 'note.md': raw, 'other.md': '# Intro' }, { mode: 'live', open: 'other.md' });
  await page.evaluate(async () => { await (window as any).outlineFixture.useStore.getState().openToSide('note.md', 'right'); });
  const row = host.getByRole('button', { name: 'Last section', exact: true });
  await expect(row).toBeVisible();
  await page.evaluate(() => {
    const view = (window as any).outlineFixture.navigation.navigationView('note.md', 'split');
    view.dispatch({ changes: { from: 0, insert: 'dirty\n\n' } });
  });
  await row.click();
  await expect(host.locator('.pane .cm-line').filter({ hasText: 'Last section' })).toBeInViewport();
  expect(writes).toEqual([]);
});

test('body headings and horizontal rules share one document border', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(() => window.renderHarness.reset('intro\n\n####### Title\n\n---\n\ntext'));
  for (const index of [0, 1]) {
    const slot = page.locator('[data-slot="' + index + '"]');
    const heading = await slot.locator('.cm-body-heading').evaluate(el => getComputedStyle(el, '::after').borderBottom);
    expect(heading).toMatch(/^1px solid/);
    await expect(slot.locator('.cm-hr-widget hr')).toHaveCSS('border-bottom', heading);
  }
});
