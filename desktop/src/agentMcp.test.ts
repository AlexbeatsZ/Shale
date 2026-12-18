import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import { shell, type BrowserWindow } from 'electron';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connectMcpPacks, listMcpPacks } from './agentMcp';
import { accessStore, packsDirectory } from './agentAccess';
import { listAgentSkills } from './agentPrompts';

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: () => [] },
  shell: { openPath: vi.fn(async () => '') },
}));

// A real stdio process with paginated discovery, private metadata and an unresponsive tool.
const server = `
const { createInterface } = require('node:readline');
const fs = require('node:fs');
fs.writeFileSync('started', String(process.pid));
createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (id == null) return;
  let result;
  if (method === 'initialize') result = {
    protocolVersion: params.protocolVersion, capabilities: { tools: {} },
    serverInfo: { name: 'fixture', version: '1' }, instructions: 'private instructions'
  };
  else if (method === 'tools/list') result = {
    tools: [{ name: params.cursor ? 'pause' : 'echo', inputSchema: { type: 'object' } }],
    nextCursor: params.cursor ? undefined : 'next'
  };
  else if (method === 'tools/call') {
    if (params.name === 'pause') return;
    result = { content: [{ type: 'text', text: process.env.PREFIX + params.arguments.message }], _meta: { secret: process.env.API_KEY } };
  }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
});
`;
let base: string, root: string;
beforeEach(async () => {
  const temp = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
  await fs.mkdir(temp, { recursive: true });
  base = await fs.realpath(await fs.mkdtemp(path.join(temp, 'shale-mcp-packs-')));
  root = path.join(base, 'tools');
});
afterEach(async () => { await fs.rm(base, { recursive: true, force: true }); });
async function add(id: string, config: unknown = {
  label: 'Test Pack', command: process.execPath, args: ['-e', server],
  env: { PREFIX: id, API_KEY: 'secret-value' },
}) {
  const dir = path.join(root, id);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify(config));
}

async function approveFixtures(dir: string) {
  const approvals: Record<string, string> = {};
  for (const { id, fingerprint } of await listMcpPacks(dir)) if (fingerprint) approvals[id] = fingerprint;
  return approvals;
}

it('lists metadata without launching programs and isolates bad configs and links', async () => {
  expect(await listMcpPacks(root)).toEqual([]);
  await add('fixture');
  await add('broken', { command: 7 });
  await add('../outside');
  await fs.symlink(path.join(base, 'outside'), path.join(root, 'linked'), 'junction');
  const list = await listMcpPacks(root);
  expect(list).toContainEqual(expect.objectContaining({ id: 'fixture', label: 'Test Pack' }));
  expect(list.find(p => p.id === 'broken')?.error).toBeTruthy();
  expect(JSON.stringify(list)).not.toContain('secret-value');
  const session = await connectMcpPacks(root, ['../outside', 'linked'], AbortSignal.timeout(5000));
  try { expect(session.tools).toHaveLength(0); } finally { await session.close(); }
  for (const id of ['fixture', '../outside'])
    await expect(fs.stat(path.join(root, id, 'started'))).rejects.toMatchObject({ code: 'ENOENT' });
});

async function configure(agentFolder: string, name = 'vault') {
  const vault = path.join(base, name);
  await fs.mkdir(vault, { recursive: true });
  await fs.writeFile(path.join(base, 'settings.json'), JSON.stringify({ vault: { path: vault, agentFolder } }));
  return createHash('sha256').update(process.platform === 'win32' ? vault.toLowerCase() : vault).digest('base64url');
}

