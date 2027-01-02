import type { Page } from '@playwright/test';
import type { TreeNode } from '../../web/src/lib/api';
import { expect, test } from './test';

const floatKey = process.platform === 'darwin' ? 'Meta' : 'Control';

async function newFloatingChat(page: Page) {
  await page.getByRole('button', { name: '新建中央标签页' }).click({ modifiers: [floatKey] });
  const home = page.locator('.floating-window .workspace-launcher');
  await home.getByRole('button', { name: '新建对话', exact: true }).click();
  await expect(home).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  let persisted: Record<string, unknown> = {};
  const contents: Record<string, string> = {
    'Agent/化学/_Task/_Task 本周.md': '# 本周',
    'Agent/化学/_Task/Task 练习.md': '# 练习',
    'Agent/_Task/_Task 学期.md': '# 学期',
    'Mojian/练习.md': '---\nshale-board: 1\n---\n\n' + ' '.repeat(70000),
    '练习.board': '---\nshale-board: 1\n---\n\n' + ' '.repeat(70000),
    'note.md': '# 研究笔记\n\n这里有一段需要向 Agent 追问的核心推导内容。',
    'other.md': '# 参考笔记\n\n另一份文档内容。',
  };
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/uistate/') {
      if (method === 'PUT') persisted = route.request().postDataJSON();
      return route.fulfill({ json: persisted });
    }
    if (url.pathname === '/api/settings/') {
      return route.fulfill({ json: { vault: { agentFolder: 'Agent' }, ui: {} } });
    }
    if (url.pathname === '/api/drafts') return route.fulfill({ json: { ok: true } });
    if (url.pathname === '/api/files/content') {
      if (method === 'PUT') {
        const body = route.request().postDataJSON();
        contents[body.path] = body.content;
        return route.fulfill({ json: { ok: true, revision: 'rev-' + Object.keys(contents).length } });
      }
      const path = url.searchParams.get('path')!;
      if (!(path in contents)) return route.fulfill({ status: 404, json: { error: 'not found' } });
      return route.fulfill({ json: { path, content: contents[path], revision: 'base', vault: 'browser-fixture' } });
    }
    if (url.pathname === '/api/agent-task-links') return route.fulfill({ json: [] });
    if (url.pathname === '/api/files/rename') {
      const body = route.request().postDataJSON();
      contents[body.to] = contents[body.from] ?? '';
      delete contents[body.from];
      return route.fulfill({ json: { ok: true } });
    }
    if (url.pathname === '/api/files/') {
      const children: TreeNode[] = [];
      const folders = new Map<string, TreeNode[]>();
      for (const path of Object.keys(contents)) {
        const parts = path.split('/');
        const name = parts.pop()!;
        let nodes = children, dir = '';
        for (const part of parts) {
          dir = dir ? dir + '/' + part : part;
          let nested = folders.get(dir);
          if (!nested) {
            nested = [];
            folders.set(dir, nested);
            nodes.push({ name: part, path: dir, type: 'folder', children: nested });
          }
          nodes = nested;
        }
        nodes.push({ name, path, type: 'file', ext: 'md', mtime: 1, ctime: 1, size: contents[path].length });
      }
      return route.fulfill({ json: { name: 'Fixture', type: 'folder', path: '', children } });
    }
    return route.fulfill({ json: { types: {}, backlinks: [], enabled: false, hits: [], matches: [] } });
  });

  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async (platform: string) => {
    // Provide a lightweight desktop agent bridge stub so AgentPage renders its composer & context menu entry.
    (window as any).shaleDesktop = {
      platform,
      agent: {
        access: async () => ({ mode: 'vault-read', defaultEffort: '' }),
        onAccessChange: () => () => {},
        catalog: async () => ({ groups: [{ account: { id: 'mock', label: 'Mock', kind: 'compatible' }, models: [{ id: 'mock-1', label: 'Mock 1', efforts: ['medium'] }] }] }),
        info: async () => ({ bookmarks: [], usage: null }),
        outputs: async () => {},
        stop: async () => {},
      },
    };
    const module = (path: string) => import(path);
    const [React, ReactDOM, { default: Tabs }, { default: Workspace }, { default: FloatingLayer }, { default: Menu },
      { useStore, flushWorkspaceState }, { documents }, { sharedApp }, { conversation }, active] = await Promise.all([
      module('/node_modules/.vite/deps/react.js'), module('/node_modules/.vite/deps/react-dom_client.js'),
      module('/src/components/WorkspaceTabs.tsx'), module('/src/components/Workspace.tsx'),
      module('/src/components/FloatingLayer.tsx'), module('/src/components/ContextMenu.tsx'),
      module('/src/lib/store.ts'), module('/src/lib/documents.ts'), module('/src/lib/plugins.ts'),
      module('/src/lib/agentConversation.ts'), module('/src/lib/activeEditor.ts'),
    ]);
    document.getElementById('root')!.hidden = true;
    await useStore.getState().loadTree();
    await useStore.getState().loadUiState();
    await useStore.getState().openFile('note.md');
    await useStore.getState().openFile('other.md');
    await useStore.getState().showTab('note.md');
    const h = (React.default ?? React).createElement;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0';
    document.body.append(host);
    const root = (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host);
    root.render(h('div', { className: 'app theme-light' }, h(Tabs), h(Workspace), h(FloatingLayer), h(Menu)));
    (window as any).floatFixture = { store: useStore, flushWorkspaceState, documents, sharedApp, conversation, active };
  }, process.platform);
  await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('研究笔记');
});

