import { test, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let directory: string, vault: string, backend: string, child: ChildProcess;
let requests: Set<Promise<void>>;
const body = '# original\n\n正文保持不变。\n';
test.beforeEach(async ({ page }) => {
  requests = new Set();
  test.setTimeout(60000);
  const temporary = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(temporary, { recursive: true });
  directory = await fs.mkdtemp(path.join(temporary, 'file-defaults-browser-'));
  vault = path.join(directory, 'vault');
  const data = path.join(directory, 'data');
  await fs.mkdir(path.join(vault, 'Notes'), { recursive: true }); await fs.mkdir(data);
  await fs.writeFile(path.join(vault, 'Notes/original.md'), body);
  await fs.writeFile(path.join(vault, 'Notes/taken.md'), 'existing target');
  await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({ tabs: [{ path: 'Notes/original.md', title: 'Notes/original.md' }], activePath: 'Notes/original.md' }));
  child = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
    cwd: process.cwd(), windowsHide: true,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: data, VAULT_PATH: vault,
      ALLOWED_ROOTS: directory, SHALE_INITIAL_VAULT: '', NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stdout!.on('data', chunk => { logs += chunk.toString(); });
  child.stderr!.on('data', chunk => { logs += chunk.toString(); });
  await expect.poll(async () => {
    if (child.exitCode !== null) throw new Error(logs);
    return fs.readFile(path.join(data, 'operations-endpoint.json'), 'utf8').then(text => JSON.parse(text).url, () => '');
  }, { timeout: 20000 }).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  backend = JSON.parse(await fs.readFile(path.join(data, 'operations-endpoint.json'), 'utf8')).url;
  await page.route('**/api/**', route => {
    const task = (async () => {
      const url = new URL(route.request().url());
      const response = await route.fetch({ url: backend + url.pathname + url.search });
      if (!page.isClosed()) await route.fulfill({ response });
    })();
    requests.add(task);
    return task.finally(() => requests.delete(task));
  });
  await page.routeWebSocket('**/ws', () => {});
  await page.routeWebSocket(url => url.searchParams.has('token'), socket => socket.send(JSON.stringify({ type: 'connected' })));
  await page.route('**/', async route => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const entry = '/@fs/' + path.resolve('tests/browser/appearanceFixture.tsx').replaceAll('\\', '/');
    await route.fulfill({ response, body: (await response.text()).replace('/src/main.tsx', entry) });
  });
  await page.goto('/');
  await expect(page.locator('.main-pane .cm-content')).toContainText('正文保持不变');
});
test.afterEach(async ({ page }) => {
  // Close the real workspace before stopping its backend, avoiding late saves.
  try {
    const entry = '/@fs/' + path.resolve('tests/browser/appearanceFixture.tsx').replaceAll('\\', '/');
    if (!page.isClosed()) await page.evaluate(async entry => {
      const storePath = '/src/lib/store.ts';
      const { flushWorkspaceState } = await import(storePath);
      await flushWorkspaceState(); const { dispose } = await import(entry); dispose(); await flushWorkspaceState();
    }, entry);
  } finally {
    await page.close();
    await Promise.all([...requests]);
    if (child?.exitCode === null) {
      const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
      child.kill(); await closed;
    }
    const prefix = path.join(os.tmpdir(), '.agents', 'file-defaults-browser-');
    if (directory && path.resolve(directory).startsWith(prefix)) await fs.rm(directory, { recursive: true, force: true });
  }
});

