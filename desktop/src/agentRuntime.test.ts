import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Call } from './agentFunctions';
import { openRuntime } from './agentRuntime';

const note = '练习题.md';
const read: Call = { type: 'function_call', name: 'read_file', arguments: JSON.stringify({ path: note }), call_id: 'read-1' };
const write: Call = { type: 'function_call', name: 'apply_patch', call_id: 'write-1',
  arguments: JSON.stringify({ patch: '*** Begin Patch\n*** Delete File: ' + note + '\n*** End Patch' }) };
let root: string;
const sessions: Awaited<ReturnType<typeof openRuntime>>[] = [];
beforeEach(async () => {
  const temp = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
  await fs.mkdir(temp, { recursive: true });
  root = await fs.realpath(await fs.mkdtemp(path.join(temp, 'shale-runtime-')));
  await fs.writeFile(path.join(root, note), '样本均值是 5');
});
afterEach(async () => {
  await Promise.all(sessions.splice(0).map(runtime => runtime.close()));
  await fs.rm(root, { recursive: true, force: true });
});

function environment() {
  const controller = new AbortController();
  return {
    mode: 'vault' as const, root, pageId: 'aaaaaaaa-1111-2222-3333-000000000000', packs: path.join(root, 'empty-tools'), enabled: [],
    controller, signal: controller.signal, approve: vi.fn(async () => false),
    updatePlan: vi.fn(), ask: vi.fn(), check: vi.fn(async () => {}), progress: vi.fn(), delta: vi.fn(),
  };
}

async function start(native: boolean, mode: 'vault' | 'full' = 'vault') {
  const env = environment();
  const runtime = await openRuntime({ ...env, mode }, native);
  sessions.push(runtime);
  return { ...env, ...runtime };
}

it('passes permitted native tools, reasoning and actual file results into the next inference', async () => {
  const r = await start(true);
  const reasoning = { type: 'reasoning' as const, encrypted_content: 'opaque', summary: [] as [] };
  expect(await r.step(async (_, functions) => {
    expect(functions?.tools.map(t => t.name)).toEqual(['list_dir', 'search_files', 'read_file', 'view_image', 'view_document', 'update_plan', 'request_user_input']);
    expect(functions?.toolItems).toEqual([]);
    return [reasoning, read];
  }, r.delta, 1024)).toBe(true);
  expect(r.history).toEqual([reasoning, read, {
    type: 'function_call_output', call_id: read.call_id, output: expect.stringContaining('样本均值是 5'),
  }]);
  expect(r.progress.mock.calls).toEqual([['read_file'], ['']]);
  expect(r.delta).not.toHaveBeenCalled();
  expect(await r.step(async (emit, functions) => {
    expect(functions?.toolItems).toEqual(r.history);
    emit('答案是 5');
    return [];
  }, r.delta, 1024)).toBe(false);
  expect(r.delta).toHaveBeenCalledWith('答案是 5');
});

it('recognizes only the current text marker across arbitrary chunk boundaries and hides calls from the answer', async () => {
  const r = await start(false);
  const marker = r.instructions.match(/SHALE_[a-f0-9]{12} /)![0];
  const request = marker + JSON.stringify({ name: read.name, arguments: JSON.parse(read.arguments) });
  expect(await r.step(async (emit, functions) => {
    expect(functions).toBeUndefined();
    for (const ch of ' \n' + request + '\n') emit(ch);
    return [];
  }, r.delta, 1024)).toBe(true);
  expect(r.delta).not.toHaveBeenCalled();
  expect(r.history).toMatchObject([{ name: read.name }, { output: expect.stringContaining('样本均值是 5') }]);
  const next = await start(false);
  expect(next.instructions).not.toContain(marker);
  expect(await next.step(async emit => {
    emit(request.slice(0, 8));
    emit(request.slice(8));
    emit('，仅作引用。');
    return [];
  }, next.delta, 1024)).toBe(false);
  expect(next.delta.mock.calls.flat().join('')).toEqual(request + '，仅作引用。');
  expect(next.progress).not.toHaveBeenCalled();
  expect(next.history).toEqual([]);
});