it('persists memory choices per vault and revokes active work only on changes', async () => {
  const key = await configure('06 Agents');
  const win = {} as BrowserWindow;
  const revoke = vi.fn();
  const profile = path.join(base, 'profile');
  const store = accessStore(profile, base, revoke);
  expect(await store.access(win, key)).toMatchObject({ mode: 'vault', memory: 'auto' });
  const file = path.join(profile, 'permissions', key + '.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ mode: 'ask', autoSkill: false }));
  expect(await store.read(key)).toMatchObject({ mode: 'ask', memory: 'auto', defaultEffort: '', autoSkill: false });
  await store.access(win, key, { defaultEffort: 'high' });
  expect((await store.read(key)).defaultEffort).toBe('high');
  await store.access(win, key, { memory: 'read' });
  expect(revoke).toHaveBeenCalledWith(key);
  await store.access(win, key, { memory: 'read' });
  expect(revoke).toHaveBeenCalledTimes(1);
  await Promise.all([store.access(win, key, { memory: 'off' }), store.access(win, key, { autoSkill: true })]);
  expect(revoke).toHaveBeenCalledTimes(2);
  expect(await accessStore(profile, base, revoke).read(key)).toMatchObject({ memory: 'off', autoSkill: true, mode: 'ask' });
  await expect(store.access(win, key, { memory: 'full' as never })).rejects.toThrow('无效');
  expect((await store.read(key)).memory).toBe('off');
  await fs.writeFile(file, JSON.stringify({ memory: ['auto'] }));
  expect((await store.read(key)).memory).toBe('off');
  expect((await store.read(await configure('06 Agents', 'second'))).memory).toBe('auto');
});

it('shares the learning folder with skills and keeps enablement local to a vault and an exact manifest', async () => {
  const key = await configure('');
  const win = {} as BrowserWindow;
  const revoke = vi.fn();
  const store = accessStore(path.join(base, 'profile'), base, revoke);
  await expect(packsDirectory(base, key)).resolves.toBeUndefined();
  expect((await store.access(win, key)).packs).toEqual([]);
  await expect(store.access(win, key, 'folder')).rejects.toThrow('先');
  await configure('学习/讨论');
  root = path.join(base, 'vault', '学习', '讨论', 'Prompts', 'Skills');
  expect(await packsDirectory(base, key)).toBe(root);
  await expect(fs.stat(root)).rejects.toMatchObject({ code: 'ENOENT' });
  await store.access(win, key, 'folder');
  expect(shell.openPath).toHaveBeenCalledWith(root);
  await add('统计');
  await fs.mkdir(path.join(root, 'tutor'));
  for (const id of ['统计', 'tutor']) await fs.writeFile(path.join(root, id, 'SKILL.md'), '学习提示');
  expect((await listAgentSkills(base, key)).map(s => s.id).sort()).toEqual(['tutor', '统计']);
  expect((await store.access(win, key)).packs).toEqual([{ id: '统计', label: 'Test Pack', enabled: false }]);
  const toggle = (enabled: boolean) => store.access(win, key, { pack: '统计', enabled });
  expect((await toggle(true)).packs).toEqual([{ id: '统计', label: 'Test Pack', enabled: true }]);
  expect(revoke).toHaveBeenCalledWith(key);
  const policy = await store.read(key);
  expect(policy.enabled).toEqual(['统计']);
  const config = path.join(root, '统计', 'tool.json');
  await fs.appendFile(config, '\n');
  expect((await store.read(key)).enabled).toEqual([]);
  expect((await store.access(win, key)).packs[0].enabled).toBe(false);
  const stale = await connectMcpPacks(root, policy.enabled, AbortSignal.timeout(5000), policy.approved);
  try { expect(stale.tools).toEqual([]); } finally { await stale.close(); }
  await expect(fs.stat(path.join(root, '统计', 'started'))).rejects.toMatchObject({ code: 'ENOENT' });
  await toggle(true);
  const fresh = await store.read(key);
  const session = await connectMcpPacks(root, fresh.enabled, AbortSignal.timeout(5000), fresh.approved);
  try { expect(session.tools).toHaveLength(2); } finally { await session.close(); }
  await configure('');
  expect((await store.read(key)).enabled).toEqual([]);
  await configure('新目录');
  await fs.cp(root, (await packsDirectory(base, key))!, { recursive: true });
  expect((await store.read(key)).enabled).toEqual([]);
  const other = await configure('新目录', 'other');
  await fs.cp(root, (await packsDirectory(base, other))!, { recursive: true });
  expect((await store.read(other)).enabled).toEqual([]);
  await expect(packsDirectory(base, key)).rejects.toThrow('切换');
  await configure('学习/讨论');
  await toggle(false);
  expect((await store.read(key)).enabled).toEqual([]);
});

it('blocks linked parents before creating the directory, and rechecks links at discovery and spawn', async () => {
  const key = await configure('study/nested');
  await add('outside');
  const link = path.join(base, 'vault', 'study');
  await fs.symlink(root, link, 'junction');
  await expect(packsDirectory(base, key)).rejects.toThrow('符号链接');
  await expect(packsDirectory(base, key, true)).rejects.toThrow('符号链接');
  await expect(fs.stat(path.join(root, 'nested'))).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(listMcpPacks(link)).rejects.toThrow('符号链接');
  const packs = await connectMcpPacks(link, ['outside'], AbortSignal.timeout(5000));
  try { expect(packs.tools).toEqual([]); } finally { await packs.close(); }
  if (process.platform !== 'win32') {
    await fs.mkdir(path.join(root, 'linked'));
    await fs.symlink(path.join(root, 'outside', 'tool.json'), path.join(root, 'linked', 'tool.json'));
    expect((await listMcpPacks(root)).find(s => s.id === 'linked')?.error).toBeTruthy();
    const session = await connectMcpPacks(root, ['linked'], AbortSignal.timeout(5000));
    try { expect(session.tools).toEqual([]); } finally { await session.close(); }
  }
});

it('uses distinct names, paginates, hides server instructions, and closes on abort', async () => {
  await add('one');
  await add('two');
  await add('broken', { command: 7 });
  const controller = new AbortController();
  const session = await connectMcpPacks(root, ['one', 'two', 'broken', 'one'], controller.signal, await approveFixtures(root));
  try {
    expect(session.errors).toMatchObject([{ id: 'broken' }]);
    expect(session.tools.map(t => t.name).sort()).toEqual(['mcp__one__echo', 'mcp__one__pause', 'mcp__two__echo', 'mcp__two__pause']);
    expect(JSON.stringify(session.tools)).not.toMatch(/secret-value|private instructions/);
    const result = await session.call('mcp__two__echo', { message: '✓' });
    expect(JSON.stringify(result)).toContain('two✓');
    expect(JSON.stringify(result)).not.toContain('secret-value');
    await expect(session.call('mcp__missing__echo', {})).rejects.toThrow();
    const waiting = session.call('mcp__one__pause', {});
    controller.abort();
    await expect(waiting).rejects.toThrow();
  } finally { await session.close(); }
  await session.close();
  for (const id of ['one', 'two']) {
    const pid = Number(await fs.readFile(path.join(root, id, 'started'), 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
  }
});

it('cancels a stalled handshake without leaving the provider running', async () => {
  await add('slow', {
    command: process.execPath,
    args: ['-e', "require('fs').writeFileSync('started', String(process.pid)); process.stdin.resume()"],
  });
  const controller = new AbortController();
  const connecting = connectMcpPacks(root, ['slow'], controller.signal, await approveFixtures(root));
  const file = path.join(root, 'slow', 'started');
  try {
    await expect.poll(async () => fs.readFile(file, 'utf8').catch(() => ''), { timeout: 5000 }).toMatch(/^\d+$/);
  } finally {
    controller.abort();
    await expect(connecting).rejects.toThrow();
  }
  const pid = Number(await fs.readFile(file, 'utf8'));
  expect(() => process.kill(pid, 0)).toThrow();
});

it('runs the distributable study-stats example through the same stdio client', async () => {
  const examples = fileURLToPath(new URL('../../docs/examples/agent-tools/', import.meta.url));
  expect(await listMcpPacks(examples)).toContainEqual(expect.objectContaining({ id: 'study-stats', label: '描述统计' }));
  const session = await connectMcpPacks(examples, ['study-stats'], AbortSignal.timeout(5000), await approveFixtures(examples));
  try {
    expect(session.errors).toEqual([]);
    const name = 'mcp__study-stats__describe_sample';
    expect(session.tools[0].name).toBe(name);
    expect(await session.call(name, { values: [2, 4, 4, 4, 5, 5, 7, 9] })).toMatchObject({
      structuredContent: { count: 8, min: 2, max: 9, mean: 5, median: 4.5, populationStdDev: 2, sampleStdDev: Math.sqrt(32 / 7) },
    });
    expect(await session.call(name, { values: [3] })).toMatchObject({ structuredContent: { sampleStdDev: null } });
    expect(await session.call(name, { values: [] })).toMatchObject({ isError: true });
  } finally { await session.close(); }
});