test('settings persist and default creation respects explicit folder choices', async ({ page }) => {
  await page.evaluate(async () => {
    const name = '/src/lib/store.ts'; const { useStore } = await import(name);
    useStore.getState().setSettings(true);
  });
  // The first page is 外观; default locations live under 文件与链接 and apply as they change.
  await page.getByRole('button', { name: '文件与链接', exact: true }).click();
  await page.getByRole('combobox', { name: '新建文件的默认位置', exact: true }).selectOption('folder');
  await page.getByRole('button', { name: '选择新建文件夹路径', exact: true }).click();
  await page.locator('.plugin-modal .suggestion-item', { hasText: 'Notes' }).first().click();
  await expect(page.getByRole('combobox', { name: '新建文件夹路径', exact: true })).toHaveValue('Notes');
  await page.getByRole('combobox', { name: '新建文件夹路径', exact: true }).fill('Inbox/Nested');
  const agentFolder = page.getByRole('combobox', { name: '学习对话文件夹', exact: true });
  await agentFolder.fill('06 Agents');
  await page.getByRole('combobox', { name: '附件的默认位置', exact: true }).selectOption('subfolder');
  await page.getByRole('combobox', { name: '附件文件夹路径', exact: true }).fill('assets');
  await expect(page.getByRole('button', { name: '保存默认位置' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => (await (await fetch('/api/settings')).json()).vault.newFileFolder)).toBe('Inbox/Nested');
  await expect.poll(() => page.evaluate(async () => (await (await fetch('/api/settings')).json()).vault.attachmentDir)).toBe('assets');
  await expect(page.getByText('已保存默认位置')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('default-locations.png') });
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.evaluate(async () => { const name = '/src/lib/store.ts'; const { useStore } = await import(name); useStore.getState().setSettings(true); });
  await expect(page.getByRole('combobox', { name: '新建文件的默认位置', exact: true })).toHaveValue('folder');
  await expect(page.getByRole('combobox', { name: '新建文件夹路径', exact: true })).toHaveValue('Inbox/Nested');
  await expect(agentFolder).toHaveValue('06 Agents');
  await page.getByRole('button', { name: '外观', exact: true }).click();
  await page.getByRole('button', { name: '文件与链接', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '新建文件夹路径', exact: true })).toHaveValue('Inbox/Nested');
  await page.getByRole('button', { name: '关闭设置' }).click();
  const created = await page.evaluate(async () => {
    const name = '/src/lib/store.ts'; const { useStore } = await import(name);
    await useStore.getState().newNote(); const first = useStore.getState().panes.main.path;
    await useStore.getState().newNote(); const second = useStore.getState().panes.main.path;
    await useStore.getState().newNote('Notes');
    return [first, second, useStore.getState().panes.main.path];
  });
  expect(created).toEqual(['Inbox/Nested/新建笔记.md', 'Inbox/Nested/新建笔记 1.md', 'Notes/新建笔记.md']);
  for (const file of created) expect(await fs.stat(path.join(vault, file!)).then(stat => stat.isFile())).toBe(true);
  await page.reload();
  const preferences = await page.evaluate(async () => (await (await fetch('/api/settings')).json()).vault);
  expect(preferences).toMatchObject({ newFileLocation: 'folder', newFileFolder: 'Inbox/Nested', agentFolder: '06 Agents', attachmentLocation: 'subfolder', attachmentDir: 'assets' });
  const conversations = await page.evaluate(async () => {
    const name = '/src/lib/store.ts'; const { useStore } = await import(name);
    const create = async (dir?: string) => {
      await useStore.getState().newNote(dir, undefined, 'agent');
      return useStore.getState().panes.main.path;
    };
    return [await create(), await create(), await create('Notes')];
  });
  expect(conversations).toEqual(['06 Agents/新建对话.md', '06 Agents/新建对话 1.md', 'Notes/新建对话.md']);
  await page.evaluate(async () => {
    const apiPath = '/src/lib/api.ts', storePath = '/src/lib/store.ts';
    const { api } = await import(apiPath), { useStore } = await import(storePath);
    await api.putSettings({ vault: { newFileLocation: 'current' } });
    await useStore.getState().openFile('Notes/original.md'); await useStore.getState().newNote();
  });
  await expect(page.locator('.main-pane [data-document-id]')).toHaveAttribute('data-document-id', 'Notes/新建笔记 1.md');
  await page.evaluate(async () => {
    const name = '/src/lib/store.ts'; const { useStore } = await import(name);
    await useStore.getState().openFile('Notes'); await useStore.getState().newNote();
  });
  await expect(page.locator('.main-pane [data-document-id]')).toHaveAttribute('data-document-id', 'Notes/新建笔记 2.md');
  await page.evaluate(async () => {
    const name = '/src/lib/store.ts'; const { useStore } = await import(name);
    await useStore.getState().openWikilink('Linked note', 'Notes/original.md');
  });
  await expect(page.locator('.main-pane [data-document-id]')).toHaveAttribute('data-document-id', 'Notes/Linked note.md');
  await page.evaluate(async () => {
    const name = '/src/lib/store.ts'; const { useStore } = await import(name);
    await useStore.getState().openHomepage(); await useStore.getState().newNote();
  });
  await expect(page.locator('.main-pane [data-document-id]')).toHaveAttribute('data-document-id', '新建笔记.md');
});