test('modified top and note plus buttons open home over the split without moving tabs', async ({ page }) => {
  await expect(page.locator('.tab-bar').getByRole('button', { name: '新建对话浮窗' })).toHaveCount(0);
  await page.evaluate(async () => {
    const s = (window as any).floatFixture.store.getState();
    s.setTabGroup(['note.md'], 'blue');
    s.setTabGroup(['note.md'], 'red');
    await s.openToSide('other.md');
  });
  const win = page.locator('.floating-window');
  const main = page.locator('.workspace .main-pane');
  const split = page.locator('.workspace .split-pane');
  await page.locator('.tab-add').click({ modifiers: [floatKey] });
  await expect(win.locator('.workspace-launcher')).toBeVisible();
  await expect(win).toHaveAttribute('data-floating-path', /^home:\/\//);
  await win.getByRole('button', { name: /关闭浮窗/ }).click();
  await main.locator('[data-group=blue] .agent-tab-new').click({ modifiers: [floatKey] });
  await expect(win.locator('.workspace-launcher')).toBeVisible();
  await expect(main.locator('.cm-content')).toContainText('研究笔记');
  await expect(split.locator('.cm-content')).toContainText('参考笔记');
  await expect(page.locator('.tab-bar .tab')).toHaveCount(2);
  await win.getByRole('button', { name: /收起到标签栏/ }).click();
  await expect(page.locator('.tab[data-tab-path^="home://"]')).toHaveAttribute('data-tab-group', 'blue');
});

for (const path of ['Mojian/练习.md','练习.board']) {
  test('pins large boards by source in an existing chat ' + path, async ({page}) => {
    await newFloatingChat(page);
    await page.evaluate(path => (window as any).floatFixture.store.getState().openFile(path,true,'main'),path);
    const board = page.locator('.main-pane .whiteboard');
    await expect(board).toBeVisible();
    await board.click({position:{x:180,y:160}});
    const win = page.locator('.floating-window .agent-page');
    const chip = win.locator('.agent-chip:not(.fixed)').filter({hasText:'白板 · 练习'});
    await chip.getByTitle('固定到上下文').click({timeout:5000});
    const fixed = win.locator('.agent-chip.fixed').filter({hasText:'白板 · 练习'});
    await fixed.getByTitle(path).click();
    await expect(win.locator('.agent-raw')).toContainText('view_document');
    expect((await win.locator('.agent-raw').innerText()).length).toBeLessThan(300);
  });
}

test('same group uses identical rail coordinates for agent and note', async ({page}) => {
  await page.evaluate(async () => {
    const s = (window as any).floatFixture.store.getState();
    await s.newNote('Agent/化学','main','agent');
    s.setTabGroup(['Agent/化学/新建对话.md','note.md'],'red');
  });
  const rail = page.locator('.main-pane .page-tab-nav');
  await expect(rail.locator('[data-group=red]')).toBeVisible();
  const chat = (await rail.boundingBox())!;
  await page.evaluate(()=> (window as any).floatFixture.store.getState().showTab('note.md'));
  await expect(page.locator('.main-pane .agent-page')).toHaveCount(0);
  const note = (await rail.boundingBox())!;
  expect(chat.x+chat.width/2).toBeCloseTo(note.x+note.width/2,0);
  expect(chat.y+chat.height/2).toBeCloseTo(note.y+note.height/2,0);
});

test('modified Agent plus creates a temporary chat in its folder with only the local pinned task', async ({ page }) => {
  await page.evaluate(async () => {
    const s = (window as any).floatFixture.store.getState();
    await s.newNote('Agent/化学', 'main', 'agent');
    s.setTabGroup(['Agent/化学/新建对话.md'], 'red');
  });
  await page.locator('.main-pane .agent-tab-nav [data-group=red] .agent-tab-new').click({ modifiers: [floatKey] });
  const win = page.locator('.floating-window');
  await expect(win.locator('.agent-page')).toBeVisible();
  await expect(win).toHaveAttribute('data-floating-path', 'Agent/化学/新建对话 1.md');
  const result = await page.evaluate(() => {
    const { store, documents } = (window as any).floatFixture;
    const s = store.getState(), w = s.floatingWindows[0];
    return { main: s.panes.main.path, groups: w.groups, temporary: documents.isTemporary(w.path),
      text: documents.get(w.path).snapshot.text };
  });
  expect(result).toMatchObject({ main: 'Agent/化学/新建对话.md', groups: { red: 1 }, temporary: true });
  expect(result.text).toContain('[[Agent/化学/_Task/_Task 本周]]');
  expect(result.text).not.toMatch(/学期|练习/);
});

test('creates a temporary floating Agent Page from top bar, moves and resizes it, and leaves the main note intact', async ({ page }) => {
  await newFloatingChat(page);
  const win = page.locator('.floating-window');
  await expect(win).toHaveCount(1);
  await expect(win.locator('.agent-page')).toBeVisible();
  // Floating Agent Page omits duplicate AgentPath and AgentTabNav
  await expect(win.locator('.agent-page-path')).toHaveCount(0);
  await expect(win.locator('.agent-tab-nav')).toHaveCount(0);
  // Main note stays open underneath
  expect(await page.evaluate(() => (window as any).floatFixture.store.getState().panes.main.path)).toBe('note.md');

  // Move by dragging the header
  const before = (await win.boundingBox())!;
  const head = win.locator('.floating-window-head');
  const headBox = (await head.boundingBox())!;
  await page.mouse.move(headBox.x + 80, headBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(headBox.x - 40, headBox.y + 68, { steps: 6 });
  await page.mouse.up();
  const moved = (await win.boundingBox())!;
  expect(Math.round(moved.x - before.x)).toBeCloseTo(-120, -1);
  expect(Math.round(moved.y - before.y)).toBeCloseTo(50, -1);

  // Resize from bottom-right handle
  const se = win.locator('[data-resize-edge="se"]');
  const seBox = (await se.boundingBox())!;
  await page.mouse.move(seBox.x + 6, seBox.y + 6);
  await page.mouse.down();
  await page.mouse.move(seBox.x + 86, seBox.y + 56, { steps: 5 });
  await page.mouse.up();
  const resized = (await win.boundingBox())!;
  expect(resized.width).toBeGreaterThan(moved.width + 60);
  expect(resized.height).toBeGreaterThan(moved.height + 40);
});

test('selecting text in a note and choosing "在浮窗中问 Agent" pins the selection in a new floating window', async ({ page }) => {
  await page.evaluate(() => {
    const view = (window as any).floatFixture.active.getEditorForPath('note.md');
    const line = view.state.doc.line(3);
    view.dispatch({ selection: { anchor: line.from, head: line.to } });
    view.focus();
    const lineEl = document.querySelectorAll<HTMLElement>('.workspace .main-pane .cm-line')[2];
    const rect = lineEl.getBoundingClientRect();
    lineEl.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect.left + 40, clientY: rect.top + 8 }));
  });
  const menuItem = page.getByRole('menuitem', { name: '在浮窗中问 Agent' });
  await expect(menuItem).toBeVisible();
  await menuItem.click();

  const win = page.locator('.floating-window');
  await expect(win).toHaveCount(1);
  await expect(win.locator('.agent-page')).toBeVisible();
  await expect(win.locator('.agent-chip.fixed')).toHaveCount(1);
  // Original note stays active in main pane
  expect(await page.evaluate(() => (window as any).floatFixture.store.getState().panes.main.path)).toBe('note.md');
});

