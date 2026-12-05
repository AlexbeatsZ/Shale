import { test, expect } from './test';
import type { Page } from '@playwright/test';
import { makePdfFixture } from './fixtures/pdf';

interface Fixture { raw: Record<string, string>; reads: string[]; writes: { path: string; content: string }[]; failWrites: boolean }
async function fixture(page: Page, contents: Record<string, string>, path = Object.keys(contents)[0], collection?: unknown) {
  const pdf = makePdfFixture({ pages: 2 });
  const result: Fixture = { raw: { ...contents }, reads: [], writes: [], failWrites: false };
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname.replace(/\/$/, '') === '/api/uistate') return route.fulfill({ json: request.method() === 'PUT' ? { ok: true } : {} });
    if (url.pathname === '/api/files/content') {
      if (request.method() === 'PUT') {
        const data = request.postDataJSON();
        if (result.failWrites) return route.fulfill({ status: 503, json: { error: 'fixture save unavailable' } });
        result.raw[data.path] = data.content; result.writes.push(data);
        return route.fulfill({ json: { ok: true, revision: 'saved-' + result.writes.length } });
      }
      const source = url.searchParams.get('path')!; result.reads.push(source);
      if (source.endsWith('.pdf')) return route.fulfill({ contentType: 'application/pdf', body: pdf });
      if (source.endsWith('.png')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>' });
      if (!(source in result.raw)) return route.fulfill({ status: 404, json: { error: 'Fixture source missing' } });
      return route.fulfill({ json: { path: source, content: result.raw[source], revision: 'initial', vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/property-types') return route.fulfill({ json: { types: {} } });
    if (url.pathname === '/api/files') return route.fulfill({ json: { tree: { name: 'Fixture', path: '', type: 'folder', children: [] } } });
    return route.fulfill({ json: { hits: [], matches: [], backlinks: [], outgoing: [], enabled: false } });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async ({ contents, path, collection }) => {
    const load = (path: string) => import(path);
    const [React, ReactDOM, { default: Workspace }, { default: RightSidebar }, { useStore }, { documents }, { publishVirtualDocuments }, { getVirtualReading }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'), load('/src/components/Workspace.tsx'),
      load('/src/components/RightSidebar.tsx'), load('/src/lib/store.ts'), load('/src/lib/documents.ts'), load('/src/lib/virtualDocuments.ts'), load('/src/lib/virtualReading.ts'),
    ]);
    const tree = { name: 'Fixture', path: '', type: 'folder', children: collection
      ? [{ name: path, path, type: 'folder', virtualDocument: collection }]
      : Object.keys(contents).map(path => ({ name: path, path, type: 'file' })) };
    await useStore.getState().loadUiState(); publishVirtualDocuments(tree);
    useStore.setState({ tree, rightOpen: true, rightPanel: 'variables', rightActiveId: null, rightTabs: [], defaultViewMode: 'reading' });
    await useStore.getState().openFile(path);
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div'); host.id = 'boxed-fixture'; host.style.cssText = 'position:fixed;inset:0'; document.body.append(host);
    const h = (React.default ?? React).createElement;
    (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host).render(h('div', { className: 'app theme-light' }, h(Workspace), h(RightSidebar, { open: true })));
    (window as any).boxedFixture = { store: useStore, documents, getVirtualReading };
  }, { contents, path, collection });
  await expect(panel(page)).toBeVisible();
  return result;
}
const panel = (page: Page) => page.locator('#boxed-fixture').getByRole('region', { name: '变量表', exact: true });
const entries = (page: Page) => panel(page).locator('.boxed-equation-entry');
const read = (page: Page, path: string) => page.evaluate(path => (window as any).boxedFixture.documents.get(path)?.snapshot.raw, path);
async function clipboard(page: Page) { return page.evaluate(() => navigator.clipboard.readText()); }
async function inViewport(page: Page, selector: string, scroll: string) {
  return page.locator(selector).evaluate((node, scroll) => {
    const root = document.querySelector(scroll)!, box = node.getBoundingClientRect(), viewport = root.getBoundingClientRect();
    return box.height > 0 && box.top < viewport.bottom - 10 && box.bottom > viewport.top + 10;
  }, scroll);
}

test('full note selection excludes fake boxed commands and keeps current H1 numbering', async ({ page }, info) => {
  const raw = ['`$$\\boxed{code}$$`', '$\\boxed{inline}$', '%% $$\\boxed{comment}$$ %%', '```tex\n$$\\boxed{fence}$$\n```',
    '$$\\\\boxed{escaped}$$', '$$% \\boxed{comment}\nx$$', '$$\\verb|\\boxed{literal}|$$',
    '$$\\boxed{zero}$$', '# First', '# Second', '> [!tip] Nested\n> $$\\boxed{x+y}$$ ^eq-nested'].join('\n\n');
  const state = await fixture(page, { 'note.md': raw });
  await expect(entries(page)).toHaveCount(2);
  await expect(entries(page).locator('strong')).toHaveText(['Eq. (0-4)', 'Eq. (2-1)']);
  await expect(entries(page).locator('mjx-container')).toHaveCount(2);
  expect(state.writes).toEqual([]); expect(await read(page, 'note.md')).toBe(raw);
  await page.screenshot({ path: info.outputPath('boxed-panel.png') });
});

test('offscreen navigation shows the actual formula in the text viewport without creating an ID', async ({ page }) => {
  const raw = '# Beginning\n\n' + 'Before the target.\n\n'.repeat(140) + '$$\\boxed{z=42}$$\n\nend';
  const state = await fixture(page, { 'long.md': raw });
  await entries(page).getByRole('button', { name: '跳转', exact: true }).click();
  await expect.poll(() => inViewport(page, '#boxed-fixture .cm-math-rendered', '#boxed-fixture .cm-scroller')).toBe(true);
  await expect(page.locator('#boxed-fixture .cm-math-rendered mjx-container')).toHaveAttribute('aria-label', String.raw`\boxed{z=42}`);
  expect(await read(page, 'long.md')).toBe(raw); expect(state.writes).toHaveLength(0);
});

test('reference buttons use the real clipboard, create a single ID, save and preserve unsaved edits', async ({ page }) => {
  const raw = '# Empty\n\n# Chapter\n\n$$\\boxed{E=mc^2}$$\n\nend';
  const state = await fixture(page, { 'note.md': raw });
  await page.evaluate(() => { const session = (window as any).boxedFixture.documents.get('note.md'); session.edit(session.snapshot.version, [{ from: 0, to: 0, insert: 'draft\n\n' }], 'fixture'); });
  await entries(page).getByRole('button', { name: '显式引用', exact: true }).click();
  await expect.poll(() => clipboard(page)).toMatch(/^!\[\[\^eq-[\p{L}\p{N}-]+\]\]$/u);
  const explicit = await clipboard(page);
  await entries(page).getByRole('button', { name: '隐式引用', exact: true }).click();
  await expect.poll(() => clipboard(page)).toBe(explicit.slice(1));
  const saved = await read(page, 'note.md'); expect(saved.startsWith('draft\n\n')).toBe(true);
  expect(saved.match(/\^eq-/g)).toHaveLength(1); expect(state.raw['note.md']).toBe(saved);
  expect(state.writes).toHaveLength(1);
});

test('equal formulas retain their own preview and action state across source edits and ID creation', async ({ page }) => {
  await fixture(page, { 'note.md': '# Chapter\n\n$$\\boxed{x}$$\n\nBetween\n\n$$\\boxed{x}$$\n\nend' });
  await expect(entries(page).locator('mjx-container')).toHaveCount(2);
  await page.evaluate(() => { (window as any).boxedPreviews = [...document.querySelectorAll('.boxed-equation-preview mjx-container')]; });
  await entries(page).first().getByRole('button', { name: '显式引用', exact: true }).click();
  await expect(entries(page).first()).toContainText('已复制显式引用');
  await page.evaluate(() => {
    const session = (window as any).boxedFixture.documents.get('note.md');
    session.edit(session.snapshot.version, [{ from: 0, to: 0, insert: 'New paragraph.\n\n' }], 'fixture');
  });
  await expect(entries(page).first()).toContainText('已复制显式引用');
  expect(await page.evaluate(() => (window as any).boxedPreviews.every((node: Element, index: number) =>
    node === document.querySelectorAll('.boxed-equation-preview mjx-container')[index]))).toBe(true);
  await page.evaluate(() => {
    const session = (window as any).boxedFixture.documents.get('note.md');
    const from = session.snapshot.text.indexOf('boxed{x}') + 'boxed{'.length;
    session.edit(session.snapshot.version, [{ from, to: from + 1, insert: 'y' }], 'fixture');
  });
  await expect(entries(page).first().locator('mjx-container')).toHaveAttribute('aria-label', String.raw`\boxed{y}`);
  await expect(entries(page).last().locator('mjx-container')).toHaveAttribute('aria-label', String.raw`\boxed{x}`);
  expect(await page.evaluate(() => (window as any).boxedPreviews[1] === document.querySelectorAll('.boxed-equation-preview mjx-container')[1])).toBe(true);
  await expect(entries(page).first()).toContainText('已复制显式引用');
});

test('current source edits refresh the list and conflict/lock states visibly protect reference actions', async ({ page }) => {
  const state = await fixture(page, { 'note.md': '$$x$$\n\nend' });
  await expect(panel(page)).toContainText('暂无 boxed 展示公式');
  await page.evaluate(() => (window as any).boxedFixture.documents.get('note.md').setText('$$\\boxed{new}$$\n\nend'));
  await expect(entries(page)).toHaveCount(1);
  await page.evaluate(() => { (window as any).boxedFixture.unlock = (window as any).boxedFixture.documents.get('note.md').holdEdits(); });
  await expect(entries(page).getByRole('button', { name: '显式引用', exact: true })).toBeDisabled();
  await expect(panel(page)).toContainText('正在移动');
  await page.evaluate(() => (window as any).boxedFixture.unlock());
  await expect(entries(page).getByRole('button', { name: '显式引用', exact: true })).toBeEnabled();
  state.raw['note.md'] = '$$\\boxed{other}$$';
  await page.evaluate(() => { const s = (window as any).boxedFixture.documents.get('note.md'); s.acceptExternal('$$\\boxed{other}$$', 'disk'); });
  await expect(entries(page).getByRole('button', { name: '显式引用', exact: true })).toBeDisabled();
  await expect(panel(page)).toContainText('版本冲突');
  expect(await read(page, 'note.md')).toContain('boxed{new}');
});

test.describe('controlled save failure', () => {
  test.use({ expectedErrors: ['503 (Service Unavailable)'] });

test('save failure retains the source draft and does not copy a false successful reference', async ({ page }) => {
  const state = await fixture(page, { 'note.md': '$$\\boxed{x}$$\n\nend' }); state.failWrites = true;
  await page.evaluate(() => navigator.clipboard.writeText('keep clipboard'));
  await entries(page).getByRole('button', { name: '显式引用', exact: true }).click();
  await expect(panel(page)).toContainText('复制公式引用失败');
  expect(await clipboard(page)).toBe('keep clipboard');
  expect(await read(page, 'note.md')).toMatch(/\^eq-/);
  expect(await page.evaluate(() => (window as any).boxedFixture.documents.get('note.md').snapshot.dirty)).toBe(true);
});

});

function book() {
  const paths = Array.from({ length: 10 }, (_, n) => `Book/Chapter ${n + 1}.md`);
  const files = paths.map((path, n) => ({ path, title: `Chapter ${n + 1}`, kind: 'markdown', size: 6000, headings: [] }));
  const collection = { path: 'Book', title: 'Book', revision: 'fixture', streams: [
    { title: 'Main', files }, { title: 'Other', files: [{ path: 'Book/Other.md', title: 'Other', kind: 'markdown', size: 100, headings: [] }] },
    { title: 'Media', files: [{ path: 'Book/Slides.pdf', title: 'Slides', kind: 'pdf', size: 1, headings: [] }] },
  ] };
  const raw = Object.fromEntries(paths.map((path, n) => [path, `# Chapter ${n + 1}\n\n` + 'Chapter padding.\n\n'.repeat(80) + `$$\\boxed{x=${n + 1}}$$\n\nend`]));
  raw['Book/Other.md'] = '$$\\boxed{other}$$';
  return { collection, raw, paths };
}

test('current continuous group includes unmounted Markdown chapters, copies offscreen and navigates to real visible text', async ({ page }, info) => {
  const { collection, raw, paths } = book(); const state = await fixture(page, raw, 'Book', collection);
  await expect(entries(page)).toHaveCount(10);
  expect(state.reads).toContain(paths[9]); expect(state.reads).not.toContain('Book/Other.md');
  await expect(page.locator(`[data-virtual-source="${paths[9]}"] .cm-editor`)).toHaveCount(0);
  const target = panel(page).locator(`[data-boxed-source="${paths[9]}"]`);
  await target.getByRole('button', { name: '隐式引用', exact: true }).click();
  await expect.poll(() => clipboard(page)).toMatch(/^\[\[\^eq-/);
  expect((await read(page, paths[9])).match(/\^eq-/g)).toHaveLength(1);
  expect((await read(page, paths[0])).includes('^eq-')).toBe(false);
  await target.getByRole('button', { name: '跳转', exact: true }).click();
  const selector = `[data-virtual-source="${paths[9]}"] .cm-math-rendered`;
  await expect(page.locator(selector)).toBeVisible();
  await expect.poll(() => inViewport(page, selector, '#boxed-fixture .virtual-document-scroll')).toBe(true);
  await page.screenshot({ path: info.outputPath('boxed-continuous-target.png') });
  await page.evaluate(() => (window as any).boxedFixture.getVirtualReading('Book', 'main').selectStream('Other'));
  await expect(entries(page)).toHaveCount(1); await expect(panel(page)).toContainText('Other');
  await page.evaluate(() => (window as any).boxedFixture.getVirtualReading('Book', 'main').selectStream('Media'));
  await expect(panel(page)).toContainText('暂无 boxed 展示公式'); await expect(entries(page)).toHaveCount(0);
});

test('non-Markdown pages keep the visible empty state and fixed entry instead of loading a document', async ({ page }) => {
  const state = await fixture(page, { 'image.png': '' }, 'image.png');
  await expect(panel(page)).toContainText('打开 Markdown 笔记');
  await expect(page.locator('#boxed-fixture .ribbon-fixed').getByRole('button', { name: '变量表' })).toBeVisible();
  expect(await page.evaluate(() => (window as any).boxedFixture.documents.get('image.png'))).toBeUndefined();
});

test.describe('narrow touch panel', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 430, height: 850 } });
  test('all actions remain tappable and copy the actual reference in a narrow sidebar', async ({ page }, info) => {
    await fixture(page, { 'note.md': '$$\\boxed{x}$$\n\nend' });
    await page.evaluate(() => document.documentElement.style.setProperty('--right-width', '180px'));
    for (const name of ['跳转', '显式引用', '隐式引用']) await expect(entries(page).getByRole('button', { name, exact: true })).toBeVisible();
    await entries(page).getByRole('button', { name: '显式引用', exact: true }).tap();
    await expect.poll(() => clipboard(page)).toMatch(/^!\[\[\^eq-/);
    await page.screenshot({ path: info.outputPath('boxed-touch.png') });
  });
});

test('formula previews reuse source macro definitions and refresh when the math profile changes', async ({ page }) => {
  const raw = '$$\\newcommand{\\panelLocal}{q}$$\n\n$$\\boxed{\\panelLocal+\\panelGlobal}$$';
  await fixture(page, { 'macros.md': raw });
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page).locator('mjx-container')).toHaveCount(1);
  const previous = await entries(page).locator('mjx-container').getAttribute('data-math-profile-revision');
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const [{ prepareMathProfile }, { activateMathProfile }] = await Promise.all([load('/src/lib/mathPreamble.ts'), load('/src/lib/mathjax.ts')]);
    await activateMathProfile(await prepareMathProfile({ preamble: String.raw`\newcommand{\panelGlobal}{r}` }));
  });
  await expect(entries(page).locator('mjx-container')).not.toHaveAttribute('data-math-profile-revision', previous!);
  await expect(entries(page).locator('[data-mml-node="merror"]')).toHaveCount(0);
  expect(await read(page, 'macros.md')).toBe(raw);
});

