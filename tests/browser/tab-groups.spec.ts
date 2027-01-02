import { test, expect } from './test';
import type { Page } from '@playwright/test';

async function groupStep(page: Page, key: string) {
  if (process.platform === 'darwin') await page.keyboard.press('Control+Shift+' + key);
  else await page.evaluate(key => (window as any).groupFixture.sharedApp.commands.executeCommandById('workspace:swap-group-' + (key === 'X' ? 'next' : 'previous')), key);
}

test.beforeEach(async ({ page }) => {
  let persisted: Record<string, unknown> = {};
  const paragraphs = Array.from({ length: 240 }, (_, i) => `Row ${i} with enough text to select in the editor.\n`).join('\n');
  const contents: Record<string, string> = {
    'a.md': '# A\n\nDraft A', 'b.md': '# B', 'c.md': '# C',
    'board.md': '---\nshale-board: 1\n---\n\n<!-- block abc 144 3200 480 -->\n# 远处的标题\n<!-- end abc -->\n',
    'outline.md': '# 标题一\n\n## 小节\n\n####### 行内标题\n\n~~~md\n# 样例\n~~~\n' + paragraphs + '\n# 标题一\n\n结束',
    'long-a.md': '# Long A\n\n' + paragraphs, 'long-b.md': '# Long B\n\n' + paragraphs,
  };
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/settings/hotkeys') return route.fulfill({ json: { version: 1, vault: 'browser-fixture', bindings: {
      'workspace:central-tab-left': [{ modifiers: ['Alt'], key: 'F7' }],
      'workspace:central-tab-right': [{ modifiers: ['Alt'], key: 'F8' }],
      'editor:focus-left': [{modifiers:['Alt','Shift'],key:'Z'}], 'editor:focus-right': [{modifiers:['Alt','Shift'],key:'X'}] }, platforms: { windows: { 'workspace:swap-group-previous': [], 'workspace:swap-group-next': [] }, mac: { 'workspace:swap-group-previous': [{modifiers:['PhysicalCtrl','Shift'],key:'Z'}], 'workspace:swap-group-next': [{modifiers:['PhysicalCtrl','Shift'],key:'X'}] } } } });
    if (url.pathname === '/api/uistate/') {
      if (route.request().method() === 'PUT') persisted = route.request().postDataJSON();
      return route.fulfill({ json: persisted });
    }
    if (url.pathname === '/api/drafts') return route.fulfill({ json: { ok: true } });
    if (url.pathname === '/api/files/content') {
      if (route.request().method() === 'PUT') { const body = route.request().postDataJSON(); contents[body.path] = body.content; return route.fulfill({ json: { revision: 'saved' } }); }
      return route.fulfill({ json: { path: url.searchParams.get('path'), content: contents[url.searchParams.get('path')!] ?? '', revision: 'base', vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/files/tree') return route.fulfill({ json: { name: 'Fixture', type: 'folder', path: '', children: Object.keys(contents).map(path => ({ name: path, path, type: 'file' })) } });
    return route.fulfill({ json: { types: {}, backlinks: [], enabled: false, hits: [], matches: [] } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const module = (path: string) => import(path);
    const { refreshHotkeys } = await module('/src/lib/search.ts'); await refreshHotkeys();
    const [React, ReactDOM, { default: Tabs }, { default: Workspace }, { default: Menu }, { default: Rail }, { default: Panels }, { useStore, flushWorkspaceState }, { documents }, { sharedApp }, active] = await Promise.all([
      module('/node_modules/.vite/deps/react.js'), module('/node_modules/.vite/deps/react-dom_client.js'),
      module('/src/components/WorkspaceTabs.tsx'), module('/src/components/Workspace.tsx'), module('/src/components/ContextMenu.tsx'), module('/src/components/SidebarTabRail.tsx'), module('/src/components/SidebarTabPanels.tsx'),
      module('/src/lib/store.ts'), module('/src/lib/documents.ts'), module('/src/lib/plugins.ts'), module('/src/lib/activeEditor.ts'),
    ]);
    document.getElementById('root')!.hidden = true;
    await useStore.getState().loadUiState();
    for (const path of ['a.md', 'b.md', 'c.md']) await useStore.getState().openFile(path);
    const h = (React.default ?? React).createElement, host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0'; document.body.append(host);
    const root = (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host);
    root.render(h('div', { className: 'app theme-dark' }, h(Tabs), h(Workspace), h('div', { className: 'ribbon' }, h(Rail, { side: 'right' })),
      h('div', { className: 'group-side-body', style: { position: 'absolute', right: 40, top: 100, width: 260, height: 400, zIndex: 20 } }, h(Panels, { side: 'right', open: true })), h(Menu)));
    window.addEventListener('keydown', event => { if (sharedApp.commands.dispatchHotkey(event)) { event.preventDefault(); event.stopPropagation(); } }, true);
    (window as any).groupFixture = { store: useStore, flushWorkspaceState, documents, sharedApp, active };
  });
  await expect(page.locator('.tab-bar .tab')).toHaveCount(3);
});

test('central notes retain separate scroll and selection through single tabs and a parked split', async ({ page }) => {
  const noteTab = (key: string) => page.locator(`.tab[data-tab-id="${key}"]`);
  const pane = (id: 'main' | 'split') => page.locator(`.workspace .${id}-pane .cm-editor`);
  const remember = async (id: 'main' | 'split', path: string, line: number) => {
    await expect(pane(id)).toBeVisible();
    await page.evaluate(({ path, line }) => {
      const view = (window as any).groupFixture.active.getEditorForPath(path);
      const from = view.state.doc.line(line).from;
      view.dispatch({ selection: { anchor: from, head: from + 5 } });
      view.scrollDOM.scrollTop = view.lineBlockAt(from).top;
      return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, { path, line });
    return pane(id).locator('.cm-scroller').evaluate(el => el.scrollTop);
  };
  const check = async (id: 'main' | 'split', top: number, path: string, line: number) => {
    expect(top).toBeGreaterThan(300);
    await expect.poll(() => pane(id).locator('.cm-scroller').evaluate(el => el.scrollTop)).toBeCloseTo(top, 0);
    await expect.poll(() => page.evaluate(({ path, line }) => {
      const view = (window as any).groupFixture.active.getEditorForPath(path);
      const from = view.state.doc.line(line).from;
      return [view.state.selection.main.anchor - from, view.state.selection.main.head - from];
    }, { path, line })).toEqual([0, 5]);
  };
  await page.evaluate(async () => {
    const { store } = (window as any).groupFixture;
    await store.getState().openFile('long-b.md');
    await store.getState().openFile('long-a.md');
  });
  const original = await remember('main', 'long-a.md', 130);
  const editor = await pane('main').elementHandle();
  await noteTab('long-b.md').click();
  await noteTab('long-a.md').click();
  await check('main', original, 'long-a.md', 130);
  expect(await pane('main').evaluate((current, previous) => current === previous, editor)).toBe(true);
  await editor?.dispose();

  await noteTab('long-a.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '复制标签页', exact: true }).click();
  const copy = page.locator('.tab[data-tab-path="long-a.md"]').last();
  await expect(copy).toHaveClass(/active/);
  const duplicate = await remember('main', 'long-a.md', 240);
  await noteTab('long-a.md').click();
  await check('main', original, 'long-a.md', 130);
  await copy.click();
  await check('main', duplicate, 'long-a.md', 240);

  await noteTab('long-a.md').click();
  await page.evaluate(() => (window as any).groupFixture.store.getState().openToSide('long-b.md', 'down'));
  const main = await remember('main', 'long-a.md', 170);
  const split = await remember('split', 'long-b.md', 200);
  await noteTab('c.md').click();
  await expect(pane('split')).toHaveCount(0);
  await noteTab('long-b.md').click();
  await check('main', main, 'long-a.md', 170);
  await check('split', split, 'long-b.md', 200);
  await expect(noteTab('long-b.md')).toHaveClass(/is-focused/);
});

test('restoring a split waits for both activation sessions and publishes both panes together', async ({ page }) => {
  await page.evaluate(async () => {
    const { store, documents } = (window as any).groupFixture;
    await store.getState().showTab('a.md');
    await store.getState().openToSide('b.md', 'right');
    await store.getState().showTab('c.md');
    const changes: unknown[] = [];
    store.subscribe((state: any, previous: any) => {
      if (state.panes.main.path !== previous.panes.main.path || state.panes.split.path !== previous.panes.split.path) {
        changes.push([state.panes.main.path, state.panes.split.path, state.splitDirection]);
      }
    });
    const open = documents.openForActivation.bind(documents);
    let release!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    let start!: () => void;
    const started = new Promise<void>(resolve => { start = resolve; });
    documents.openForActivation = async (path: string) => {
      if (path === 'b.md') { start(); await blocked; }
      return open(path);
    };
    Object.assign((window as any).groupFixture, { changes, started, release, open });
  });
  await page.locator('.tab[data-tab-id="b.md"]').click();
  await page.evaluate(() => (window as any).groupFixture.started);
  await expect(page.locator('.workspace .main-pane [data-document-id="c.md"]')).toBeVisible();
  await expect(page.locator('.workspace .split-pane')).toHaveCount(0);
  await expect(page.locator('.tab-split-group')).toHaveClass(/is-parked/);
  await page.evaluate(() => {
    const { documents, open, release } = (window as any).groupFixture;
    documents.openForActivation = open;
    release();
  });
  await expect(page.locator('.workspace .main-pane [data-document-id="a.md"]')).toBeVisible();
  await expect(page.locator('.workspace .split-pane [data-document-id="b.md"]')).toBeVisible();
  expect(await page.evaluate(() => (window as any).groupFixture.changes)).toEqual([['a.md', 'b.md', 'right']]);
});

test('Command/Ctrl multi-selection groups in click order; single menus recolor and remove; left border is visible', async ({ page }) => {
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  const tab = (path: string) => page.locator(`.tab[data-tab-path="${path}"]`);
  await tab('c.md').click({ modifiers: [mod] }); await tab('a.md').click({ modifiers: [mod] });
  await expect(page.locator('.tab.is-multiselected')).toHaveCount(2);
  await expect(tab('c.md')).toHaveClass(/active/);
  await tab('a.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '设置分组（2 个标签页）', exact: true }).hover();
  await page.getByRole('menuitemcheckbox', { name: '蓝色', exact: true }).click();
  expect(await page.evaluate(() => (window as any).groupFixture.store.getState().tabs.filter((tab: any) => tab.groups?.blue !== undefined).sort((a:any,b:any)=>a.groups.blue-b.groups.blue).map((tab:any)=>tab.path))).toEqual(['c.md','a.md']);
  expect(await tab('a.md').evaluate(el => [getComputedStyle(el).borderLeftWidth, getComputedStyle(el).borderLeftColor])).toEqual(['3px', 'rgb(84, 142, 220)']);
  await tab('b.md').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '设置分组', exact: true }).hover();
  await page.getByRole('menuitemcheckbox', { name: '红色', exact: true }).click();
  await expect(tab('a.md')).toHaveAttribute('data-tab-group', 'blue');
  await expect(tab('b.md')).toHaveAttribute('data-tab-group', 'red');
  await tab('b.md').click({ button: 'right' }); await page.getByRole('menuitem', { name: '设置分组', exact: true }).hover();
  await expect(page.getByRole('menuitemcheckbox', { name: '红色', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('menuitemcheckbox', { name: '移出分组', exact: true })).toHaveCount(0);
  await page.getByRole('menuitemcheckbox', { name: '红色', exact: true }).click();
  await expect(tab('b.md')).not.toHaveAttribute('data-tab-group');
});

test('selected color toggles off for a batch and split/sidebar members without changing page ownership', async ({ page }) => {
  const tab = (key: string) => page.locator(`[data-tab-id="${key}"]`).first();
  const color = async (key: string, name: string, count = 1) => {
    await tab(key).click({ button: 'right' });
    await page.getByRole('menuitem', { name: count > 1 ? `设置分组（${count} 个标签页）` : '设置分组', exact: true }).hover();
    await page.getByRole('menuitemcheckbox', { name, exact: true }).click();
  };
  const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
  await tab('c.md').click({ modifiers: [mod] });
  await tab('a.md').click({ modifiers: [mod] });
  await color('a.md', '蓝色', 2);
  await color('a.md', '蓝色', 2);
  for (const key of ['a.md', 'c.md']) await expect(tab(key)).not.toHaveAttribute('data-tab-group');
  await expect(page.locator('.tab.is-multiselected')).toHaveCount(2);

  await page.evaluate(async () => {
    const s = (window as any).groupFixture.store.getState();
    s.setSelectedTabs([]); await s.showTab('a.md'); await s.openToSide('b.md');
  });
  await color('b.md', '紫色'); await color('b.md', '紫色');
  await expect(tab('b.md')).not.toHaveAttribute('data-tab-group');
  await expect(page.locator('.workspace .split-pane .cm-content')).toContainText('# B');
  await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('Draft A');

  await page.evaluate(async () => (window as any).groupFixture.store.getState().openSidebarTab('right', 'markdown', { file: 'a.md' }, 'side-toggle'));
  await color('sidebar:side-toggle', '绿色'); await color('sidebar:side-toggle', '绿色');
  await expect(tab('sidebar:side-toggle')).not.toHaveAttribute('data-tab-group');
  await expect(page.locator('.group-side-body .sidebar-note:not([hidden]) .cm-content')).toContainText('Draft A');
  await page.evaluate(async () => { const f = (window as any).groupFixture; await f.flushWorkspaceState(); await f.store.getState().loadUiState(); });
  await expect(tab('b.md')).not.toHaveAttribute('data-tab-group');
  await expect(tab('sidebar:side-toggle')).not.toHaveAttribute('data-tab-group');
});

test('single pane configured group commands immediately displays group members and cycles from the newly visible page', async ({ page }) => {
  await page.evaluate(async () => { const s = (window as any).groupFixture.store.getState(); s.setTabGroup(['c.md','a.md','b.md'], 'blue'); await s.showTab('a.md'); });
  const main = page.locator('.workspace .main-pane .cm-content');
  await expect(main).toContainText('Draft A');
  await main.click();
  for (const [key, content] of [['X','# B'],['X','# C'],['X','Draft A'],['Z','# C'],['Z','# B'],['Z','Draft A']]) {
    await groupStep(page, key);
    await expect(main).toContainText(content);
    await expect(page.locator('.workspace .split-pane')).toHaveCount(0);
  }
  expect(await page.evaluate(() => (window as any).groupFixture.store.getState().tabs.filter((t:any)=>t.groups?.blue !== undefined).sort((a:any,b:any)=>a.groups.blue-b.groups.blue).map((t:any)=>t.path))).toEqual(['c.md','a.md','b.md']);
});

test('real configured group commands uses fixed join order, wraps and leaves the other split member untouched', async ({ page }) => {
  await page.evaluate(async () => { const s = (window as any).groupFixture.store.getState(); s.setTabGroup(['c.md','a.md','b.md'], 'blue'); await s.showTab('a.md'); await s.openToSide('home://side'); });
  const main = page.locator('.workspace .main-pane');
  await expect(main.locator('.cm-content')).toContainText('Draft A');
  await main.locator('.cm-content').click();
  await groupStep(page, 'X');
  await expect(main.locator('.cm-content')).toContainText('# B');
  await groupStep(page, 'X');
  await expect(main.locator('.cm-content')).toContainText('# C');
  await groupStep(page, 'Z');
  await expect(main.locator('.cm-content')).toContainText('# B');
  expect(await page.evaluate(() => (window as any).groupFixture.store.getState().panes.split.path)).toBe('home://side');
});

test('focused split pane brings its neighbor forward even when that neighbor is already in the main pane', async ({ page }) => {
  await page.evaluate(async () => { const s = (window as any).groupFixture.store.getState(); s.setTabGroup(['a.md','b.md','c.md'], 'red'); await s.showTab('a.md'); await s.openToSide('b.md'); });
  const main = page.locator('.workspace .main-pane [data-document-id]'), side = page.locator('.workspace .split-pane .cm-content');
  await expect(side).toContainText('# B');
  await side.click();
  for (const [key, text] of [['Z','Draft A'],['Z','# C'],['X','Draft A']]) {
    await groupStep(page, key);
    await expect(side).toContainText(text);
    await expect(main).toHaveAttribute('data-document-id', 'b.md');
  }
});

test('duplicate note menu creates a neighboring view, shares edits in split, restores identities and closes one copy', async ({ page }) => {
  const original = page.locator('.tab[data-tab-id="a.md"]');
  await original.click({ button: 'right' }); await page.getByRole('menuitem', { name: '复制标签页', exact: true }).click();
  await expect(page.locator('.tab[data-tab-path="a.md"]')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => (window as any).groupFixture.store.getState().panes.main.tabId)).toMatch(/^tab:/);
  const copy = await page.evaluate(() => (window as any).groupFixture.store.getState().panes.main.tabId);
  expect(copy).toMatch(/^tab:/);
  expect(await page.locator('.tab').evaluateAll(tabs=>tabs.map(tab=>tab.getAttribute('data-tab-id')))).toEqual(['a.md', copy, 'b.md', 'c.md']);
  await page.evaluate(async copy => { const s = (window as any).groupFixture.store.getState(); await s.showTab('a.md'); await s.openToSide(copy); }, copy);
  const main = page.locator('.workspace .main-pane .cm-content'), side = page.locator('.workspace .split-pane .cm-content');
  await expect(side).toContainText('Draft A');
  await main.click(); await page.keyboard.press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End'); await page.keyboard.type(' shared');
  await expect(side).toContainText('shared');
  await page.evaluate(async () => { const f = (window as any).groupFixture; f.store.getState().setTabGroup([f.store.getState().panes.split.tabId], 'purple'); await f.flushWorkspaceState(); await f.store.getState().loadUiState(); });
  await expect(page.locator(`.tab[data-tab-id="${copy}"]`)).toHaveAttribute('data-tab-group','purple');
  expect(await page.evaluate(() => (window as any).groupFixture.store.getState().panes.split.tabId)).toBe(copy);
  await page.locator(`.tab[data-tab-id="${copy}"] .close`).click();
  await expect(page.locator('.tab[data-tab-path="a.md"]')).toHaveCount(1);
  await expect(main).toContainText('shared');
});

test('side rail supports grouping and duplication with unique identities and cycles only within its own strip', async ({ page }) => {
  await page.evaluate(async () => { const s=(window as any).groupFixture.store.getState(); await s.openSidebarTab('right','markdown',{file:'a.md'},'side-a'); await s.openSidebarTab('right','markdown',{file:'b.md'},'side-b'); });
  const side = page.locator('[data-tab-id="sidebar:side-a"]');
  await side.click({ button: 'right' }); await page.getByRole('menuitem', { name: '设置分组', exact: true }).hover(); await page.getByRole('menuitemcheckbox',{name:'绿色',exact:true}).click();
  await side.click({ button: 'right' }); await page.getByRole('menuitem',{name:'复制标签页',exact:true}).click();
  await expect(page.locator('.ribbon-tabs [role=tab]')).toHaveCount(3);
  expect(await page.evaluate(()=> (window as any).groupFixture.store.getState().rightTabs.map((tab:any)=>tab.state.file))).toEqual(['a.md','a.md','b.md']);
  await page.evaluate(() => { const s=(window as any).groupFixture.store.getState(); s.setTabGroup(['sidebar:side-b'],'green'); });
  await side.click();
  const content = page.locator('.group-side-body .sidebar-note:not([hidden]) .cm-content');
  await expect(content).toContainText('Draft A');
  await content.click();
  await groupStep(page, 'X');
  await expect(content).toContainText('# B');
  await expect(page.locator('[data-tab-id="sidebar:side-b"]')).toHaveClass(/active/);
  await groupStep(page, 'X');
  await expect(content).toContainText('Draft A');
  await groupStep(page, 'Z');
  await expect(content).toContainText('# B');
  await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('# C');
});


test('Mac uses physical Control, Windows has no group binding, and Option focus bindings remain', async ({ page }) => {
  const keys = await page.evaluate(() => {
    const c=(window as any).groupFixture.sharedApp.commands;
    return { mac: c.getHotkeys('workspace:swap-group-next',true), windows: c.getHotkeys('workspace:swap-group-next',false), defaults: c.getDefaultHotkeys('workspace:swap-group-next'), focus: c.getHotkeys('editor:focus-right',true) };
  });
  expect(keys).toEqual({mac:[{modifiers:['PhysicalCtrl','Shift'],key:'X'}],windows:[],defaults:[],focus:[{modifiers:['Alt','Shift'],key:'X'}]});
  if (process.platform === 'darwin') {
    await page.evaluate(() => (window as any).groupFixture.store.getState().setTabGroup(['a.md','b.md','c.md'],'blue'));
    await page.locator('.workspace .main-pane .cm-content').click();
    await page.keyboard.press('Meta+Shift+X');
    await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('# C');
    await groupStep(page,'X');
    await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('Draft A');
  }
});

test('only the focused concrete tab is highlighted and split shells stay neutral', async ({ page }, info) => {
  await page.evaluate(async () => {
    const s = (window as any).groupFixture.store.getState();
    await s.showTab('a.md'); await s.openToSide('b.md');
  });
  const tab = (key: string) => page.locator(`.tab[data-tab-id="${key}"]`);
  for (const theme of ['theme-dark', 'theme-light']) {
    await page.locator('.app').evaluate((app, theme) => app.className = 'app ' + theme, theme);
    for (const [pane, key] of [['main', 'a.md'], ['split', 'b.md']] as const) {
      await page.locator(`.workspace .${pane}-pane .cm-content:visible`).click();
      await page.mouse.move(1400, 750);
      await expect(page.locator('.tab.active')).toHaveCount(1);
      await expect(tab(key)).toHaveClass(/active/);
      await expect(tab(key)).toHaveAttribute('aria-selected', 'true');
      const colors = await page.locator('.tab-split-group').evaluate(group => {
        const active = group.querySelector('.tab.active')!, other = group.querySelector('.tab:not(.active)')!;
        return { shell: getComputedStyle(group).backgroundColor, shadow: getComputedStyle(group).boxShadow,
          active: getComputedStyle(active).backgroundColor, other: getComputedStyle(other).backgroundColor };
      });
      expect(colors.shell).toBe('rgba(0, 0, 0, 0)');
      expect(colors.shadow).toBe('none');
      expect(colors.active).not.toBe(colors.other);
      await page.locator('.tab-bar').screenshot({ path: info.outputPath(`${theme}-${pane}-focused.png`) });
    }
  }
  await tab('c.md').click();
  await expect(page.locator('.tab.active')).toHaveCount(1);
  await expect(tab('c.md')).toHaveClass(/active/);
  await expect(page.locator('.tab-split-group .tab.active')).toHaveCount(0);
  await tab('a.md').click();
  await expect(tab('a.md')).toHaveClass(/active/);
  await expect(page.locator('.tab.active')).toHaveCount(1);
  // A sidebar page owns focus as well; it must not leave a central member highlighted.
  await page.evaluate(async () => {
    const store = (window as any).groupFixture.store;
    await store.getState().openSidebarTab('right', 'markdown', { file: 'c.md' }, 'C');
  });
  await page.locator('.group-side-body .cm-content:visible').click();
  await expect(page.locator('.tab.active')).toHaveCount(0);
  await tab('b.md').click();
  await expect(page.locator('.tab.active')).toHaveCount(1);
  await expect(tab('b.md')).toHaveClass(/active/);
});

test('split tab shells contain both members and keep the new-tab button after the scrolling strip', async ({ page }, info) => {
  await page.evaluate(async () => {
    const s = (window as any).groupFixture.store.getState();
    await s.showTab('a.md'); await s.openToSide('b.md');
  });
  for (const direction of ['right', 'down']) {
    await page.evaluate(async direction => {
      const s = (window as any).groupFixture.store.getState();
      await s.showTab('a.md'); await s.openToSide('b.md', direction);
    }, direction);
    for (const parked of [false, true]) {
      await page.evaluate(async parked => {
        await (window as any).groupFixture.store.getState().showTab(parked ? 'c.md' : 'a.md');
      }, parked);
      if (direction === 'down') await expect(page.locator('.tab-split-group')).toHaveClass(/is-down/);
      else await expect(page.locator('.tab-split-group')).not.toHaveClass(/is-down/);
      for (const width of [1480, 800, 480, 320]) {
        await page.setViewportSize({ width, height: 780 });
        const layout = await page.locator('.tab-bar').evaluate(bar => {
          const group = bar.querySelector('.tab-split-group')!, strip = bar.querySelector('.tab-scroll')!;
          const bounds = group.getBoundingClientRect(), scroll = strip.getBoundingClientRect();
          const members = [...group.querySelectorAll('.tab')].map(tab => tab.getBoundingClientRect());
          const plus = bar.querySelector('[aria-label="新建中央标签页"]')!.getBoundingClientRect();
          return { groupRight: bounds.right, membersRight: Math.max(...members.map(box => box.right)),
            plusLeft: plus.left, plusRight: plus.right, stripRight: scroll.right, viewport: innerWidth,
            lastRight: strip.lastElementChild!.getBoundingClientRect().right };
        });
        expect(layout.membersRight, `${direction}, parked=${parked}, width=${width}: members overflow their shell`).toBeLessThanOrEqual(layout.groupRight + 1);
        expect(layout.plusLeft).toBeGreaterThanOrEqual(layout.stripRight - 1);
        expect(layout.plusRight).toBeLessThanOrEqual(layout.viewport);
        if (layout.lastRight <= layout.stripRight + 1)
          expect(layout.plusLeft - layout.lastRight, `empty end gap: ${direction}, parked=${parked}, width=${width}`).toBeLessThanOrEqual(4);
      }
    }
  }
  await page.locator('.tab-bar').screenshot({ path: info.outputPath('split-tabs-narrow.png') });
  await page.getByRole('button', { name: '新建中央标签页', exact: true }).click();
  await expect(page.locator('.tab-split-group')).toHaveClass(/is-parked/);
  await expect(page.locator('.workspace-launcher')).toBeVisible();
});

test('new-tab button follows the last visible tab without an empty flex sizing gap', async ({ page }) => {
  await page.evaluate(async () => {
    const store = (window as any).groupFixture.store;
    await store.getState().showTab('a.md');
    for (const key of ['b.md', 'c.md']) await store.getState().closeTab(key);
  });
  for (const title of ['推导弱耦合近似', 'A'.repeat(120), '配位化学系统讲解'.repeat(8)]) {
    await page.evaluate(title => (window as any).groupFixture.store.setState((s: any) => ({ tabs: s.tabs.map((tab: any) => ({...tab, title})) })), title);
    for (const width of [1480, 800, 480]) {
      await page.setViewportSize({ width, height: 780 });
      const layout = await page.locator('.tab-bar').evaluate(bar => {
        const last = bar.querySelector('.tab-scroll > :last-child')!.getBoundingClientRect();
        const plus = bar.querySelector('[aria-label="新建中央标签页"]')!.getBoundingClientRect();
        return { gap: plus.left - last.right, vertical: (plus.top + plus.bottom - last.top - last.bottom) / 2 };
      });
      expect(layout.gap, `title=${title.slice(0, 12)}, width=${width}`).toBeGreaterThanOrEqual(-1);
      expect(layout.gap, `title=${title.slice(0, 12)}, width=${width}`).toBeLessThanOrEqual(4);
      expect(Math.abs(layout.vertical), 'plus shares the tab label vertical center').toBeLessThanOrEqual(1);
    }
  }
});

async function tabEndGap(page: Page) {
  return page.locator('.tab-bar').evaluate(bar => {
    const units = [...bar.querySelector('.tab-scroll')!.children].filter(element => element.hasAttribute('data-tab-unit'));
    return bar.querySelector('.tab-add')!.getBoundingClientRect().left - units.at(-1)!.getBoundingClientRect().right;
  });
}

async function beginMouseTabDrag(page: Page) {
  const source = (await page.locator('.tab[data-tab-id="a.md"]').boundingBox())!;
  await page.mouse.move(source.x + 35, source.y + source.height / 2); await page.mouse.down();
  const target = (await page.locator('.workspace .editor-area').boundingBox())!;
  await page.mouse.move(target.x + target.width * .62, target.y + target.height * .45, { steps: 12 });
  await expect(page.locator('.tab-drop-end')).toHaveCount(1);
}

test('tab drag clears after the source unmounts on drop and pane drop still receives its path', async ({ page }) => {
  await page.evaluate(() => window.addEventListener('pointerup', () => {
    const store = (window as any).groupFixture.store;
    store.setState((state: any) => ({ tabs: state.tabs.filter((tab: any) => tab.path !== 'a.md') }));
  }, { capture: true, once: true }));
  expect(await tabEndGap(page)).toBe(2);
  await beginMouseTabDrag(page);
  expect(await tabEndGap(page)).toBe(52);
  await page.mouse.up();
  await expect(page.locator('.split-pane [data-document-id="a.md"]')).toBeVisible();
  await expect(page.locator('.tab-drop-end')).toHaveCount(0);
  await expect(page.locator('.tab-scroll')).not.toHaveClass(/is-dragging/);
  expect(await tabEndGap(page)).toBe(2);
  await page.getByRole('button', { name: '新建中央标签页', exact: true }).click();
  expect(await tabEndGap(page)).toBe(2);
});

test('a global pointerup clears a removed source even without the original tab handler', async ({ page }) => {
  await beginMouseTabDrag(page);
  await page.evaluate(() => (window as any).groupFixture.store.setState((state: any) => ({ tabs: state.tabs.filter((tab: any) => tab.path !== 'a.md') })));
  await expect(page.locator('.tab[data-tab-id="a.md"]')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.tab-drop-end')).toHaveCount(0);
  expect(await tabEndGap(page)).toBe(2);
});

test('the next pointer clears a drag whose source and ending events were both lost', async ({ page }) => {
  await beginMouseTabDrag(page);
  await page.evaluate(() => (window as any).groupFixture.store.setState((state: any) => ({ tabs: state.tabs.filter((tab: any) => tab.path !== 'a.md') })));
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown')));
  await page.mouse.up();
  await expect(page.locator('.tab-drop-end')).toHaveCount(0);
  expect(await tabEndGap(page)).toBe(2);
});

test('real dragging to the end still reorders tabs and removes its temporary zone', async ({ page }) => {
  const source = (await page.locator('.tab[data-tab-id="a.md"]').boundingBox())!;
  const target = (await page.locator('.tab[data-tab-id="b.md"]').boundingBox())!;
  await page.mouse.move(source.x + 35, source.y + source.height / 2); await page.mouse.down();
  await page.mouse.move(target.x + 30, target.y + target.height / 2, { steps: 10 });
  await expect(page.locator('.tab-drop-end')).toHaveCount(1);
  const end = (await page.locator('.tab-drop-end').boundingBox())!;
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.locator('.tab-scroll > [data-tab-unit]').evaluateAll(elements => elements.map(element => element.getAttribute('data-tab-unit')))).toEqual(['b.md', 'c.md', 'a.md']);
  await expect(page.locator('.tab-drop-end')).toHaveCount(0);
  expect(await tabEndGap(page)).toBe(2);
});

test('cancelling one drag cannot clear the next drag', async ({ page }) => {
  await beginMouseTabDrag(page);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const source = (await page.locator('.tab[data-tab-id="b.md"]').boundingBox())!;
  await page.mouse.move(source.x + 35, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + 60, source.y + source.height / 2);
  await expect(page.locator('.tab[data-tab-id="b.md"]')).toHaveClass(/is-drag-source/);
  await expect(page.locator('.tab-drop-end')).toHaveCount(1);
  await page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 20)));
  await expect(page.locator('.tab-scroll')).toHaveClass(/is-dragging/);
  await page.mouse.up();
  await expect(page.locator('.tab-drop-end')).toHaveCount(0);
});

test('touch hold and hover still reorder before release cleanup', async ({ page }) => {
  const source = (await page.locator('.tab[data-tab-id="a.md"]').boundingBox())!;
  const target = (await page.locator('.tab[data-tab-id="c.md"]').boundingBox())!;
  const input = await page.context().newCDPSession(page);
  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: source.x + 30, y: source.y + source.height / 2 }] });
  await page.waitForTimeout(380); // The product's 350ms hold-to-lift gesture.
  await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: target.x + 30, y: target.y + target.height / 2 }] });
  await expect(page.locator('.tab-drop-gap')).toHaveCount(1); // The 450ms insert dwell.
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.locator('.tab-scroll > [data-tab-unit]').evaluateAll(elements => elements.map(element => element.getAttribute('data-tab-unit')))).toEqual(['b.md', 'a.md', 'c.md']);
  await expect(page.locator('.tab-drop-end')).toHaveCount(0); expect(await tabEndGap(page)).toBe(2);
  await input.detach();
});