test('attachment destinations use note context, existing case and explicit overrides', async ({ page }) => {
  await fs.mkdir(path.join(vault, 'Attachments'));
  const paths = await page.evaluate(async () => {
    const name = '/src/lib/api.ts'; const { api } = await import(name);
    const upload = async (filename: string, dir?: string) => (await api.upload(new File(['payload'], filename), dir, 'Notes/original.md')).path;
    const paths = [await upload('default.txt')];
    for (const attachmentLocation of ['root', 'current', 'subfolder', 'folder']) {
      await api.putSettings({ vault: { attachmentLocation, attachmentDir: 'assets' } });
      paths.push(await upload(attachmentLocation + '.txt'));
    }
    paths.push(await upload('explicit.txt', 'Chosen'));
    return paths;
  });
  expect(paths).toEqual(['Attachments/default.txt', 'root.txt', 'Notes/current.txt', 'Notes/assets/subfolder.txt', 'assets/folder.txt', 'Chosen/explicit.txt']);
  for (const file of paths) expect(await fs.readFile(path.join(vault, file), 'utf8')).toBe('payload');
  const invalid = await page.evaluate(async () => {
    const name = '/src/lib/api.ts'; const { api } = await import(name);
    try { await api.putSettings({ vault: { attachmentDir: '../outside' } }); return false; } catch { return true; }
  });
  expect(invalid).toBe(true);
});

test('inline title renames in all modes and preserves draft and undo history', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const title = () => page.getByRole('textbox', { name: '笔记标题', exact: true });
  // This fixture starts with a matching H1: the editable filename must remain visible.
  await expect(title()).toHaveText('original');
  const editor = page.locator('.main-pane .cm-content');
  await editor.click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' draft');
  await title().fill('renamed'); await title().press('Enter');
  await expect(page.locator('.main-pane [data-document-id]')).toHaveAttribute('data-document-id', 'Notes/renamed.md');
  await expect(editor).toContainText('draft');
  await editor.click(); await page.keyboard.press('Control+z');
  await expect(editor).not.toContainText('draft');
  expect(await fs.readFile(path.join(vault, 'Notes/renamed.md'), 'utf8')).toContain('# original');
  expect(await fs.access(path.join(vault, 'Notes/original.md')).then(() => true, () => false)).toBe(false);
  for (const mode of ['reading', 'source', 'live']) {
    await page.evaluate(async mode => { const name = '/src/lib/store.ts'; const { useStore } = await import(name); useStore.getState().setViewMode(mode); }, mode);
    await title().fill(mode); await title().press('Enter');
    await expect(title()).toHaveText(mode);
    await expect(page.locator('.main-pane [data-document-id]')).toHaveAttribute('data-document-id', `Notes/${mode}.md`);
  }
  await title().fill('canceled'); await title().press('Escape'); await expect(title()).toHaveText('live');
  await title().fill('taken'); await title().press('Enter'); await expect(title()).toHaveText('live');
  expect(await fs.readFile(path.join(vault, 'Notes/taken.md'), 'utf8')).toBe('existing target');
  await title().fill('bad/name'); await title().press('Enter'); await expect(title()).toHaveText('live');
  await title().fill(''); await title().press('Enter'); await expect(title()).toHaveText('live');
  // Native restarts restore the flushed workspace; there is no note URL to reload.
  await page.evaluate(async () => { const name = '/src/lib/store.ts'; const { flushWorkspaceState } = await import(name); await flushWorkspaceState(); });
  await page.reload(); await expect(title()).toHaveText('live');
  await title().focus(); await page.screenshot({ path: test.info().outputPath('inline-title.png') });
  expect(errors).toEqual([]);
});