test('late offscreen chapter reads cannot replace a newer group and source errors remain visible', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let entered = 0;
  const { collection, raw, paths } = book();
  const state = await fixture(page, raw, 'Book', collection);
  await expect(entries(page)).toHaveCount(10);
  // Pause a reload through the panel's real registry loader, then change the reader scope.
  await page.route('**/api/files/content?path=Book%2FChapter%2010.md', async route => { entered++; await gate; await route.fallback(); });
  await page.evaluate(() => (window as any).boxedFixture.store.getState().setRightPanel('outline'));
  await expect(panel(page)).toHaveCount(0);
  await page.evaluate(() => (window as any).boxedFixture.store.getState().setRightPanel('variables'));
  await expect.poll(() => entered).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).boxedFixture.getVirtualReading('Book', 'main').selectStream('Other'));
  release();
  await expect(entries(page)).toHaveCount(1);
  await expect(panel(page).locator('[data-boxed-source]')).toHaveAttribute('data-boxed-source', 'Book/Other.md');
  expect(state.writes).toHaveLength(0);
  await page.evaluate(() => {
    const reader = (window as any).boxedFixture.getVirtualReading('Book', 'main');
    reader.replaceDocument({ ...reader.document, streams: [...reader.document.streams, { title: 'Missing', files: [{ path: 'Book/missing.md', title: 'Missing', kind: 'markdown', missing: true, size: 0, headings: [] }] }] });
    reader.selectStream('Missing');
  });
  await expect(panel(page).getByRole('alert')).toContainText('Book/missing.md');
  await expect(panel(page).getByRole('alert')).toContainText('来源文件已不存在');
  expect(state.reads).not.toContain('Book/missing.md');
});

