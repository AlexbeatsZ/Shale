import { test, expect } from './test';
import { clickChoiceGap, expectPeerChoices } from './review-choice';

// VS Code style sync review: decorated tree rows, a conflict group, inline diff above the open file, one-click sync.
test('shows file conflicts and resolves only the explicitly chosen files or confirmed batch', async ({ page }) => {
  const files = [
    { path: '课程/量子化学/笔记.md', action: 'modify', hasBase: true, localChanged: true, remoteChanged: true, localSize: 120, remoteSize: 131,
      image: false, text: true, truncated: false, diff: [
        { type: 'same', lines: ['# 第三章 微扰理论', ''] },
        { type: 'del', lines: ['一阶修正只需要求 ⟨n|H′|n⟩。'] },
        { type: 'add', lines: ['一阶能量修正 E⁽¹⁾ = ⟨n|H′|n⟩，二阶要对 m ≠ n 求和。'] },
        { type: 'same', lines: ['', '## 例题'] }, { type: 'skip', lines: [], skipped: 24 }] },
    { path: 'snippets/theme.css', action: 'delete', hasBase: true, localChanged: true, remoteChanged: true, localSize: 64, remoteSize: null,
      image: false, text: true, truncated: false, diff: [{ type: 'del', lines: ['.markdown-preview { font-size: 17px; }', 'h1 { color: var(--color-accent); }'] }] },
    { path: '课程/量子化学/作业 5.md', action: 'add', hasBase: true, localChanged: true, remoteChanged: true, localSize: null, remoteSize: 40,
      image: false, text: true, truncated: false, diff: [{ type: 'add', lines: ['# 作业 5', '1. 求谐振子的一阶修正'] }] },
  ];
  let conflicts = [...files]; const resolved: unknown[] = [];
  const status = () => ({ enabled: true, endpoints: [], hasToken: true, activeEndpoint: null, phase: conflicts.length ? 'conflict' : 'idle',
    message: '', lastSuccess: '2026-11-21T10:00:00.000Z', conflictDirectory: 'fixture', conflictBranches: [], conflictCount: conflicts.length, recentResolutions: [] });
  await page.route('**/api/file-sync**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/conflict')) return route.fulfill({ json: { conflict: conflicts.length ? { id: 'fixture', files: conflicts } : null } });
    if (url.pathname.endsWith('/resolve')) {
      const body = route.request().postDataJSON(); resolved.push(body);
      conflicts = body.choice === 'files' ? conflicts.filter(file => !(file.path in body.files)) : [];
      return route.fulfill({ json: status() });
    }
    if (url.pathname.endsWith('/run')) return route.fulfill({ json: status() });
    return route.fulfill({ json: { preferences: {}, status: status() } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const React = await import('/node_modules/.vite/deps/react.js');
    const ReactDOM = await import('/node_modules/.vite/deps/react-dom_client.js');
    const createRoot = ReactDOM.createRoot ?? ReactDOM.default.createRoot;
    const { default: FileTree } = await import('/src/components/FileTree.tsx');
    const { default: SyncConflictPanel } = await import('/src/components/SyncConflictPanel.tsx');
    const { default: NativeSyncButton } = await import('/src/components/NativeSyncButton.tsx');
    const { useStore } = await import('/src/lib/store.ts');
    const { refreshSyncConflicts, useSyncConflict } = await import('/src/lib/syncConflicts.ts');
    const file = (path: string) => ({ name: path.split('/').pop(), path, type: 'file', ext: path.split('.').pop(), mtime: 1, ctime: 1, size: 1 });
    const folder = (path: string, children: any[]) => ({ name: path.split('/').pop(), path, type: 'folder', children });
    useStore.setState({ tree: { name: 'STEM', path: '', type: 'folder', children: [
      folder('课程', [folder('课程/量子化学', [file('课程/量子化学/笔记.md'), file('课程/量子化学/作业 4.md')]), file('课程/目录.md')]),
      folder('snippets', [file('snippets/theme.css')]), file('首页.md')] } as any,
      expanded: ['课程', '课程/量子化学', 'snippets'], panes: { ...useStore.getState().panes, main: { path: '课程/量子化学/笔记.md', tabId: null, history: [], histIndex: -1 } }, loadTree: async () => {},
      openFile: async (path: string) => useStore.setState(s => ({ panes: { ...s.panes, main: { ...s.panes.main, path, tabId: path } } })) } as any);
    await refreshSyncConflicts();
    const h = (React.default ?? React).createElement;
    function Main() {
      const path = useStore(state => state.panes.main.path) as string;
      const conflict = useSyncConflict(path);
      return h('div', { className: 'sync-conflict-view' }, conflict && h(SyncConflictPanel, { file: conflict }),
        h('div', { className: 'sync-conflict-content markdown-source-view', style: { padding: '16px 32px', whiteSpace: 'pre-wrap' } },
          conflict?.action === 'add' ? '' : '# 第三章 微扰理论\n\n一阶修正只需要求 ⟨n|H′|n⟩。\n\n## 例题\n…'));
    }
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div'); host.className = 'app';
    host.style.cssText = 'position:fixed;inset:0;display:grid;grid-template-columns:280px 1fr;grid-template-rows:1fr auto;background:var(--background-primary)';
    document.body.append(host);
    createRoot(host).render(h((React.default ?? React).Fragment, null,
      h('div', { className: 'nav-files-container', style: { borderRight: '1px solid var(--background-modifier-border)', overflow: 'auto', paddingTop: '6px', background: 'var(--background-secondary)' } }, h(FileTree)),
      h(Main),
      h('div', { className: 'status-bar', style: { gridColumn: '1 / 3', position: 'static' } }, h(NativeSyncButton))));
  });
  await expect(page.locator('.sync-changes .tree-row')).toHaveCount(3);
  await expect(page.locator('.tree-row.sync-conflict.is-delete[data-path="snippets/theme.css"] .sync-conflict-letter')).toHaveText('D');
  await expect(page.locator('.tree-row[data-path="课程/量子化学/作业 5.md"] .sync-conflict-letter')).toHaveText('A');
  await expect(page.locator('.sync-diff-line.is-del')).toContainText('一阶修正只需要求');
  await expect(page.getByRole('button', { name: '3 个冲突' })).toBeVisible();
  const treeConflicts = page.getByRole('group', { name: '同步冲突', exact: true });
  const panel = page.getByRole('region', { name: '同步冲突', exact: true });
  await expectPeerChoices(treeConflicts, ['全部保留本机', '全部采用服务器'], page.viewportSize()!.width);
  await expectPeerChoices(panel, ['保留本机', '采用服务器'], page.viewportSize()!.width);
  await clickChoiceGap(treeConflicts);
  await clickChoiceGap(panel);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(resolved).toEqual([]);
  await page.screenshot({ animations: 'disabled', path: test.info().outputPath('sync-conflicts-tree-and-file.png') });
  await page.locator('.sync-changes .tree-row', { hasText: 'theme.css' }).click();
  await expect(page.locator('.sync-conflict-badge')).toHaveText('将删除');
  await page.screenshot({ path: test.info().outputPath('sync-conflicts-delete.png') });
  await page.getByRole('button', { name: '保留本机', exact: true }).click();
  await expect(page.locator('.sync-changes .tree-row')).toHaveCount(2);
  expect(resolved).toEqual([{ choice: 'files', files: { 'snippets/theme.css': 'local' } }]);

  await page.setViewportSize({ width: 320, height: 900 });
  await expectPeerChoices(treeConflicts, ['全部保留本机', '全部采用服务器'], 320);
  await treeConflicts.getByRole('button', { name: '全部保留本机', exact: true }).click();
  const keep = page.getByRole('dialog', { name: '全部保留本机版本', exact: true });
  await expect(keep).toContainText('服务器上的改动将被覆盖');
  await expect(keep.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(keep).toHaveCount(0);
  await expect(treeConflicts.locator('.tree-row')).toHaveCount(2);
  expect(resolved).toHaveLength(1);

  await treeConflicts.getByRole('button', { name: '全部采用服务器', exact: true }).click();
  const adopt = page.getByRole('dialog', { name: '全部采用服务器版本', exact: true });
  await expect(adopt).toContainText('本机未同步的改动将被覆盖');
  expect(resolved).toHaveLength(1);
  const apply = adopt.getByRole('button', { name: '全部采用服务器版本', exact: true });
  await page.screenshot({ animations: 'disabled', path: test.info().outputPath('sync-batch-confirm-320.png') });
  await expect(apply).toBeInViewport({ ratio: 1 });
  await apply.click();
  await expect(treeConflicts).toHaveCount(0);
  expect(resolved).toEqual([{ choice: 'files', files: { 'snippets/theme.css': 'local' } }, { choice: 'remote' }]);
});