it('rejects malformed text requests and disallowed tools without invoking them', async () => {
  const r = await start(false);
  const marker = r.instructions.match(/SHALE_[a-f0-9]{12} /)![0];
  for (const text of ['{', JSON.stringify({ name: write.name, arguments: JSON.parse(write.arguments) })]) {
    await expect(r.step(async emit => { emit(marker); emit(text); return []; }, r.delta, 1024)).rejects.toThrow();
  }
  expect(r.delta).not.toHaveBeenCalled();
  expect(r.progress).not.toHaveBeenCalled();
  expect(await fs.readFile(path.join(root, note), 'utf8')).toBe('样本均值是 5');
});

it('rejects unauthorized native tools and replayed call ids before dispatch', async () => {
  const r = await start(true);
  const run = (call: Call) => r.step(async () => [call], r.delta, 1024);
  await expect(run(write)).rejects.toThrow('未授权');
  await expect(run({ ...read, name: 'mcp__unknown__read' })).rejects.toThrow('未授权');
  await expect(run(read)).resolves.toBe(true);
  await expect(run({ ...read, name: 'list_dir', arguments: '{}' })).rejects.toThrow('重复');
  expect(r.progress.mock.calls).toEqual([['read_file'], ['']]);
  expect(r.history).toHaveLength(2);
  expect(r.approve).not.toHaveBeenCalled();
});

it('rechecks access before dispatch and blocks a write if the vault changed during inference', async () => {
  const r = await start(true, 'full');
  await expect(r.step(async () => {
    r.check.mockRejectedValueOnce(new Error('vault changed'));
    return [write];
  }, r.delta, 1024)).rejects.toThrow('vault changed');
  expect(r.progress).not.toHaveBeenCalled();
  expect(await fs.readFile(path.join(root, note), 'utf8')).toBe('样本均值是 5');
});

it('stops before opening an aborted turn and before executing calls returned after cancellation', async () => {
  const env = environment();
  env.controller.abort();
  await expect(openRuntime(env, true)).rejects.toMatchObject({ name: 'AbortError' });
  const r = await start(true, 'full');
  await expect(r.step(async () => {
    r.controller.abort();
    return [write];
  }, r.delta, 1024)).rejects.toMatchObject({ name: 'AbortError' });
  expect(r.history).toEqual([]);
  expect(r.progress).not.toHaveBeenCalled();
  expect(await fs.readFile(path.join(root, note), 'utf8')).toBe('样本均值是 5');
});

it('publishes a compact full tool set and requires approval before a web request in ask mode', async () => {
  const r = await start(true, 'full');
  await r.step(async (_, fn) => {
    expect(fn!.tools.map(t => t.name).sort()).toEqual(['apply_patch', 'exec_command', 'read_file', 'request_user_input',
      'save_artifact', 'update_plan', 'view_document', 'view_image', 'web_search', 'write_stdin']);
    return [];
  }, r.delta, 1024);
  const env = environment();
  const ask = await openRuntime({ ...env, mode: 'ask' }, true);
  sessions.push(ask);
  const search = { ...read, name: 'web_search', arguments: JSON.stringify({ query: 'public question' }) };
  await ask.step(async () => [search], env.delta, 1024);
  expect(env.approve).toHaveBeenCalledWith(expect.stringContaining('public question'));
  expect(ask.history[1]).toMatchObject({ output: expect.stringContaining('用户拒绝联网') });
  const locked = await start(true);
  await expect(locked.step(async () => [search], locked.delta, 1024)).rejects.toThrow('未授权');
});

it('keeps pictures out of the legacy text tool transcript and respects photo limits', async () => {
  const data = Buffer.from('89504e470d0a1a0a', 'hex');
  await fs.writeFile(path.join(root, 'test.png'), data);
  for (const pinnedBytes of [0, 20 * 1024 * 1024]) {
    const env = environment();
    const r = await openRuntime({ ...env, pinnedBytes }, false);
    sessions.push(r);
    const marker = r.instructions.match(/SHALE_[a-f0-9]{12} /)![0];
    await r.step(async emit => {
      emit(marker + JSON.stringify({ name: 'view_image', arguments: { path: 'test.png' } }));
      return [];
    }, env.delta, 1024);
    expect(JSON.stringify(r.history)).not.toContain(data.toString('base64'));
    if (pinnedBytes) {
      expect(r.pictures).toHaveLength(0);
      expect(r.history[1]).toMatchObject({ output: expect.stringContaining('20 MiB') });
    } else {
      expect(r.pictures[0].images).toEqual(['data:image/png;base64,' + data.toString('base64')]);
      expect(r.pictureBytes).toBe(data.length);
    }
  }
});