test('pasted images retain every attachment and leave the other split unchanged', async ({ page }) => {
  await page.evaluate(async () => {
    const apiPath = '/src/lib/api.ts', storePath = '/src/lib/store.ts';
    const { api } = await import(apiPath), { useStore } = await import(storePath);
    await api.putSettings({ vault: { attachmentLocation: 'subfolder', attachmentDir: 'assets' } });
    await useStore.getState().openToSide('Notes/taken.md', 'right');
  });
  await expect(page.locator('.split-pane .cm-content')).toContainText('existing target');
  await page.locator('.main-pane .cm-content').evaluate(element => {
    const data = new DataTransfer();
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII='), character => character.charCodeAt(0));
    data.items.add(new File([png], 'first.png', { type: 'image/png' }));
    data.items.add(new File([png], 'second.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => fs.readFile(path.join(vault, 'Notes/original.md'), 'utf8')).toContain('Notes/assets/second.png');
  // Raw clipboard bitmaps all arrive as image.png; neither paste may replace the other.
  for (let round = 0; round < 2; round++) await page.locator('.main-pane .cm-content').evaluate(element => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from([137, 80, 78, 71])], 'image.png', { type: 'image/png' }));
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => (await fs.readdir(path.join(vault, 'Notes/assets'))).filter(name => name.startsWith('Pasted image ')).length).toBe(2);
  await expect.poll(() => fs.readFile(path.join(vault, 'Notes/original.md'), 'utf8')).toContain('Notes/assets/second.png');
  const text = await fs.readFile(path.join(vault, 'Notes/original.md'), 'utf8');
  expect(text).toContain('Notes/assets/first.png'); expect(text).toContain('正文保持不变');
  expect(await fs.readFile(path.join(vault, 'Notes/taken.md'), 'utf8')).toBe('existing target');
  for (const file of ['first.png', 'second.png']) expect((await fs.stat(path.join(vault, 'Notes/assets', file))).size).toBeGreaterThan(0);
});

test('a delayed image upload stays at its original caret while typing and split focus change', async ({ page }) => {
  const source = 'start\nmiddle\ntail\n';
  await page.evaluate(async source => {
    const documentsPath = '/src/lib/documents.ts', storePath = '/src/lib/store.ts';
    const { documents } = await import(documentsPath), { useStore } = await import(storePath);
    documents.get('Notes/original.md')!.setText(source);
    await useStore.getState().openToSide('Notes/taken.md', 'right');
  }, source);
  await expect(page.locator('.main-pane .cm-content')).toContainText('middle');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let uploading = false;
  await page.route('**/api/files/upload', async route => {
    uploading = true;
    await gate;
    await route.fallback();
  });
  try {
    await page.locator('.main-pane .cm-content').evaluate(async element => {
      const { EditorView } = await import('/node_modules/.vite/deps/@codemirror_view.js');
      const view = EditorView.findFromDOM(element)!;
      view.dispatch({ selection: { anchor: 6 } }); view.focus();
      const data = new DataTransfer();
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII='), character => character.charCodeAt(0));
      data.items.add(new File([png], 'anchored.png', { type: 'image/png' }));
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => uploading).toBe(true);
    await page.locator('.main-pane .cm-content').evaluate(async element => {
      const { EditorView } = await import('/node_modules/.vite/deps/@codemirror_view.js');
      const view = EditorView.findFromDOM(element)!;
      view.dispatch({ changes: { from: 0, insert: 'typed ' }, selection: { anchor: view.state.doc.length + 6 } });
    });
    await page.locator('.split-pane .cm-content').click();
    release();
    await expect.poll(() => fs.readFile(path.join(vault, 'Notes/original.md'), 'utf8'))
      .toBe('typed start\n![[attachments/anchored.png]]\nmiddle\ntail\n');
    expect(await fs.readFile(path.join(vault, 'Notes/taken.md'), 'utf8')).toBe('existing target');
    await page.locator('.main-pane .cm-content').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(() => fs.readFile(path.join(vault, 'Notes/original.md'), 'utf8')).toBe('typed ' + source);
  } finally { release(); }
});

test('empty chats stay in memory, release names on close and never enter restored layouts', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { useStore, flushWorkspaceState } = await import('/src/lib/store.ts');
    const { api } = await import('/src/lib/api.ts');
    const { documents } = await import('/src/lib/documents.ts');
    const { conversation } = await import('/src/lib/agentConversation.ts');
    const get = useStore.getState;
    const create = async () => {
      await get().newNote('Notes', 'main', 'agent');
      return get().panes.main.path;
    };
    const first = await create(), second = await create();
    const initial = documents.get(first);
    conversation(initial).setEffort('high');
    conversation(documents.get(second)).update({ draft: '保留草稿' });
    await get().closeTab(first);
    await get().closeTab(second);
    await get().openFloatingAgent({ dir: 'Notes' });
    const win = get().floatingWindows[0];
    const third = await create();
    await flushWorkspaceState();
    const saved = await api.getUiState();
    await get().closeFloatingWindow(win.id);
    await get().closeTab(third);
    await get().openFile(second);
    return { paths: [first, second, win.path, third], saved, draft: conversation(documents.get(second)).snapshot().draft,
      released: !documents.get(first) && !documents.get(third), recent: get().recent };
  });
  expect(result.paths).toEqual(['Notes/新建对话.md', 'Notes/新建对话 1.md', 'Notes/新建对话.md', 'Notes/新建对话 2.md']);
  expect(result.released).toBe(true);
  expect(result.draft).toBe('保留草稿');
  expect(result.recent).not.toContain('Notes/新建对话.md');
  expect(JSON.stringify(result.saved)).not.toContain('新建对话');
  expect(result.saved.activePath).toBe('Notes/original.md');
  expect((await fs.readdir(path.join(vault, 'Notes'))).filter(name => name.startsWith('新建对话'))).toEqual([]);
});

