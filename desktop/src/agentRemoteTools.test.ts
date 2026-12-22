import { randomUUID, createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { it, expect, vi } from 'vitest';
import { connectPlus } from './agentPlus';
import { remoteTools } from './agentRemoteTools';

vi.mock('./agentPlus', () => ({
  connectPlus: vi.fn(), plus: { id: 'codex-plus' }, external: { id: 'codex-plus-api' },
}));
vi.mock('electron', () => ({ BrowserWindow: {}, Menu: {}, shell: {} }));

it('gates codex-plus on the approved tool fingerprint and rechecks grants, mode and vault', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'remote-tools-'));
  const dataDir = path.join(dir, 'server-data');
  const root = await fs.realpath(dir);
  const vault = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('base64url');
  const id = randomUUID();
  let active = true;
  const approve = vi.fn(async () => false);
  const pack = path.join(dir, 'extensions', 'codex_plus');
  const manifest = { command: process.execPath, args: ['-e', 'process.exit(0)'], env: {}, label: 'codex_plus', cwd: pack };
  const plusFingerprint = createHash('sha256').update(JSON.stringify(manifest)).digest('base64url');
  const tools = remoteTools({ dataDir, dir, vault, plusFingerprint, server: 'http://127.0.0.1:8000',
    pdf: async () => ({}), authorized: key => key === id && active, approve });
  const setVault = (file: string) => fs.writeFile(path.join(dataDir, 'settings.json'), JSON.stringify({ vault: { path: file } }));
  const setMode = (mode: string) => fs.writeFile(path.join(dir, 'agent', 'permissions', vault + '.json'), JSON.stringify({ mode }));
  try {
    await fs.mkdir(dataDir);
    await fs.mkdir(path.join(dir, 'agent', 'permissions'), { recursive: true });
    await setVault(root);
    await setMode('full');
    const session = await tools.open(id, 'fixture');
    expect(session.catalog.some(tool => tool.name === 'codex_plus_ask')).toBe(false);
    await expect(session.call('codex_plus_ask', { account: 'codex-plus', model: 'test', effort: 'high', prompt: 'one question' })).rejects.toThrow();
    expect(approve).not.toHaveBeenCalled();
    await fs.mkdir(pack, { recursive: true });
    const file = path.join(pack, 'tool.json');
    await fs.writeFile(file, JSON.stringify(manifest));
    const send = vi.fn(async (_turn, _group, emit) => { emit('Test'); emit(' answer'); });
    vi.mocked(connectPlus).mockResolvedValue({ send } as unknown as Awaited<ReturnType<typeof connectPlus>>);
    const valid = await tools.open(id, 'fixture');
    const args = { account: 'codex-plus', model: 'test', effort: 'high', prompt: 'one question' };
    const out = await valid.call('codex_plus_ask', args);
    expect(out.content[0]).toEqual({ type: 'text', text: '{"answer":"Test answer"}' });
    expect(send).toHaveBeenCalledWith({ id: expect.any(String), account: args.account, model: args.model, effort: 'high',
      messages: [{ role: 'user', text: args.prompt }] }, id, expect.any(Function));
    await fs.writeFile(file, JSON.stringify({ ...manifest, args: ['--version'] }));
    await expect(valid.call('codex_plus_ask', args)).rejects.toThrow();
    expect((await tools.open(id, 'fixture')).catalog.some(t => t.name === 'codex_plus_models')).toBe(false);
    expect(send).toHaveBeenCalledOnce();
    await setMode('ask');
    const ask = await tools.open(id, 'fixture');
    await expect(ask.call('codex_plus_ask', { account: 'codex-plus', model: 'test', effort: 'high', prompt: 'one question' })).rejects.toThrow();
    expect(approve).not.toHaveBeenCalled();
    await expect(ask.call('exec_command', { cmd: 'echo test' })).rejects.toThrow();
    expect(approve).toHaveBeenCalledOnce();
    await setMode('machine');
    const machine = await tools.open(id, 'fixture');
    expect(machine.catalog.some(t => t.name === 'codex_plus_ask')).toBe(false);
    await expect(machine.call('codex_plus_ask', { account: 'codex-plus', model: 'test', effort: 'high', prompt: 'one question' })).rejects.toThrow();
    await setVault(path.join(root, 'other'));
    await expect(machine.call('list_dir', {})).rejects.toThrow();
    await setVault(root);
    active = false;
    await expect(machine.call('list_dir', {})).rejects.toThrow();
  } finally {
    tools.close();
    await fs.rm(dir, { force: true, recursive: true });
  }
});