test('drags floating window to tab bar to stash without switching, then Command/Ctrl-drags tab back to float preserving draft and bounds', async ({ page }) => {
  await newFloatingChat(page);
  const win = page.locator('.floating-window');
  await expect(win).toHaveCount(1);

  // Type a draft into the floating Agent conversation so we verify continuity across dock -> float
  const floatPath = await win.getAttribute('data-floating-path');
  expect(floatPath).toBeTruthy();
  await page.evaluate((path: string) => {
    const { documents, conversation } = (window as any).floatFixture;
    const doc = documents.get(path);
    conversation(doc).update({ draft: '继续追问这个推导的关键假设' });
  }, floatPath!);

  // Resize & move to a specific geometry so we verify bounds memory
  await page.evaluate(() => {
    const s = (window as any).floatFixture.store.getState();
    s.updateFloatingWindowBounds(s.floatingWindows[0].id, { x: 210, y: 120, width: 512, height: 430 });
  });
  await expect.poll(() => win.boundingBox().then(b => b?.width)).toBe(512);

  // Drag floating window header up into the tab bar -> stashes into tab bar without replacing note.md
  const headBox = (await win.locator('.floating-window-head').boundingBox())!;
  const tabBarBox = (await page.locator('.tab-bar').boundingBox())!;
  await page.mouse.move(headBox.x + 80, headBox.y + 18);
  await page.mouse.down();
  await page.mouse.move(tabBarBox.x + 260, tabBarBox.y + 14, { steps: 8 });
  await expect(page.locator('.tab-bar.is-floating-dock-target')).toHaveCount(1);
  await page.mouse.up();

  await expect(win).toHaveCount(0);
  const dockedTab = page.locator(`.tab[data-tab-path="${floatPath}"]`);
  await expect(dockedTab).toHaveCount(1);
  // Current note remained untouched!
  expect(await page.evaluate(() => (window as any).floatFixture.store.getState().panes.main.path)).toBe('note.md');

  // Plain click switches to the docked tab and preserves draft
  await dockedTab.click();
  await expect(page.locator('.workspace .main-pane .agent-page')).toBeVisible();
  expect(await page.evaluate((path: string) => {
    const { documents, conversation } = (window as any).floatFixture;
    return conversation(documents.get(path)).snapshot().draft;
  }, floatPath!)).toBe('继续追问这个推导的关键假设');

  // Command (macOS) / Ctrl (other) + click without drag still multi-selects tabs and does NOT float
  const modKey = process.platform === 'darwin' ? 'Meta' : 'Control';
  await dockedTab.click({ modifiers: [modKey] });
  await expect(win).toHaveCount(0);
  await expect(dockedTab).toHaveClass(/is-multiselected/);

  // Command / Ctrl + drag tab onto workspace turns it back into a floating window with remembered size & draft
  const tabBox = (await dockedTab.boundingBox())!;
  await page.mouse.move(tabBox.x + 28, tabBox.y + tabBox.height / 2);
  await page.keyboard.down(modKey);
  await page.mouse.down();
  await page.mouse.move(620, 340);
  await page.mouse.up();
  await page.keyboard.up(modKey);

  await expect(win).toHaveCount(1);
  await expect(dockedTab).toHaveCount(0);
  const refloatedBox = (await win.boundingBox())!;
  expect(refloatedBox.width).toBe(512);
  expect(refloatedBox.height).toBe(430);
  expect(await page.evaluate((path: string) => {
    const { documents, conversation } = (window as any).floatFixture;
    return conversation(documents.get(path)).snapshot().draft;
  }, floatPath!)).toBe('继续追问这个推导的关键假设');
});

