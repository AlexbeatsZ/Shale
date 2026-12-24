import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { _electron as electron, expect } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

assert(process.argv[2], 'Pass the packaged executable');
const executable = await fs.realpath(process.argv[2]);
const resources = process.platform === 'darwin' ? path.resolve(path.dirname(executable), '..', 'Resources') : path.join(path.dirname(executable), 'resources');
const tunnel = path.join(resources, 'mcp-tunnel', process.platform === 'win32' ? 'tunnel-client.exe' : 'tunnel-client');
const tunnelVersion = execFileSync(tunnel, ['-v'], { encoding: 'utf8', windowsHide: true }).trim();
assert.match(tunnelVersion, /0\.0\.19/);
const parent = path.join(os.tmpdir(), '.agents');
await fs.mkdir(parent, { recursive: true });
const fixture = await fs.mkdtemp(path.join(parent, "mcp bundled ' fixture-"));
const profile = path.join(fixture, 'profile'), vault = path.join(fixture, 'vault');
await fs.mkdir(profile); await fs.mkdir(vault);
const original = '# MCP built-in acceptance\n\nDisposable document.\n';
await fs.writeFile(path.join(vault, 'fixture.md'), original);
const config = { vaultPath: vault, trustedPlugins: false, mcpProjectPath: path.join(fixture, 'missing-old-companion') };
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify(config));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const background = process.env.SHALE_TEST_BACKGROUND !== '0' && (process.platform === 'darwin' || process.env.SHALE_TEST_BACKGROUND === '1');
const application = await electron.launch({ executablePath: executable,
  args: [`--user-data-dir=${profile}`, '--use-mock-keychain', ...(background ? ['--shale-test-background'] : [])], cwd: fixture, env, timeout: 120000 });