test('physical Control group shortcut works in actual Vim Normal Visual and Insert modes', async ({ page }) => {
  test.skip(process.platform !== 'darwin', 'Windows intentionally has no group shortcut');
  await page.evaluate(async () => {
    const s=(window as any).groupFixture.store.getState(); s.setTabGroup(['a.md','b.md','c.md'],'blue'); await s.showTab('a.md');
    window.dispatchEvent(new CustomEvent('settings-changed',{detail:{ui:{vimEnabled:true,vimInputMethod:false}}}));
  });
  const editor=page.locator('.workspace .main-pane .cm-editor');
  await expect(editor).toHaveAttribute('data-vim-mode','normal');
  await editor.locator('.cm-content').click();
  await groupStep(page,'X'); await expect(editor.locator('.cm-content')).toContainText('# B');
  await editor.locator('.cm-content').click(); await page.keyboard.press('v');
  await expect(editor).toHaveAttribute('data-vim-mode','visual');
  await groupStep(page,'X'); await expect(editor.locator('.cm-content')).toContainText('# C');
  await editor.locator('.cm-content').click(); await page.keyboard.press('Escape'); await page.keyboard.press('i');
  await expect(editor).toHaveAttribute('data-vim-mode','insert');
  await groupStep(page,'X'); await expect(editor.locator('.cm-content')).toContainText('Draft A');
  await groupStep(page,'Z'); await expect(editor.locator('.cm-content')).toContainText('# C');
});