test('supports header open-as-tab, z-order focus, rename sync, close without deleting, and uistate persistence', async ({ page }) => {
  await newFloatingChat(page);
  await newFloatingChat(page);
  const wins = page.locator('.floating-window');
  await expect(wins).toHaveCount(2);

  // Clicking the first (lower) window raises it to the top of the stack
  const firstId = await wins.nth(0).getAttribute('data-floating-window');
  await wins.nth(0).locator('.floating-window-head').click();
  const topId = await page.evaluate(() => (window as any).floatFixture.store.getState().floatingWindows.at(-1).id);
  expect(topId).toBe(firstId);

  // Renaming the underlying file updates the floating window title & path
  const oldPath = await page.evaluate(() => (window as any).floatFixture.store.getState().floatingWindows.at(-1).path);
  const newPath = 'Agent/热力学讨论.md';
  await page.evaluate(({ from, to }) => (window as any).floatFixture.store.getState().renamePath(from, to), { from: oldPath, to: newPath });
  await expect(page.locator(`.floating-window[data-floating-path="${newPath}"] .floating-window-title strong`)).toHaveText('热力学讨论');

  // Persist & reload uistate preserves floating windows
  await page.evaluate(() => (window as any).floatFixture.flushWorkspaceState());
  await page.evaluate(() => (window as any).floatFixture.store.getState().loadUiState());
  await expect(page.locator(`.floating-window[data-floating-path="${newPath}"]`)).toHaveCount(1);

  // Click "转为标签页并打开" docks and activates the renamed chat
  await page.locator(`.floating-window[data-floating-path="${newPath}"]`).getByRole('button', { name: '转为标签页并打开' }).click();
  await expect(page.locator(`.floating-window[data-floating-path="${newPath}"]`)).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).floatFixture.store.getState().panes.main.path)).toBe(newPath);

  // The unsubmitted float was omitted from the restored layout.
  await expect(wins).toHaveCount(0);
  await newFloatingChat(page);
  await expect(wins).toHaveCount(1);
  await page.locator('.floating-window').getByRole('button', { name: /关闭浮窗/ }).click();
  await expect(wins).toHaveCount(0);
});