test('H1 groups fold independently and the row action unboxes all commands with one undo', async ({ page }) => {
  const raw = '$$\\boxed{a}$$\n\n# First\n\n$$\\boxed{b+\\boxed{c}}$$ ^eq-keep\n\n# Second\n\n$$\\boxed{d}$$\n\nend';
  await fixture(page, { 'note.md': raw });
  const groups = panel(page).locator('.boxed-equation-group');
  await expect(groups.locator('summary')).toHaveText(['无标题', 'First', 'Second']);
  await groups.nth(1).locator('summary').click();
  await expect(groups.nth(1).locator('.boxed-equation-entry')).not.toBeVisible();
  await expect(groups.nth(0).locator('.boxed-equation-entry')).toBeVisible();
  await groups.nth(1).locator('summary').click();
  await groups.nth(1).getByRole('button', {name: '解除 boxed', exact: true}).click();
  await expect(groups.locator('summary')).toHaveText(['无标题', 'Second']);
  expect(await read(page, 'note.md')).toContain('$${b+{c}}$$ ^eq-keep');
  await page.evaluate(() => (window as any).boxedFixture.documents.get('note.md').undo());
  await expect(groups.locator('summary')).toHaveText(['无标题', 'First', 'Second']);
  expect(await read(page, 'note.md')).toBe(raw);
});