test('first save creates the question atomically, keeps the ID and supports subsequent saves', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { useStore, flushWorkspaceState } = await import('/src/lib/store.ts');
    const { documents } = await import('/src/lib/documents.ts');
    const { api } = await import('/src/lib/api.ts');
    await useStore.getState().newNote('Notes', 'main', 'agent');
    const doc = documents.get('Notes/新建对话.md');
    const header = doc.snapshot.raw;
    doc.setText(header + '第一条问题');
    await Promise.all([doc.save(), doc.save()]);
    const first = await api.read(doc.id);
    doc.setText(doc.snapshot.text + '追加');
    await doc.save();
    await flushWorkspaceState();
    return { header, first: first.content, saved: await api.getUiState(), temporary: documents.isTemporary(doc.id) };
  });
  expect(result.temporary).toBe(false);
  expect(result.first).toBe(result.header + '第一条问题');
  expect(result.saved.activePath).toBe('Notes/新建对话.md');
  expect(await fs.readFile(path.join(vault,'Notes/新建对话.md'),'utf8')).toBe(result.first + '追加');
});

test('a split with only one saved page can exit without restoring a temporary half', async ({ page }) => {
  const layout = await page.evaluate(async () => {
    const { useStore, saveWorkspaceBeforeExit } = await import('/src/lib/store.ts');
    const { api } = await import('/src/lib/api.ts');
    await useStore.getState().splitWithHomepage();
    await useStore.getState().newNote('Notes', 'split', 'agent');
    const split = useStore.getState().panes.split.path;
    await saveWorkspaceBeforeExit();
    return { split, saved: await api.getUiState() };
  });
  expect(layout.split).toBe('Notes/新建对话.md');
  expect(layout.saved.activePath).toBe('Notes/original.md');
  expect(JSON.stringify(layout.saved)).not.toContain('新建对话');
});

test('a synchronized file cannot replace an in-memory chat or be overwritten by it', async ({ page }) => {
  const file = 'Notes/新建对话.md';
  await page.evaluate(async () => {
    const { useStore } = await import('/src/lib/store.ts');
    await useStore.getState().newNote('Notes', 'main', 'agent');
  });
  await fs.writeFile(path.join(vault,file), '外部文件');
  const status = await page.evaluate(async path => {
    const { useStore } = await import('/src/lib/store.ts');
    const { documents } = await import('/src/lib/documents.ts');
    const doc = await documents.refresh(path);
    doc.setText(doc.snapshot.text + '问题内容');
    const failed = await doc.save().then(() => 0, error => error.status);
    await useStore.getState().renamePath(path, 'Notes/保留对话.md');
    return failed;
  }, file);
  expect(status).toBe(409);
  expect(await fs.readFile(path.join(vault,file),'utf8')).toBe('外部文件');
  expect(await fs.readFile(path.join(vault,'Notes/保留对话.md'),'utf8')).toMatch(/shale-page: agent[\s\S]+问题内容/);
});

