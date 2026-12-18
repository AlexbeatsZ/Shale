import { afterEach, describe, expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { macMcpKeychain } from '../../../desktop/src/macMcpKeychain';
import { McpLauncher } from '../../../desktop/src/mcpLauncher';

vi.mock('../../../desktop/src/macMcpKeychain', () => ({ macMcpKeychain: vi.fn() }));
vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
const fixtures: string[] = [];
const launchers: McpLauncher[] = [];
function mockHealth() {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: true, components: {
    'control-plane': { status: 'ok', details: { last_success: new Date().toISOString(), consecutive_failures: 0 } },
  } })));
}
afterEach(async () => {
  await Promise.all(launchers.splice(0).map(launcher => launcher.stop()));
  vi.clearAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
  await Promise.all(fixtures.splice(0).map(directory => fs.rm(directory, { recursive: true, force: true })));
});
async function fixture() {
  const parent = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(parent, { recursive: true });
  const directory = await fs.mkdtemp(path.join(parent, "mcp built-in ' test-")); fixtures.push(directory);
  const binary = path.join(directory, 'tunnel-client'), mcpEntry = path.join(directory, 'mcp.cjs');
  await fs.writeFile(binary, 'fixture'); await fs.writeFile(mcpEntry, 'fixture');
  const secrets = { isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async (text: string) => Buffer.from(`encrypted:${text}`),
    decryptStringAsync: async (bytes: Buffer) => ({ result: bytes.toString().slice('encrypted:'.length) }) };
  const options = { changed: vi.fn(), log: vi.fn(), resolveProxy: async () => 'DIRECT', runtimeDir: path.join(directory, 'state'), binary, mcpEntry, executable: 'Shale',
    endpointFile: path.join(directory, 'operations-endpoint.json'), serverUrl: 'http://127.0.0.1:18787', secrets };
  const launcher = new McpLauncher(options);
  launchers.push(launcher);
  return { directory, options, launcher };
}
function child() {
  const value = Object.assign(new EventEmitter(), {
    pid: 123, exitCode: null as number | null, killed: false,
    stdout: new EventEmitter(), stderr: new EventEmitter(),
    kill(): boolean { this.killed = true; this.exitCode = 0; queueMicrotask(() => value.emit('close', 0)); return true; },
  });
  return value;
}
describe('bundled MCP connection owner', () => {
  it('discovers bundled components without a project, Node or process execution', async () => {
    const { launcher, options } = await fixture();
    const state = await launcher.inspect();
    expect(state).toMatchObject({ available: true, hasKey: false, tunnelId: '', connected: false });
    const config = JSON.parse(state.clientConfig).mcpServers.shale;
    expect(config).toEqual({ command: 'Shale', args: [options.mcpEntry],
      env: { ELECTRON_RUN_AS_NODE: '1', SHALE_ENDPOINT_FILE: options.endpointFile } });
    expect(spawn).not.toHaveBeenCalled();
    await fs.rm(options.mcpEntry);
    expect((await launcher.inspect()).available).toBe(false);
  });
  it('encrypts credentials, keeps blank keys, rejects invalid config and never returns secrets', async () => {
    const { launcher, options } = await fixture();
    await expect(launcher.configure({ tunnelId: '../bad', apiKey: 'secret' })).rejects.toThrow('Tunnel ID');
    await expect(launcher.configure({ tunnelId: 'tunnel_fixture123' })).rejects.toThrow('运行密钥');
    const state = await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
    expect(JSON.stringify(state)).not.toContain('fixture-secret');
    const saved = await fs.readFile(path.join(options.runtimeDir, 'connection.json'), 'utf8');
    expect(saved).not.toContain('fixture-secret');
    await launcher.configure({ tunnelId: 'tunnel_fixture456' });
    expect(JSON.parse(await fs.readFile(path.join(options.runtimeDir, 'connection.json'), 'utf8')).encryptedKey)
      .toBe(JSON.parse(saved).encryptedKey);
    expect(spawn).not.toHaveBeenCalled();
  });
  it('fails closed when the OS cannot protect a new key', async () => {
    const { options } = await fixture();
    options.secrets.isAsyncEncryptionAvailable = async () => false;
    const denied = new McpLauncher(options); launchers.push(denied);
    await expect(denied.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'secret' })).rejects.toThrow('密钥存储');
  });
  it('keeps healthy runtime, serializes clicks and stops only its own child', async () => {
    const { launcher, options } = await fixture();
    await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
    const runtime = child();
    vi.mocked(spawn).mockImplementationOnce((() => {
      void fs.writeFile(path.join(options.runtimeDir, 'health.url'), 'http://127.0.0.1:19999');
      return runtime;
    }) as any);
    mockHealth();
    const connecting = launcher.connect();
    expect(launcher.connect()).toBe(connecting);
    expect(await connecting).toMatchObject({ ok: true, connected: true });
    expect(spawn).toHaveBeenCalledOnce();
    const [binary, args, spawnOptions] = vi.mocked(spawn).mock.calls[0] as any;
    expect(binary).toBe(options.binary);
    expect(args).toContain('http://127.0.0.1:18787/mcp');
    expect(args.join(' ')).not.toContain('fixture-secret');
    expect(spawnOptions.env.CONTROL_PLANE_API_KEY).toBe('fixture-secret');
    expect(await launcher.connect()).toMatchObject({ ok: true, connected: true });
    expect(spawn).toHaveBeenCalledOnce();
    await launcher.stop();
    expect(runtime.killed).toBe(true);
    expect((await launcher.inspect()).connected).toBe(false);
  });
  it('escalates an owned child that ignores graceful stop', async () => {
    const { launcher, options } = await fixture();
    await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
    const runtime = child();
    const kill = vi.fn((signal?: string) => {
      runtime.killed = true;
      if (signal === 'SIGKILL') { runtime.exitCode = 0; queueMicrotask(() => runtime.emit('close', 0)); }
      return true;
    });
    runtime.kill = kill;
    vi.mocked(spawn).mockImplementationOnce((() => {
      void fs.writeFile(path.join(options.runtimeDir, 'health.url'), 'http://127.0.0.1:19999');
      return runtime;
    }) as any);
    mockHealth();
    expect((await launcher.connect()).ok).toBe(true);
    vi.useFakeTimers();
    const stopping = launcher.stop();
    await vi.advanceTimersByTimeAsync(5000);
    await stopping;
    expect(kill).toHaveBeenLastCalledWith('SIGKILL');
    expect((await launcher.inspect()).connected).toBe(false);
  });
  it('reports child failure with bounded redacted output and permits a manual retry', async () => {
    const { launcher } = await fixture();
    await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
    const runtime = child();
    vi.mocked(spawn).mockImplementationOnce((() => {
      queueMicrotask(() => { runtime.stderr.emit('data', Buffer.from('bad fixture-secret')); runtime.exitCode = 1; });
      return runtime;
    }) as any);
    mockHealth();
    const result = await launcher.connect();
    expect(result).toMatchObject({ ok: false, connected: false, output: expect.stringContaining('隧道已退出') });
    expect(result.output).not.toContain('fixture-secret');
    vi.mocked(spawn).mockImplementationOnce((() => Object.assign(child(), { exitCode: 2 })) as any);
    expect((await launcher.connect()).ok).toBe(false);
    expect(spawn).toHaveBeenCalledTimes(2);
  });
});

