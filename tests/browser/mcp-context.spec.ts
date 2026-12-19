import { test as base, expect } from './test';
import { clickChoiceGap, expectPeerChoices } from './review-choice';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';

const source = '\uFEFF# Context\r\n\r\nAlpha selected 😀 text.\r\n\r\nAlpha selected 😀 text.\r\n\r\nTail sentinel.\r\n';
const test = base.extend<{ backend: { url: string; vault: string } }>({
  expectedErrors: async ({}, use) => { await use([]); },
  backend: async ({ page }, use) => {
    const parent = path.join(os.tmpdir(), '.agents'); await fs.mkdir(parent, { recursive: true });
    const directory = await fs.mkdtemp(path.join(parent, 'mcp-context-browser-'));
    const vault = path.join(directory, 'vault'), data = path.join(directory, 'data');
    await fs.mkdir(vault); await fs.mkdir(data); await fs.writeFile(path.join(vault, 'context.md'), source);
    await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({ tabs: [{ path: 'context.md', title: 'context.md' }], activePath: 'context.md' }));
    const child = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], { cwd: process.cwd(), windowsHide: true,
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: data, VAULT_PATH: vault, ALLOWED_ROOTS: directory,
        SHALE_INITIAL_VAULT: '', NODE_ENV: 'development' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let logs = ''; child.stdout!.on('data', chunk => { logs += chunk; }); child.stderr!.on('data', chunk => { logs += chunk; });
    try {
      const endpoint = path.join(data, 'operations-endpoint.json');
      await expect.poll(async () => {
        if (child.exitCode !== null) throw new Error(logs);
        return fs.readFile(endpoint, 'utf8').then(text => JSON.parse(text).url, () => '');
      }, { timeout: 20000 }).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      await use({ url: JSON.parse(await fs.readFile(endpoint, 'utf8')).url, vault });
    } finally {
      await page.close();
      if (child.exitCode === null) { const closed = new Promise(resolve => child.once('close', resolve)); child.kill(); await closed; }
      if (!path.resolve(directory).startsWith(path.join(parent, 'mcp-context-browser-'))) throw new Error('Invalid fixture path');
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  },
});

test.beforeEach(async ({ page, backend }) => {
  test.setTimeout(60000);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    try {
      await route.fulfill({ response: await route.fetch({ url: backend.url + url.pathname + url.search }) });
    } catch (error) {
      if (!page.isClosed() && route.request().failure()?.errorText !== 'net::ERR_ABORTED') throw error;
    }
  });
  let clientReady = false;
  await page.routeWebSocket(url => url.searchParams.has('token'), socket => socket.send(JSON.stringify({ type: 'connected' })));
  await page.routeWebSocket('**/ws', socket => {
    const upstream = new WebSocket(backend.url.replace('http:', 'ws:') + '/ws');
    const pending: string[] = [];
    socket.onMessage(message => {
      const text = typeof message === 'string' ? message : message.toString('utf8');
      if (upstream.readyState === WebSocket.OPEN) upstream.send(text);
      else pending.push(text);
    });
    upstream.addEventListener('open', () => {
      for (const text of pending.splice(0)) upstream.send(text);
    });
    upstream.addEventListener('message', event => {
      const text = String(event.data);
      socket.send(text);
      try {
        if (JSON.parse(text).type === 'operations-client') clientReady = true;
      } catch {}
    });
    socket.onClose(() => upstream.close());
  });
  await page.goto('/');
  await expect(page.locator('.main-pane .cm-content')).toContainText('Tail sentinel.');
  await expect.poll(() => clientReady).toBe(true);
  await page.getByRole('button', { name: 'MCP', exact: true }).click();
});