test('opens related text conflicts in the file-level panel and applies the whole group together', async ({ page }, info) => {
  const note = '笔记.md', related = '关联说明.md';
  const local = '# 量子化学\n\n这里是编辑中的本机段落。\n';
  const remote = '# 量子化学\n\n这里是同步服务返回的段落。\n';
  const resolved: unknown[] = [], writes: unknown[] = [];
  const settings = { ui: { theme: 'shale-light', fontTextSize: 18, fileLineWidth: 700 }, vault: { path: '/fixture' }, search: { chinese: {} } };
  const files = [note, related].map((path, index) => ({
    path, conflictId: 'grouped', action: 'modify', hasBase: true, localChanged: true, remoteChanged: true,
    localText: local, remoteText: remote, localSize: local.length, remoteSize: remote.length,
    text: true, image: false, relatedPaths: [index === 0 ? related : note], truncated: false,
    diff: [
      { type: 'same', lines: ['# 量子化学', ''] },
      { type: 'del', lines: ['这里是编辑中的本机段落。'] },
      { type: 'add', lines: ['这里是同步服务返回的段落。'] },
    ],
  }));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/vault-identity' || url.pathname === '/api/writing') return route.fallback();
    if (url.pathname === '/api/settings/') {
      if (route.request().method() === 'PUT') Object.assign(settings.ui, route.request().postDataJSON().ui);
      return route.fulfill({ json: settings });
    }
    if (url.pathname === '/api/uistate/' && route.request().method() === 'GET') {
      return route.fulfill({ json: { tabs: [{ path: note, title: note }], activePath: note, leftOpen: false, rightOpen: false } });
    }
    if (url.pathname === '/api/files/') {
      return route.fulfill({ json: { path: '', name: 'STEM', type: 'folder', children: files.map(({ path }) => ({ path, name: path, type: 'file' })) } });
    }
    if (url.pathname === '/api/plugins/') return route.fulfill({ json: { plugins: [] } });
    if (url.pathname === '/api/settings/css-snippets') return route.fulfill({ json: { snippets: [], vault: 'browser-fixture' } });
    if (url.pathname === '/api/file-sync') return route.fulfill({ json: { status: { enabled: false } } });
    if (url.pathname === '/api/files/content') {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { path: url.searchParams.get('path'), content: local, revision: 'r1', vault: 'browser-fixture' } });
      }
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true, revision: 'r2' } });
    }
    if (url.pathname === '/api/file-sync/resolve') {
      resolved.push(route.request().postDataJSON());
      return route.fulfill({ json: {} });
    }
    if (url.pathname === '/api/file-sync/conflict') {
      return route.fulfill({ json: { conflict: resolved.length ? null : { id: 'grouped', files } } });
    }
    if (url.pathname === '/api/native-features') return route.fulfill({ json: { tags: {}, lint: {} } });
    return route.fulfill({ json: { entries: [], backlinks: [], links: [], types: {}, hits: [] } });
  });
  await page.routeWebSocket('**/ws', socket => socket.send(JSON.stringify({ type: 'connected' })));
  await page.goto('/');
  await expect(page.locator('.main-pane .cm-content')).toContainText('这里是编辑中的本机段落');
  await page.evaluate(async () => {
    const { refreshSyncConflicts } = await import('/src/lib/syncConflicts.ts');
    await refreshSyncConflicts();
  });
  const slot = page.locator('.workspace');
  const panel = slot.getByRole('region', { name: '整组同步冲突', exact: true });
  await expect(panel).toContainText(`同时影响关联文件：${related}`);
  await expect(panel.locator('.sync-diff-line.is-add')).toContainText('这里是同步服务返回的段落');
  await expect(slot.getByRole('region', { name: '同步冲突审阅' })).toHaveCount(0);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(async theme => {
      const { api } = await import('/src/lib/api.ts');
      await api.putSettings({ ui: { theme: `shale-${theme}` } });
    }, theme);
    await expect(page.locator('body')).toHaveClass(new RegExp(`theme-${theme}`));
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      if (width <= 768) await expect(page.locator('.app')).toHaveClass(/mobile/);
      await expectPeerChoices(panel, ['保留本机', '采用服务器'], width);
      await page.screenshot({ animations: 'disabled', path: info.outputPath(`sync-file-review-${theme}-${width}.png`) });
    }
  }
  await clickChoiceGap(panel);
  expect(resolved).toEqual([]);
  expect(writes).toEqual([]);
  await panel.getByRole('button', { name: '采用服务器', exact: true }).click();
  await expect(panel).toHaveCount(0);
  expect(resolved).toEqual([{ choice: 'files', files: { [note]: 'remote', [related]: 'remote' } }]);
  expect(writes).toEqual([]);
});