for (const timing of ['before', 'during'] as const) {
  test(`quick tab drag floats with modifier pressed ${timing} movement`, async ({ page }) => {
    const tab = page.locator('.tab[data-tab-path="other.md"]');
    const box = (await tab.boundingBox())!;
    await page.mouse.move(box.x + 32, box.y + box.height / 2);
    if (timing === 'before') await page.keyboard.down(floatKey);
    await page.mouse.down();
    if (timing === 'during') {
      await page.mouse.move(box.x + 32, box.y + box.height + 30, { steps: 3 });
      await page.keyboard.down(floatKey);
    }
    await page.mouse.move(920, 340);
    await page.mouse.up();
    await page.keyboard.up(floatKey);
    await expect(page.locator('.floating-window')).toHaveCount(1, { timeout: 2000 });
    await expect(tab).toHaveCount(0);
    await expect(page.locator('.workspace .main-pane .cm-content')).toContainText('研究笔记');
    await expect(page.locator('.split-pane, .floating-drop-preview, .pane-drop-indicator, body.is-app-dragging')).toHaveCount(0);
  });
}

test('holding the tab still switches between split and float immediately, and Escape cancels', async ({ page }) => {
  const tab = page.locator('.tab[data-tab-path="other.md"]');
  const box = (await tab.boundingBox())!;
  await page.mouse.move(box.x + 32, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(960, 300, { steps: 8 });
  const pane = page.locator('.pane-drop-indicator');
  const preview = page.locator('.floating-drop-preview');
  await expect(pane).toBeVisible();
  await page.keyboard.down(floatKey);
  await expect(preview).toBeVisible({ timeout: 1500 });
  await expect(pane).toHaveCount(0);
  await page.keyboard.up(floatKey);
  await expect(pane).toBeVisible();
  await expect(preview).toHaveCount(0);
  await page.keyboard.down(floatKey);
  await expect(preview).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.up(floatKey);
  await expect(tab).toBeVisible();
  await expect(page.locator('.floating-window, .split-pane, .floating-drop-preview, .pane-drop-indicator, body.is-app-dragging')).toHaveCount(0);
});

test('a quick release with no intermediate move uses the final pointer coordinates', async ({ page }) => {
  const tab = page.locator('.tab[data-tab-path="other.md"]');
  const box = (await tab.boundingBox())!;
  const input = await page.context().newCDPSession(page);
  const modifiers = process.platform === 'darwin' ? 4 : 2;
  await input.send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1,
    x: box.x + 32, y: box.y + box.height / 2, modifiers });
  await input.send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1,
    x: 750, y: 152, modifiers });
  await input.detach();
  const win = page.locator('.floating-window[data-floating-path="other.md"]');
  await expect(win).toBeVisible();
  const bounds = (await win.boundingBox())!;
  expect(Math.abs(bounds.x + bounds.width / 2 - 750)).toBeLessThan(2);
  expect(Math.abs(bounds.y + 18 - 152)).toBeLessThan(2);
  await expect(tab).toHaveCount(0);
});

test('releasing the modifier before the mouse drops into the pane', async ({ page }) => {
  const tab = page.locator('.tab[data-tab-path="other.md"]');
  const box = (await tab.boundingBox())!;
  await page.keyboard.down(floatKey);
  await page.mouse.move(box.x + 32, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(960, 300);
  await expect(page.locator('.floating-drop-preview')).toBeVisible();
  await page.keyboard.up(floatKey);
  await page.mouse.up();
  await expect(page.locator('.split-pane .cm-content')).toContainText('参考笔记');
  await expect(page.locator('.floating-window, .floating-drop-preview, .pane-drop-indicator')).toHaveCount(0);
});