test('leaving 打开关联视图 keeps the parent menu, focus and entrance animation stable', async ({ page }) => {
  await page.locator('.tab[data-tab-id="c.md"]').click({ button: 'right' });
  const menu = page.locator('.context-menu:not(.submenu)');
  const trigger = menu.getByText('打开关联视图', { exact: true });
  await expect(trigger).toBeVisible();
  const snapshot = await menu.evaluateHandle(async root => {
    await Promise.all(root.getAnimations().map(a => a.finished));
    const starts: string[] = [];
    root.addEventListener('animationstart', event => {
      if (event.target === root) starts.push(event.animationName);
    });
    return { root, first: root.firstElementChild, focus: document.activeElement, starts };
  });
  for (let i = 0; i < 2; i++) {
    await trigger.hover();
    await expect(menu.locator('.submenu')).toBeVisible();
    await menu.getByText('在文件列表中显示', { exact: true }).hover();
    await expect(menu.locator('.submenu')).toHaveCount(0);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  expect(await menu.evaluate((root, before) => ({
    sameRoot: root === before.root, sameRow: root.firstElementChild === before.first,
    sameFocus: document.activeElement === before.focus, starts: before.starts,
  }), snapshot)).toEqual({ sameRoot: true, sameRow: true, sameFocus: true, starts: [] });
  await trigger.hover();
  await menu.locator('.submenu').getByText('大纲', { exact: true }).click();
  await expect(menu).toHaveCount(0);
});

test('configured central shortcuts follow visible units even with sidebar focus and unrelated colors', async ({ page }) => {
  const defaults = await page.evaluate(async () => {
    const { store, sharedApp } = (window as any).groupFixture;
    const s = store.getState();
    await s.openFile('long-a.md');
    await s.showTab('c.md');
    s.setTabGroup(['c.md', 'a.md'], 'blue');
    await s.openToSide('a.md', 'down');
    await s.openSidebarTab('left', 'markdown', { file: 'a.md' }, 'left');
    await s.openSidebarTab('right', 'markdown', { file: 'b.md' }, 'right');
    return ['left', 'right'].map(direction => sharedApp.commands.getDefaultHotkeys('workspace:central-tab-' + direction));
  });
  expect(defaults).toEqual([[], []]);
  const visible = (pane: string) => page.locator('.workspace .' + pane + '-pane [data-document-id]');
  await expect(visible('split')).toHaveAttribute('data-document-id', 'a.md');
  for (const [key, expected, back] of [['Alt+F8', 'long-a.md', 'Alt+F7'], ['Alt+F7', 'b.md', 'Alt+F8']]) {
    await page.keyboard.press(key);
    await expect(visible('main')).toHaveAttribute('data-document-id', expected);
    await expect(visible('split')).toHaveCount(0);
    await expect(page.locator('.tab-split-group.is-parked .tab')).toHaveText([/c/, /a/]);
    await page.keyboard.press(back);
    await expect(visible('main')).toHaveAttribute('data-document-id', 'c.md');
    await expect(visible('split')).toHaveAttribute('data-document-id', 'a.md');
    await expect(page.locator('.tab-split-group.is-down:not(.is-parked)')).toHaveCount(1);
  }
  expect(await page.evaluate(() => {
    const s = (window as any).groupFixture.store.getState();
    return [s.leftActiveId, s.rightActiveId, s.leftOpen, s.rightOpen, s.rightTabs.map((t: {id: string}) => t.id)];
  })).toEqual(['left', 'right', true, true, ['left', 'right']]);
});

test('page dots show a single switchable group and create a homepage in that group', async ({ page }) => {
  await page.evaluate(async () => {
    const s = (window as any).groupFixture.store.getState();
    s.setTabGroup(['a.md','c.md'], 'blue');
    s.setTabGroup(['b.md','c.md'], 'red');
  });
  const rail = page.locator('.workspace .page-tab-nav');
  const cycle = rail.getByRole('button', { name: '切换分组', exact: true });
  const create = rail.getByRole('button', { name: '新建', exact: true });
  await expect(rail.locator('[aria-current=true]')).toHaveCount(1);
  await expect(rail.locator('[data-group=blue] [aria-current]')).toHaveText(['a','c']);
  await expect(rail.locator('[data-group=red]')).toHaveCount(0);
  await cycle.click();
  await expect(rail.locator('[data-group=red] [aria-current]')).toHaveText(['b','c']);
  await expect(rail.locator('[data-group=blue]')).toHaveCount(0);
  await create.hover();
  await expect(create.locator('span')).toHaveText('新建');
  await create.click();
  await expect(cycle).toHaveCount(0);
  await expect(page.locator('.workspace-launcher')).toBeVisible();
  await expect(rail.locator('[data-group=red] [aria-current]')).toHaveCount(3);
  await expect(rail.locator('[data-group=blue]')).toHaveCount(0);
  await page.evaluate(() => (window as any).groupFixture.store.getState().openFile('long-a.md'));
  await expect(rail.locator('[data-group=red] [aria-current=true]')).toHaveText('long-a');
  await rail.locator('[aria-label=c]').click();
  await expect(rail.locator('[data-group=red] [aria-current=true]')).toHaveText('c');
  await cycle.click();
  await expect(rail.locator('[data-group=blue]')).toHaveCount(1);
  await rail.locator('[data-group=blue] [aria-label=a]').click();
  await expect(page.locator('.main-pane .cm-content')).toContainText('Draft A');
});

test('heading marks use the live H1, H1–6 and H1–7 setting and exact source offsets', async ({ page }) => {
  await page.evaluate(() => (window as any).groupFixture.store.getState().openFile('outline.md'));
  const pane = page.locator('.workspace .main-pane');
  const marks = pane.locator('.heading-rail button');
  const set = (headingNavigation: string) => page.evaluate(headingNavigation => {
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { headingNavigation } } }));
  }, headingNavigation);
  await expect(marks).toHaveCount(2);
  await set('h1-h6');
  await expect(marks).toHaveCount(3);
  await set('all');
  await expect(marks).toHaveCount(4);
  expect(await marks.evaluateAll(items => items.map(item => item.getAttribute('data-level')))).toEqual(['1','2','7','1']);
  const lengths = await marks.evaluateAll(items => items.map(item => parseFloat(getComputedStyle(item, '::before').width)));
  expect(lengths[0]).toBeGreaterThan(lengths[1]);
  expect(lengths[1]).toBeGreaterThan(lengths[2]);
  await marks.nth(2).hover();
  await expect(pane.locator('.heading-preview')).toHaveText('行内标题');
  if (process.env.SHALE_NAV_PREVIEW) await page.screenshot({path: process.env.SHALE_NAV_PREVIEW});
  await marks.last().click();
  await expect.poll(() => pane.locator('.cm-scroller').first().evaluate(el => el.scrollTop)).toBeGreaterThan(1000);
  await expect(marks.last()).toHaveAttribute('aria-current','true');
  await marks.first().click();
  await expect.poll(() => pane.locator('.cm-scroller').first().evaluate(el => el.scrollTop)).toBeLessThan(250);
  await set('h1');
  await expect(marks).toHaveCount(2);
});