test('default names distinguish boards and folders, with numbered collisions', async ({ page }) => {
  await page.evaluate(async () => {
    const { useStore } = await import('/src/lib/store.ts');
    const get = useStore.getState;
    await get().newFolder('Notes');
    get().setRenamingPath(null);
    await get().newFolder('Notes');
    get().setRenamingPath(null);
    await get().newNote('Notes', 'main', 'board');
    await get().newNote('Notes', 'main', 'board');
  });
  expect(await fs.readdir(path.join(vault, 'Notes'))).toEqual(expect.arrayContaining([
    '新建文件夹', '新建文件夹 1', '新建白板.board', '新建白板 1.board',
  ]));
});

test('streaming answers render closed HTML in place and keep colon text unstyled', async ({ page }) => {
  await page.evaluate(async () => {
    const { useStore } = await import('/src/lib/store.ts');
    await useStore.getState().newNote('Notes', 'main', 'agent');
  });
  const update = (partial: string, pending = 'request') => page.evaluate(async ({ partial, pending }) => {
    const { documents } = await import('/src/lib/documents.ts');
    const { conversation } = await import('/src/lib/agentConversation.ts');
    conversation(documents.get('Notes/新建对话.md')).update({ liveId: 'test', pending, partial });
  }, { partial, pending });
  const prefix = '正文 :xx: 结束\n\n```html\n<input value="ready">';
  await update(prefix);
  const live = page.locator('.agent-turn-live .agent-md');
  const line = live.locator('.cm-line').filter({ hasText: ':xx:' });
  await expect(line).toBeVisible();
  await expect(live.locator('iframe')).toHaveCount(0);
  await update(prefix + '\n```');
  const outer = live.locator('iframe.html-attachment-frame');
  await expect(outer).toHaveAttribute('sandbox', 'allow-scripts');
  const input = live.frameLocator('iframe.html-attachment-frame').frameLocator('iframe.agent-html-content').locator('input');
  await input.fill('42');
  await expect(input).toHaveValue('42');
  await update(prefix + '\n```\n\n后文');
  await expect(live).toContainText('后文');
  await expect(input).toHaveValue('42');
  await update(prefix + '\n```\n\n后文', '');
  await expect(page.locator('.agent-turn-live.is-partial iframe.html-attachment-frame')).toHaveCount(1);
  expect(await line.evaluate(el => Array.from(el.querySelectorAll('span')).filter(span => span.textContent?.includes(':xx:'))
    .every(span => getComputedStyle(span).color === getComputedStyle(el).color))).toBe(true);
});

test('new chats never reuse existing files and concurrent floats reserve distinct names', async ({ page }) => {
  const body = ['---', 'shale-page: agent', 'agent-format: 3', 'agent-id: ' + crypto.randomUUID(),
    'agent-default-effort: ""', '---', ''].join('\n');
  const custom = path.join(vault, 'Notes/新建对话.md');
  await fs.writeFile(custom, body + '手写备注');
  await fs.writeFile(path.join(vault, 'Notes/新建对话 1.md'), body.replace(/agent-id: .*/, 'agent-id: ' + crypto.randomUUID()));
  const paths = await page.evaluate(async () => {
    const { useStore } = await import('/src/lib/store.ts');
    await useStore.getState().loadTree();
    const create = () => useStore.getState().openFloatingAgent({ dir: 'Notes' });
    await Promise.all([create(), create()]);
    return useStore.getState().floatingWindows.map((win: { path: string }) => win.path).sort();
  });
  expect(paths).toEqual(['Notes/新建对话 2.md', 'Notes/新建对话 3.md']);
  for (const name of paths) await expect(fs.stat(path.join(vault, name))).rejects.toMatchObject({code:'ENOENT'});
  expect(await fs.readFile(custom, 'utf8')).toBe(body + '手写备注');
});