test('native workspace omits webpage commands, settings and application URL actions', async ({ page }) => {
  await page.locator('.tab-bar .tab').first().click({ button: 'right' });
  await expect(page.getByText('在新窗口中打开', { exact: true })).toHaveCount(0);
  await expect(page.getByText('复制 URL 路径', { exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const storePath = '/src/lib/store.ts';
    (await import(storePath)).useStore.getState().setSettings(true);
  });
  await expect(page.getByRole('button', { name: '内置浏览器脚本', exact: true })).toHaveCount(0);
  const commands = await page.evaluate(async () => {
    const path = '/src/lib/plugins.ts';
    return (await import(path)).sharedApp.commands.listCommands().map((command: any) => command.id);
  });
  expect(commands.filter((id: string) => /webviewer|userscripts/.test(id))).toEqual([]);
  expect(new URL(page.url()).pathname).toBe('/');
});

test('an open clean document refreshes native sync only after the workspace lease releases', async ({ page, backend }) => {
  // The fixture opens the MCP panel. Commit that layout before sync holds the workspace lease.
  const storePath = '/src/lib/store.ts';
  await page.evaluate(async path => { await (await import(path)).flushWorkspaceState(); }, storePath);
  const token = 'fixture-only-browser-sync-token-0123456789';
  const load = new Function('url', 'return import(url)') as (url: string) => Promise<typeof import('../../sync-server/server.mjs')>;
  const { createSyncServer } = await load(pathToFileURL(path.resolve('sync-server/server.mjs')).href);
  const hub = await createSyncServer({ root: path.join(path.dirname(backend.vault), 'sync-hub'), token });
  try {
    await new Promise<void>(resolve => hub.server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${(hub.server.address() as AddressInfo).port}/shale-sync/v1/`;
    const remote = async (resource: string, method = 'GET', body?: string) => {
      const response = await fetch(endpoint + resource, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body } : {}) });
      expect(response.ok).toBe(true); return response.json() as Promise<any>;
    };
    const manifest = await remote('manifest');
    const update = async (text: string, expectedVersion: number) => {
      const hash = createHash('sha256').update(text).digest('hex');
      await remote(`blobs/${hash}`, 'PUT', text);
      await remote('commit', 'POST', JSON.stringify({ workspaceId: manifest.workspaceId, deviceId: randomUUID(), operationId: randomUUID(),
        changes: [{ path: 'context.md', hash, expectedVersion }] }));
    };
    await update(source, 0);
    const identity = await (await page.request.get(backend.url + '/api/vault-identity')).json();
    const headers = { 'X-Vault-Identity': identity.vault };
    expect((await page.request.put(backend.url + '/api/file-sync', { headers, data: { enabled: true, endpoints: [endpoint], token, intervalSec: 3600 } })).ok()).toBe(true);
    await expect.poll(async () => (await (await page.request.post(backend.url + '/api/file-sync/run', { headers, data: {} })).json()).phase).toBe('idle');
    const changed = '\uFEFF# Context\r\n\r\nRemote synchronized text.\r\n\r\nTail sentinel.\r\n';
    await update(changed, 1);
    expect((await (await page.request.post(backend.url + '/api/file-sync/run', { headers, data: {} })).json()).phase).toBe('idle');
    expect(await fs.readFile(path.join(backend.vault, 'context.md'), 'utf8')).toBe(changed);
    await expect(page.locator('.main-pane .cm-content')).toContainText('Remote synchronized text.');
    await expect(page.locator('body')).not.toHaveAttribute('inert');
  } finally { await hub.close(); }
});

test('shortcut and context menu capture exact source coordinates, pinning and one-shot delivery', async ({ page, backend }) => {
  await page.locator('.main-pane .cm-content').click();
  await page.evaluate(async () => {
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    const view = getActiveEditor()!, from = view.state.doc.toString().indexOf('selected');
    view.dispatch({ selection: { anchor: from, head: from + 'selected 😀'.length } }); view.focus();
  });
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Shift+M`);
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
  const selected = await page.evaluate(async () => {
    const { request } = await import('/src/lib/api.ts'); return request('/api/operations/context');
  });
  expect(selected.items[0]).toMatchObject({ kind: 'selection', path: 'context.md', selections: [
    { kind: 'source', text: 'selected 😀', from: { line: 3, ch: 6 }, to: { line: 3, ch: 17 } },
  ] });
  await page.locator('.mcp-context-snippet').click();
  expect(await page.evaluate(async () => {
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    const view = getActiveEditor()!, range = view.state.selection.main;
    return { text: view.state.sliceDoc(range.from, range.to), line: view.state.doc.lineAt(range.from).number };
  })).toEqual({ text: 'selected 😀', line: 3 });
  await page.getByRole('button', { name: '固定保留' }).click();
  const read = () => page.evaluate(async () => {
    const { request } = await import('/src/lib/api.ts');
    return request('/api/operations/call', { method: 'POST', body: JSON.stringify({ name: 'shale_get_context', arguments: {} }) });
  });
  expect((await read()).queued_context[0].pinned).toBe(true);
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
  await page.getByRole('button', { name: '取消固定' }).click();
  expect((await read()).queued_context).toHaveLength(1);
  await expect(page.locator('.mcp-context-item')).toHaveCount(0);
  await page.locator('.main-pane .cm-content').click();
  await page.locator('.main-pane .cm-content').click({ button: 'right' });
  await page.getByText('添加当前页面到 MCP 上下文', { exact: true }).click();
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
  const queued = await read();
  expect(queued.queued_context[0].kind).toBe('page');
  expect(queued).not.toHaveProperty('nearby_text');
  expect(queued.queued_context[0]).not.toHaveProperty('selections');
  await expect(page.locator('.mcp-context-item')).toHaveCount(0);
  expect(await fs.readFile(path.join(backend.vault, 'context.md'), 'utf8')).toBe(source);
  await page.screenshot({ path: test.info().outputPath('mcp-panel.png') });
});

test('path-only context, manual removal, oversize selection rejection and reload persistence', async ({ page }) => {
  await page.locator('.main-pane .cm-content').click();
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+Shift+M`);
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
  await page.getByRole('button', { name: '移除上下文' }).click();
  await expect(page.locator('.mcp-context-item')).toHaveCount(0);
  const result = await page.evaluate(async () => {
    const { captureMcpContextTarget, queueMcpContext, mcpContextSnapshot } = await import('/src/lib/review/client.ts');
    const target = captureMcpContextTarget();
    await queueMcpContext({ ...target, error: '选区过大' });
    return mcpContextSnapshot();
  });
  expect(result.items).toHaveLength(0); expect(result.error).toContain('选区过大');
  await page.getByRole('button', { name: '添加选中内容或当前页面' }).click();
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.main-pane .cm-content')).toContainText('Tail sentinel.');
  await page.getByRole('button', { name: 'MCP', exact: true }).click();
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
});

test('reading selection survives panel focus without fabricated source coordinates', async ({ page }) => {
  await page.locator('.main-pane .cm-content').click();
  await page.evaluate(async () => {
    const { setActiveEditorMode } = await import('/src/lib/activeEditor.ts');
    setActiveEditorMode('reading');
  });
  await expect.poll(() => page.evaluate(async () => {
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    return getActiveEditor()?.state.readOnly;
  })).toBe(true);
  await page.evaluate(() => {
    const content = document.querySelector('.main-pane .cm-content')!;
    const nodes = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = nodes.nextNode())) {
      const start = node.textContent!.indexOf('selected 😀');
      if (start < 0) continue;
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + 'selected 😀'.length);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range); return;
    }
    throw new Error('Reading text not found');
  });
  await expect.poll(() => page.evaluate(async () => {
    const { captureMcpContextTarget } = await import('/src/lib/review/client.ts');
    return captureMcpContextTarget().selections;
  })).toEqual([{ kind: 'rendered', text: 'selected 😀' }]);
  await page.getByRole('button', { name: '添加选中内容或当前页面' }).click();
  await expect(page.locator('.mcp-context-item')).toHaveCount(1);
  const queued = await page.evaluate(async () => {
    const { request } = await import('/src/lib/api.ts'); return request('/api/operations/context');
  });
  expect(queued.items[0].revision).toBeTruthy();
  expect(queued.items[0].selections).toEqual([{ kind: 'rendered', text: 'selected 😀' }]);
  await page.screenshot({ path: test.info().outputPath('mcp-reading-context.png') });
});

test('desktop controls defer automatic connection to the host, serialize actions and expose failures for retry', async ({ page }) => {
  await page.addInitScript(() => {
    const host = window as any;
    host.mcpCalls = [];
    const state = { enabled: true, available: true, tunnelId: 'tunnel_fixture123', hasKey: true, connected: false, clientConfig: '{}' };
    host.shaleDesktop = {
      platform: 'win32', nativePlugins: false, isDesktop: true,
      onBeforeClose: () => () => {}, openVaultPath: async () => {},
      mcp: { subscribe: () => () => {}, inspect: async () => state, copyConfig: async () => {}, configure: async () => state,
        connect: () => {
          host.mcpCalls.push('Connect');
          return new Promise(resolve => { host.finishMcp = (ok: boolean) => resolve({ ...state, ok, output: ok ? 'fixture ready' : 'fixture offline' }); });
        } },
    };
  });
  await page.reload();
  await page.getByRole('button', { name: 'MCP', exact: true }).click();
  const launcher = page.getByRole('group', { name: 'MCP 连接', exact: true });
  await expect(launcher.getByRole('button', { name: '连接', exact: true })).toBeEnabled();
  await expect(launcher.getByRole('button', { name: /启动 MCP|重新连接|检查状态/ })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).mcpCalls)).toEqual([]);
  await launcher.getByRole('button', { name: '连接', exact: true }).click();
  await expect(launcher.getByRole('button', { name: '连接', exact: true })).toBeDisabled();
  await expect(launcher.getByRole('button', { name: '选择项目', exact: true })).toHaveCount(0);
  await expect(launcher.getByRole('button', { name: '连接设置', exact: true })).toBeDisabled();
  await page.evaluate(() => (window as any).finishMcp(true));
  // Success folds the connection section; its head keeps the state.
  await expect(launcher.locator('.section-head')).toContainText('已连接');
  await expect(launcher.locator('.mcp-launcher')).toHaveCount(0);
  await launcher.locator('.section-head').click();
  await launcher.getByRole('button', { name: '重新连接', exact: true }).click();
  await page.evaluate(() => (window as any).finishMcp(false));
  await expect(launcher.locator('.section-head')).toContainText('连接失败');
  await launcher.getByText('查看详情', { exact: true }).click();
  await expect(launcher.locator('details')).toHaveAttribute('open', '');
  await expect(launcher.locator('pre')).toHaveText('fixture offline');
  await expect(launcher.locator('pre')).toBeVisible();
  await launcher.getByRole('button', { name: '连接', exact: true }).click();
  await page.evaluate(() => (window as any).finishMcp(true));
  await expect(launcher.locator('.section-head')).toContainText('已连接');
  expect(await page.evaluate(() => (window as any).mcpCalls)).toEqual(['Connect', 'Connect', 'Connect']);
  await page.screenshot({ path: test.info().outputPath('mcp-native-controls.png') });
});

test('built-in MCP works without a project directory and stores only explicit connection settings', async ({ page }) => {
  await page.addInitScript(() => {
    const host = window as any;
    const state = { enabled: true, available: true, tunnelId: '', hasKey: false, connected: false, clientConfig: '{}' };
    host.savedMcp = null; host.copiedMcp = false;
    host.shaleDesktop = { platform: 'darwin',
      onBeforeClose: () => () => {},
      mcp: { subscribe: () => () => {}, inspect: async () => state,
        configure: async (input: unknown) => { host.savedMcp = input; return { ...state, tunnelId: 'tunnel_fixture123', hasKey: true }; },
        copyConfig: async () => { host.copiedMcp = true; },
        connect: async () => { throw new Error('ECONNREFUSED'); } } };
  });
  await page.reload();
  await page.getByRole('button', { name: 'MCP', exact: true }).click();
  const launcher = page.getByRole('group', { name: 'MCP 连接', exact: true });
  await expect(launcher.getByRole('button', { name: '连接', exact: true })).toBeEnabled();
  await expect(launcher.getByRole('button', { name: '选择项目', exact: true })).toHaveCount(0);
  await expect(launcher).not.toContainText('项目目录');
  await launcher.getByRole('button', { name: '连接设置', exact: true }).click();
  await launcher.getByRole('textbox', { name: '隧道 ID', exact: true }).fill('tunnel_fixture123');
  await launcher.getByLabel('运行密钥').fill('fixture-secret');
  await launcher.getByRole('button', { name: '保存', exact: true }).click();
  expect(await page.evaluate(() => (window as any).savedMcp)).toEqual({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  await launcher.getByRole('button', { name: '复制配置', exact: true }).click();
  expect(await page.evaluate(() => (window as any).copiedMcp)).toBe(true);
  await launcher.getByRole('button', { name: '连接', exact: true }).click();
  await expect(launcher.getByRole('alert')).toHaveText('无法连接到目标服务');
  await expect(launcher.getByRole('button', { name: '连接', exact: true })).toBeEnabled();
});

async function noteTool(url: string, name: string, args: object) {
  const response = await fetch(url + '/mcp', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
  const payload = await response.json() as any;
  if (payload.error || payload.result?.isError) throw new Error(JSON.stringify(payload));
  return payload.result.structuredContent;
}

test('MCP creates a reviewed note with exact bytes, skips templates, then renames the live session', async ({ page, backend }) => {
  const content = '\ufeff# MCP note\r\n\r\n中文 😀\r\n<script>window.unreviewedExecution = true</script>\n';
  await page.evaluate(async () => {
    const { sharedApp } = await import('/src/lib/plugins.ts');
    sharedApp.vault.prepareNewNote = async () => { throw new Error('Unreviewed template must not run'); };
  });
  const proposed = await noteTool(backend.url, 'shale_propose_changes', { request_id: 'create-reviewed', title: '新建测试笔记',
    operations: [{ kind: 'create', path: 'MCP/新笔记.md', content }] });
  expect(proposed.status).toBe('awaiting_user_review');
  await expect(fs.readFile(path.join(backend.vault, 'MCP/新笔记.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  await page.getByRole('button', { name: '标签', exact: true }).click();
  await page.getByRole('button', { name: '待审阅修改 1', exact: true }).click();
  await expect(page.getByRole('button', { name: '待审阅修改 1', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /新建测试笔记.*MCP\/新笔记/ }).click();
  const dialog = page.getByRole('dialog', { name: '笔记操作审阅' });
  await expect(dialog.locator('pre')).toContainText('中文 😀');
  expect(await page.evaluate(() => (window as any).unreviewedExecution)).toBeUndefined();
  await expect(dialog).toHaveCSS('transform', 'none');
  const back = dialog.getByRole('button', { name: '返回列表', exact: true });
  const close = dialog.getByRole('button', { name: '关闭', exact: true });
  for (const theme of ['light', 'dark']) {
    await page.evaluate(async theme => {
      const { api } = await import('/src/lib/api.ts');
      await api.putSettings({ ui: { theme: `shale-${theme}` } });
    }, theme);
    await expect(page.locator('body')).toHaveClass(new RegExp(`theme-${theme}`));
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expectPeerChoices(dialog, ['拒绝', '接受'], width);
      for (const auxiliary of [back, close]) {
        await expect(auxiliary).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await expect(auxiliary).toHaveCSS('border-top-width', '0px');
      }
      await page.screenshot({ animations: 'disabled', path: test.info().outputPath(`mcp-file-review-${theme}-${width}.png`) });
    }
  }
  await clickChoiceGap(dialog);
  await expect(dialog.getByRole('button', { name: '接受', exact: true })).toBeEnabled();
  await expect(fs.readFile(path.join(backend.vault, 'MCP/新笔记.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await dialog.getByRole('button', { name: '接受', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('已接受');
  expect(await fs.readFile(path.join(backend.vault, 'MCP/新笔记.md'), 'utf8')).toBe(content);
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  const current = await noteTool(backend.url, 'shale_read_file', { path: 'MCP/新笔记.md' });
  const renamed = await noteTool(backend.url, 'shale_propose_changes', { request_id: 'rename-reviewed', title: '重命名测试笔记',
    operations: [{ kind: 'rename', path: 'MCP/新笔记.md', to: 'MCP/重命名.md', base_revision: current.revision }] });
  expect(await fs.readFile(path.join(backend.vault, 'MCP/新笔记.md'), 'utf8')).toBe(content);
  // The sidebar list is already in view, so the floating inbox stays hidden.
  await expect(page.getByRole('button', { name: '待审阅修改 1', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /重命名测试笔记.*MCP\/新笔记/ }).click();
  await expect(dialog).toContainText('MCP/新笔记.md → MCP/重命名.md');
  await page.screenshot({ path: test.info().outputPath('mcp-rename-review.png') });
  await dialog.getByRole('button', { name: '接受', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('已接受');
  expect(await fs.readFile(path.join(backend.vault, 'MCP/重命名.md'), 'utf8')).toBe(content);
  await expect(fs.readFile(path.join(backend.vault, 'MCP/新笔记.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await noteTool(backend.url, 'shale_get_change_status', { proposal_id: renamed.proposal_id })).toMatchObject({
    operation: { kind: 'rename', status: 'accepted' }, applied_steps: 1 });
  await dialog.getByRole('button', { name: '关闭', exact: true }).click();
  expect(await page.evaluate(async () => {
    const { useStore } = await import('/src/lib/store.ts');
    const { documents } = await import('/src/lib/documents.ts');
    return { active: useStore.getState().panes.main.path, old: !!documents.get('MCP/新笔记.md'), next: !!documents.get('MCP/重命名.md') };
  })).toEqual({ active: 'MCP/重命名.md', old: false, next: true });
});

test('MCP file review rejects safely and reports a target created after proposal', async ({ page, backend, expectedErrors }) => {
  const proposed = await noteTool(backend.url, 'shale_propose_changes', { request_id: 'reject-created', title: '拒绝新建',
    operations: [{ kind: 'create', path: 'rejected.md', content: 'Never written' }] });
  await page.getByRole('button', { name: /拒绝新建.*rejected.md/ }).click();
  const dialog = page.getByRole('dialog', { name: '笔记操作审阅' });
  await dialog.getByRole('button', { name: '拒绝', exact: true }).click();
  await expect(dialog.getByRole('status')).toHaveText('已拒绝');
  await expect(fs.readFile(path.join(backend.vault, 'rejected.md'))).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await noteTool(backend.url, 'shale_get_change_status', { proposal_id: proposed.proposal_id })).toMatchObject({ operation: { status: 'rejected' } });
  await dialog.getByRole('button', { name: '返回列表', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await noteTool(backend.url, 'shale_propose_changes', { request_id: 'collision-created', title: '冲突新建',
    operations: [{ kind: 'create', path: 'collision.md', content: 'Must not overwrite' }] });
  await fs.writeFile(path.join(backend.vault, 'collision.md'), 'Existing file');
  await page.getByRole('button', { name: /冲突新建.*collision.md/ }).click();
  expectedErrors.push('409');
  await dialog.getByRole('button', { name: '接受', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('目标路径已存在');
  expect(await fs.readFile(path.join(backend.vault, 'collision.md'), 'utf8')).toBe('Existing file');
});

test('MCP rename refuses changed source at local acceptance', async ({ page, backend, expectedErrors }) => {
  const current = await noteTool(backend.url, 'shale_read_file', { path: 'context.md' });
  await noteTool(backend.url, 'shale_propose_changes', { request_id: 'stale-rename', title: '过期重命名',
    operations: [{ kind: 'rename', path: 'context.md', to: 'renamed.md', base_revision: current.revision }] });
  await fs.writeFile(path.join(backend.vault, 'context.md'), source + '\nExternal edit\n');
  await page.getByRole('button', { name: /过期重命名.*context.md/ }).click();
  const dialog = page.getByRole('dialog', { name: '笔记操作审阅' });
  expectedErrors.push('409');
  await dialog.getByRole('button', { name: '接受', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('源笔记已改变');
  expect(await fs.readFile(path.join(backend.vault, 'context.md'), 'utf8')).toBe(source + '\nExternal edit\n');
  await expect(fs.readFile(path.join(backend.vault, 'renamed.md'))).rejects.toMatchObject({ code: 'ENOENT' });
});

test('the open connection panel follows automatic recovery without overwriting edited credentials', async ({ page }) => {
  await page.addInitScript(() => {
    const host = window as any;
    const state = { enabled: true, available: true, tunnelId: 'tunnel_fixture123', hasKey: true, connected: false, clientConfig: '{}' };
    host.shaleDesktop = { platform: 'darwin', onBeforeClose: () => () => {},
      mcp: { inspect: async () => ({ ...state }), subscribe: (notify: () => void) => {
        host.changeConnection = (patch: object) => { Object.assign(state, patch); notify(); };
        return () => { delete host.changeConnection; };
      } } };
  });
  await page.reload();
  await page.getByRole('button', { name: 'MCP', exact: true }).click();
  const panel = page.getByRole('group', { name: 'MCP 连接', exact: true });
  await expect(panel.locator('.section-head')).toContainText('未连接');
  await page.evaluate(() => (window as any).changeConnection({ connected: true }));
  await expect(panel.locator('.section-head')).toContainText('已连接');
  await page.evaluate(() => (window as any).changeConnection({ connected: false, ok: false }));
  await expect(panel.locator('.section-head')).toContainText('连接失败');
  await panel.getByRole('button', { name: '连接设置' }).click();
  const input = panel.getByRole('textbox', { name: '隧道 ID' });
  await input.fill('tunnel_edited123');
  await page.evaluate(() => (window as any).changeConnection({ ok: true, connected: true }));
  await expect(panel.locator('.section-head')).toContainText('已连接');
  await expect(input).toHaveValue('tunnel_edited123');
});

test('Agent shell submits a diff through the current local endpoint without writing the note', async ({ page, backend }) => {
  const { executeTool } = await import('../../desktop/src/agentTools');
  const { toolTemplates } = await import('../../desktop/src/agentToolPrompts');
  const { prepareFolder } = await import('../../desktop/src/agentWorkspace');
  const ctx = { root: await fs.realpath(backend.vault), pageId: randomUUID(), mode: 'full' as const, signal: new AbortController().signal,
    operationsUrl: backend.url + '/api/operations/call', approve: async () => false };
  const work = await prepareFolder(ctx, 'work');
  const instructions = toolTemplates()['Tools/Review.md'].split('\n');
  const curl = instructions.find(line => line.startsWith('curl '))!.split('（')[0];
  const call = async (body: object) => {
    await fs.writeFile(path.join(work, 'request.json'), JSON.stringify(body));
    const result = await executeTool('exec_command', {
      cmd: process.platform === 'win32' ? curl.replace('curl ', 'curl.exe ').replace('$SHALE_', '$env:SHALE_') : curl,
      yield_time_ms: 10000,
    }, ctx) as { exit_code: number; output: string };
    expect(result.exit_code, result.output).toBe(0);
    return JSON.parse(result.output);
  };
  const read = await call({ name: 'shale_read_file', arguments: { path: 'context.md' } });
  expect(read.content).toContain('Alpha selected');
  const proposal = JSON.parse(instructions.find(line => line.startsWith('{"name":"shale_propose_changes"'))!);
  const edit = proposal.arguments.operations[0];
  edit.path = 'context.md';
  edit.base_revision = read.revision;
  edit.edits[0] = { from: { line: 3, ch: 6 }, to: { line: 3, ch: 17 }, expected_text: 'selected 😀', replacement: 'proposed' };
  const result = await call(proposal);
  expect(result.status).toBe('awaiting_user_review');
  expect((await call(proposal)).proposal_id).toBe(result.proposal_id);
  await page.getByRole('button', { name: /修订首行.*context/ }).click();
  await expect(page.locator('.review-hunk-body')).toContainText('Alpha proposed text.');
  await expect(page.locator('.review-hunk-actions').getByRole('button', { name: '接受' })).toBeVisible();
  expect(await fs.readFile(path.join(backend.vault, 'context.md'), 'utf8')).toBe(source);
});

test('Agent retains one-shot excerpts across failed, stopped and reloaded requests and omits them from later history', async ({ page }) => {
  function mockAgent() {
    const host = window as any;
    host.turns = [];
    const off = () => () => {};
    host.shaleDesktop = { onBeforeClose: off, agent: {
      onAccessChange: off, onInteraction: off, onCompacting: off, subscribe: off,
      access: async () => ({ mode: 'vault' }), pageInfo: async () => ({ bookmarks: [] }),
      accounts: async () => [{ id: 'local', enabled: true, label: 'Local', kind: 'compatible' }],
      models: async () => [{ id: 'study', efforts: [] }],
      recovery: async () => '', memorySaved: async () => {}, stop: async () => host.cancel(),
      start: async (turn: any) => {
        if (turn.purpose === 'title') return { answer: 'NONE' };
        host.turns.push(turn.messages);
        if (host.fail) throw Error('模拟失败');
        if (host.hold) return new Promise((_, reject) => { host.cancel = () => reject(Error('停止')); });
        return { answer: '已回答', compressed: 0, usedSkills: [] };
      },
    } };
  }
  await page.addInitScript(mockAgent);
  await page.evaluate(mockAgent);
  await page.locator('.main-pane .cm-content').click();
  await page.evaluate(async () => {
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    const { capturePin } = await import('/src/lib/agentPins.ts');
    const { useStore } = await import('/src/lib/store.ts');
    const view = getActiveEditor()!, from = view.state.doc.toString().indexOf('selected');
    view.dispatch({ selection: { anchor: from, head: from + 'selected 😀'.length } });
    (window as any).fail = true;
    await useStore.getState().newNote(undefined, 'main', { ask: capturePin(view)! });
  });
  const fixed = page.locator('.agent-chip.fixed');
  const card = page.locator('.agent-message.user .agent-reference');
  const send = async (question: string) => {
    await page.locator('.agent-draft .cm-content').click();
    await page.keyboard.insertText(question);
    await page.getByTitle('发送', { exact: true }).click();
  };
  await expect(fixed).toHaveCount(1);
  await send('这段是什么意思？');
  await expect(page.locator('.agent-bottom')).toContainText('模拟失败');
  await expect(fixed).toHaveCount(1);
  await expect(card).toHaveCount(1);
  await page.evaluate(() => { (window as any).fail = false; (window as any).hold = true; });
  await page.getByTitle('从头重试这个问题').click();
  await page.waitForFunction(() => Boolean((window as any).cancel));
  await page.getByTitle('停止生成').click();
  await expect(page.locator('.agent-bottom')).toContainText('已停止');
  await expect(fixed).toHaveCount(1);
  await page.evaluate(async () => (await import('/src/lib/store.ts')).saveWorkspaceBeforeExit());
  await page.reload();
  await expect(fixed).toHaveCount(1);
  await page.getByTitle('从头重试这个问题').click();
  await expect(page.locator('.agent-message.assistant')).toHaveCount(1);
  await expect(fixed).toHaveCount(0);
  await expect(page.locator('.agent-message.user')).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).turns[0][0].text)).toContain('selected 😀');
  await send('下一问');
  await expect(page.locator('.agent-message.assistant')).toHaveCount(2);
  expect(await page.evaluate(() => (window as any).turns[1].map((m: any) => m.text))).toEqual(['这段是什么意思？', '已回答', '下一问']);
  await page.reload();
  await expect(card).toHaveCount(1);
  await expect(fixed).toHaveCount(0);
  await expect(card.locator(':scope > *')).toHaveCount(1);
  await expect(card).not.toContainText('selected 😀');
  await card.getByRole('button').click();
  for (const text of ['context.md', '第 3 行第 7 列至第 3 行第 18 列（不含）', 'selected 😀']) await expect(card).toContainText(text);
  await expect(page.locator('.agent-message.user .agent-md').first()).toHaveText('这段是什么意思？');
  await expect(card).toBeInViewport({ ratio: 0.99 });
  await page.screenshot({ path: test.info().outputPath('agent-sent-reference.png'), animations: 'disabled' });
  await page.locator('.agent-message.assistant').first().hover();
  await page.getByTitle('用当前模型重新回答，保留原回答').first().click();
  await expect(card).toHaveCount(2);
  await expect(page.locator('.agent-message.assistant')).toHaveCount(3);
  await expect(fixed).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).turns[0].at(-1).text)).toContain('selected 😀');
});