test('sidebar dots stay in their own strip and a second colour can be toggled independently', async ({ page }) => {
  await page.evaluate(async () => {
    const s = (window as any).groupFixture.store.getState();
    await s.openSidebarTab('right', 'markdown', { file: 'a.md' }, 'first');
    await s.openSidebarTab('right', 'markdown', { file: 'b.md' }, 'second');
    s.setTabGroup(['sidebar:first', 'sidebar:second'], 'green');
    s.setTabGroup(['c.md', 'a.md'], 'green');
  });
  const side = page.locator('.group-side-body .page-tab-nav');
  await expect(side.locator('[aria-current]')).toHaveText(['a', 'b']);
  await side.locator('[aria-label=a]').click();
  await expect(side.locator('[aria-current=true]')).toHaveText('a');
  const central = page.locator('.main-pane .page-tab-nav');
  await expect(central.locator('[aria-current=true]')).toHaveText('c');
  const tab = page.locator('.tab[data-tab-path="c.md"]');
  const toggle = async () => {
    await tab.click({ button: 'right' });
    await page.getByRole('menuitem', { name: '设置分组', exact: true }).hover();
    await expect(page.getByRole('menuitemcheckbox', { name: '绿色' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('menuitemcheckbox', { name: '红色' }).click();
  };
  await toggle();
  await expect(tab).toHaveAttribute('data-tab-group', 'red green');
  await expect(central.locator('[aria-current=true]')).toHaveCount(1);
  await central.getByRole('button', { name: '切换分组' }).click();
  await expect(central.locator('[data-group=red]')).toHaveCount(1);
  await expect(side.locator('[data-group=green]')).toHaveCount(1);
  await toggle();
  await expect(tab).toHaveAttribute('data-tab-group', 'green');
  await expect(central.locator('[data-group=green]')).toHaveCount(1);
  await expect(central.locator('.page-tab-switch')).toHaveCount(0);
});

test('board headings move the camera to the text without editing the board', async ({ page }) => {
  await page.evaluate(() => (window as any).groupFixture.store.getState().openFile('board.md'));
  const main = page.locator('.main-pane');
  const block = main.locator('.board-block');
  await expect(block).not.toBeInViewport();
  await expect(main.locator('.page-tab-nav')).toBeVisible();
  await main.getByRole('button', { name: '跳转到 远处的标题' }).click({timeout: 5000});
  await expect(block).toBeInViewport();
  expect(await page.evaluate(() => (window as any).groupFixture.documents.get('board.md').snapshot.dirty)).toBe(false);
});