const errors = [], clients = [];
try {
  const page = await application.firstWindow();
  page.on('pageerror', error => errors.push(String(error)));
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:\d+\//, { timeout: 120000 });
  await page.getByRole('button', { name: 'MCP', exact: true }).click();
  const panel = page.getByRole('group', { name: 'MCP 连接', exact: true });
  await expect(panel.getByRole('button', { name: '连接', exact: true })).toBeEnabled();
  await expect(panel.getByRole('button', { name: '选择项目', exact: true })).toHaveCount(0);
  assert.equal(await page.evaluate(() => window.shaleDesktop.mcp.selectProject), undefined);
  const state = await page.evaluate(() => window.shaleDesktop.mcp.inspect());
  assert.equal(state.available, true);
  const stdioConfig = JSON.parse(state.clientConfig).mcpServers.shale;
  assert.equal(stdioConfig.command, executable);
  assert.deepEqual(stdioConfig.args, [path.join(resources, 'server', 'dist', 'mcp.cjs')]);
  const toolNames = ['shale_find_targets', 'shale_get_change_status', 'shale_get_context', 'shale_list_files', 'shale_propose_changes', 'shale_read_file', 'shale_search',
    'shale_read_pdf_pages', 'shale_render_pdf_pages', 'shale_get_pdf_metadata', 'shale_search_pdf_text', 'shale_list_pdf_images'].sort();
  for (const transport of [
    new StreamableHTTPClientTransport(new URL('/mcp', page.url())),
    new StdioClientTransport({ ...stdioConfig, env: { ...process.env, ...stdioConfig.env, PATH: path.join(fixture, 'no-node-on-path') },
      cwd: fixture, stderr: 'pipe' }),
  ]) {
    const client = new Client({ name: 'bundled-acceptance', version: '1' }); clients.push(client);
    await client.connect(transport);
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), toolNames);
    const result = await client.callTool({ name: 'shale_read_file', arguments: { path: 'fixture.md' } });
    assert(!result.isError, JSON.stringify(result));
    const read = JSON.parse(result.content[0].text);
    assert.equal(read.content, original);
    const proposalResult = await client.callTool({ name: 'shale_propose_changes', arguments: {
      request_id: `builtin-${clients.length}`, title: 'Built-in proposal acceptance',
      operations: [{ kind: 'edit', path: 'fixture.md', base_revision: read.revision,
        edits: [{ from: { line: 3, ch: 0 }, to: { line: 3, ch: 10 }, expected_text: 'Disposable', replacement: 'Reviewed' }] }],
    } });
    assert(!proposalResult.isError, JSON.stringify(proposalResult));
    assert.equal(JSON.parse(proposalResult.content[0].text).status, 'awaiting_user_review');
    assert.equal(await fs.readFile(path.join(vault, 'fixture.md'), 'utf8'), original);
  }
  const toggle = panel.getByRole('checkbox', { name: '启用 MCP' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(panel.locator('.section-head')).toContainText('已关闭');
  await expect(panel.getByRole('button', { name: '连接', exact: true })).toHaveCount(0);
  for (const [route, method] of [['/mcp', 'POST'], ['/api/operations/instructions', 'GET']]) {
    assert.equal((await fetch(new URL(route, page.url()), { method })).status, 403);
  }
  const readTool = { name: 'shale_read_file', arguments: { path: 'fixture.md' } };
  const refused = await clients[1].callTool(readTool);
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /已关闭 MCP/);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const settings = page.locator('.settings-backdrop');
  await settings.getByRole('button', { name: 'MCP', exact: true }).click();
  const preference = settings.getByRole('checkbox', { name: '启用 MCP' });
  await expect(preference).not.toBeChecked();
  if (process.env.MCP_LAUNCHER_OUTPUT) await settings.screenshot({ path: path.join(process.env.MCP_LAUNCHER_OUTPUT, 'mcp-settings.png') });
  await preference.click();
  await expect(preference).toBeChecked();
  await page.getByRole('button', { name: '关闭设置', exact: true }).click();
  await expect(toggle).toBeChecked();
  for (const client of clients) assert.equal((await client.callTool(readTool)).structuredContent.content, original);
  await panel.getByRole('button', { name: '连接', exact: true }).click();
  await expect(panel.locator('.section-head')).toContainText('连接失败', { timeout: 10000 });
  await panel.getByText('查看详情', { exact: true }).click();
  await expect(panel.getByText('请先在连接设置中填写 Tunnel ID 和运行密钥', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: '连接设置', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await panel.getByRole('textbox', { name: '隧道 ID', exact: true }).fill('tunnel_fixture123');
  await panel.getByLabel('运行密钥').fill('fixture-not-a-real-key');
  // Keep automatic connection with the dummy credential within the isolated fixture.
  await application.evaluate(({ session }) => {
    session.defaultSession.resolveProxy = async () => 'PROXY 127.0.0.1:1';
  });
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await expect(panel.getByRole('status')).toHaveText('设置已保存');
  const stored = await fs.readFile(path.join(profile, 'mcp', 'connection.json'), 'utf8');
  assert(!stored.includes('fixture-not-a-real-key'));
  const restored = await application.evaluate(async ({ safeStorage }, serialized) =>
    (await safeStorage.decryptStringAsync(Buffer.from(JSON.parse(serialized).encryptedKey, 'base64'))).result, stored);
  assert.equal(restored, 'fixture-not-a-real-key');
  // Capture the IPC write inside the isolated process without modifying the system clipboard.
  await application.evaluate(({ clipboard }) => {
    globalThis.mcpAcceptanceClipboard = { original: clipboard.writeText, writes: [] };
    clipboard.writeText = text => { globalThis.mcpAcceptanceClipboard.writes.push(text); };
  });
  try {
    await panel.getByRole('button', { name: '复制配置', exact: true }).click();
    await expect(panel.getByRole('status')).toHaveText('配置已复制');
    assert.deepEqual(await application.evaluate(() => globalThis.mcpAcceptanceClipboard.writes), [state.clientConfig]);
  } finally {
    await application.evaluate(({ clipboard }) => {
      clipboard.writeText = globalThis.mcpAcceptanceClipboard.original;
      delete globalThis.mcpAcceptanceClipboard;
    });
  }
  assert.equal(await fs.readFile(path.join(vault, 'fixture.md'), 'utf8'), original);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(profile, 'desktop-config.json'), 'utf8')), config);
  assert.deepEqual(errors, []);
  const output = path.resolve(process.env.MCP_LAUNCHER_OUTPUT ?? fixture);
  await fs.mkdir(output, { recursive: true });
  await page.screenshot({ path: path.join(output, 'native-mcp-builtin.png') });
  const result = { executable, fixture, tunnelVersion, tools: toolNames, transports: ['HTTP', 'stdio without Node/PATH'],
    proposalWritesRequireReview: true, encryptedCredentialRoundtrip: true, errors, configUnchanged: true, vaultUnchanged: true,
    boundaries: 'Real packaged Electron/preload/IPC/HTTP/stdio and bundled Tunnel version. Clipboard write captured inside the isolated process. Remote Tunnel registration and ChatGPT acceptance are outside this test.' };
  await fs.writeFile(path.join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  await Promise.all(clients.map(client => client.close()));
  await application.close();
}