it('waits for local service recovery, reconnects after exit and cancels pending retries at quit', async () => {
  const { launcher, options } = await fixture();
  vi.useFakeTimers();
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  const runtime = child();
  vi.mocked(spawn).mockImplementationOnce((() => {
    void fs.writeFile(path.join(options.runtimeDir, 'health.url'), 'http://127.0.0.1:19999');
    return runtime;
  }) as any);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false }, { status: 503 })));
  launcher.start();
  await vi.advanceTimersByTimeAsync(0);
  await vi.waitFor(() => expect(options.log).toHaveBeenCalledWith('retry in 5s'));
  expect(spawn).not.toHaveBeenCalled();
  mockHealth();
  await vi.advanceTimersByTimeAsync(5000);
  await vi.waitFor(() => expect(options.log).toHaveBeenCalledWith('control plane connected'), { timeout: 3000 });
  expect((await launcher.inspect()).connected).toBe(true);
  expect(spawn).toHaveBeenCalledOnce();
  runtime.exitCode = 1; runtime.emit('close', 1);
  expect(await launcher.inspect()).toMatchObject({ connected: false, ok: false });
  vi.mocked(spawn).mockImplementationOnce((() => Object.assign(child(), { exitCode: 2 })) as any);
  await vi.advanceTimersByTimeAsync(5000);
  await vi.waitFor(() => expect(options.log).toHaveBeenCalledWith('retry in 10s'));
  expect(spawn).toHaveBeenCalledTimes(2);
  await launcher.stop();
  launcher.start();
  await vi.advanceTimersByTimeAsync(180000);
  expect(spawn).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(options.log.mock.calls)).not.toContain('fixture-secret');
});

it('quitting during a delayed proxy lookup cannot spawn a late tunnel', async () => {
  const { launcher, options } = await fixture();
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  mockHealth();
  let resume!: (route: string) => void;
  options.resolveProxy = () => new Promise(resolve => { resume = resolve; });
  const pending = launcher.connect();
  await vi.waitFor(() => expect(resume).toBeDefined());
  await launcher.stop();
  resume('DIRECT');
  expect((await pending).connected).toBe(false);
  expect(spawn).not.toHaveBeenCalled();
});

