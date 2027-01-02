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
    expect(session.catalog.find(tool => tool.name === 'edit_board')?.annotations).toMatchObject({
      readOnlyHint: false, destructiveHint: true, openWorldHint: false,
    });
    expect(session.instructions).toContain('edit_board');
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

it('omits local interactive/web tools and proxies native Shale note, context and review tools', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'remote-note-tools-'));
  const dataDir = path.join(dir, 'server-data');
  const root = await fs.realpath(dir);
  const vault = createHash('sha256').update(process.platform === 'win32' ? root.toLowerCase() : root).digest('base64url');
  const id = 'local';
  const calls: { url: string; body?: unknown }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, body });
    if (url.endsWith('/api/operations/instructions')) {
      return new Response(JSON.stringify({ notes: [{ path: '00 规则.md' }] }), { status: 200 });
    }
    if (url.endsWith('/api/operations/call')) {
      return new Response(JSON.stringify({ ok: true, echoed: body }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  const tools = remoteTools({
    dataDir, dir, vault, server: 'http://127.0.0.1:8000',
    pdf: async () => ({}), authorized: key => key === id, approve: async () => false,
  });
  try {
    await fs.mkdir(dataDir);
    await fs.mkdir(path.join(dir, 'agent', 'permissions'), { recursive: true });
    await fs.writeFile(path.join(dataDir, 'settings.json'), JSON.stringify({ vault: { path: root } }));
    await fs.writeFile(path.join(dir, 'agent', 'permissions', vault + '.json'), JSON.stringify({ mode: 'full' }));
    const session = await tools.open(id, '本机客户端');
    const names = session.catalog.map(t => t.name);
    for (const removed of ['update_plan', 'request_user_input', 'web_search']) {
      expect(names).not.toContain(removed);
    }
    for (const added of ['get_context', 'search_notes', 'read_note', 'find_targets', 'propose_changes', 'get_change_status']) {
      expect(names).toContain(added);
    }
    expect(session.instructions).toContain('00 规则.md');
    expect(session.instructions).not.toContain('SHALE_OPERATIONS_URL');

    const ctxOut = await session.call('get_context', { nearby_lines: 8 });
    expect(JSON.parse((ctxOut.content[0] as { text: string }).text)).toEqual({
      ok: true,
      echoed: { name: 'shale_get_context', arguments: { nearby_lines: 8 } },
    });
    const searchOut = await session.call('search_notes', { query: '物理化学', mode: 'pinyin' });
    expect(JSON.parse((searchOut.content[0] as { text: string }).text)).toEqual({
      ok: true,
      echoed: { name: 'shale_search', arguments: { query: '物理化学', mode: 'pinyin' } },
    });
    const readOut = await session.call('read_note', { path: '笔记.md', start_line: 2, line_count: 50 });
    expect(JSON.parse((readOut.content[0] as { text: string }).text)).toEqual({
      ok: true,
      echoed: { name: 'shale_read_file', arguments: { path: '笔记.md', start_line: 2, line_count: 50 } },
    });
    const proposeOut = await session.call('propose_changes', {
      request_id: 'req-1',
      title: '测试修改',
      operations: [{ kind: 'create', path: '新笔记.md', content: '# 标题\n' }],
    });
    expect(JSON.parse((proposeOut.content[0] as { text: string }).text)).toEqual({
      ok: true,
      echoed: {
        name: 'shale_propose_changes',
        arguments: { request_id: 'req-1', title: '测试修改', operations: [{ kind: 'create', path: '新笔记.md', content: '# 标题\n' }] },
      },
    });
  } finally {
    globalThis.fetch = originalFetch;
    tools.close();
    await fs.rm(dir, { force: true, recursive: true });
  }
});