it('keeps inspection and quit responsive while the system keychain awaits consent', async () => {
  const { launcher, options } = await fixture();
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  mockHealth();
  let unlock!: (value: { result: string }) => void;
  options.secrets.decryptStringAsync = () => new Promise(resolve => { unlock = resolve; });
  const pending = launcher.connect();
  await vi.waitFor(() => expect(unlock).toBeDefined());
  expect(await launcher.inspect()).toMatchObject({ connecting: true, connected: false });
  await launcher.stop();
  unlock({ result: 'fixture-secret' });
  expect((await pending).connected).toBe(false);
  expect(spawn).not.toHaveBeenCalled();
});

it('stops an active tunnel and keeps the device disabled across restart without reading secrets', async () => {
  const { launcher, options } = await fixture();
  const decrypt = vi.spyOn(options.secrets, 'decryptStringAsync');
  mockHealth();
  const runtime = child();
  vi.mocked(spawn).mockImplementationOnce((() => {
    void fs.writeFile(path.join(options.runtimeDir, 'health.url'), 'http://127.0.0.1:19999');
    return runtime;
  }) as any);
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  expect((await launcher.connect()).connected).toBe(true);
  await expect(launcher.setEnabled('false' as any)).rejects.toThrow('开关');
  expect(await launcher.setEnabled(false)).toMatchObject({ enabled: false, hasKey: true, connected: false });
  expect(runtime.killed).toBe(true);
  const restarted = new McpLauncher(options); launchers.push(restarted);
  expect(await restarted.connect(true)).toMatchObject({ enabled: false });
  expect(await restarted.connect()).toMatchObject({ enabled: false });
  await expect(restarted.configure({ tunnelId: 'tunnel_fixture456' })).rejects.toThrow('已关闭');
  expect(decrypt).toHaveBeenCalledOnce();
  expect(spawn).toHaveBeenCalledOnce();
  expect(await restarted.setEnabled(true)).toMatchObject({ enabled: true, tunnelId: 'tunnel_fixture123', hasKey: true });
});

it('disabling during a keychain prompt cancels the pending launch even if re-enabled', async () => {
  const { launcher, options } = await fixture();
  mockHealth();
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  let release!: (value: { result: string }) => void;
  options.secrets.decryptStringAsync = () => new Promise(resolve => { release = resolve; });
  const attempt = launcher.connect();
  await vi.waitFor(() => expect(release).toBeDefined());
  await launcher.setEnabled(false);
  await launcher.setEnabled(true);
  release({ result: 'fixture-secret' });
  await attempt;
  expect(spawn).not.toHaveBeenCalled();
});

it('does not repeat denied keychain prompts on retry or wake before a manual connection', async () => {
  const { launcher, options } = await fixture();
  mockHealth();
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  const decrypt = vi.spyOn(options.secrets, 'decryptStringAsync').mockRejectedValue(new Error('private'));
  expect(await launcher.connect(true)).toMatchObject({ ok: false, output: expect.stringContaining('解锁') });
  launcher.start();
  await launcher.connect(true);
  expect(decrypt).toHaveBeenCalledOnce();
  await launcher.connect();
  expect(decrypt).toHaveBeenCalledTimes(2);
  expect(spawn).not.toHaveBeenCalled();
});

it('migrates an existing Mac secret only after silent verification and reopens without Electron', async () => {
  const { launcher, options } = await fixture();
  mockHealth();
  await launcher.configure({ tunnelId: 'tunnel_fixture123', apiKey: 'fixture-secret' });
  await launcher.stop();
  const file = path.join(options.runtimeDir, 'connection.json');
  const original = await fs.readFile(file, 'utf8');
  const mac = { ...options, keychainHelper: 'fixture-helper' };
  const migration = new McpLauncher(mac); launchers.push(migration);
  const native = vi.mocked(macMcpKeychain);
  native.mockImplementation(async (_, action) => Buffer.from(action === 'seal' ? 'sealed' : 'wrong'));
  expect((await migration.connect()).ok).toBe(false);
  expect(await fs.readFile(file, 'utf8')).toBe(original);
  expect(spawn).not.toHaveBeenCalled();
  native.mockImplementation(async (_, action) => Buffer.from(action === 'seal' ? 'sealed' : 'fixture-secret'));
  const failure = () => Object.assign(child(), { exitCode: 1 });
  vi.mocked(spawn).mockImplementationOnce(failure as any).mockImplementationOnce(failure as any);
  await migration.connect();
  await migration.stop();
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  expect(saved.encryptedKey).toBe('mac1:' + Buffer.from('sealed').toString('base64'));
  const electron = vi.spyOn(options.secrets, 'decryptStringAsync');
  const restarted = new McpLauncher(mac); launchers.push(restarted);
  await restarted.connect(true);
  expect(electron).not.toHaveBeenCalled();
  expect(native).toHaveBeenLastCalledWith('fixture-helper', 'background', Buffer.from('sealed'));
  expect(spawn).toHaveBeenCalledTimes(2);
});
