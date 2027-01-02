import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ToolsUnavailable, type Call } from './agentFunctions';
import { materialize, runtimeTemplates } from './agentPromptLibrary';
import { toolPrompts, toolTemplates } from './agentToolPrompts';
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
  expect(r.progress.mock.calls).toEqual([[{ tool: 'read_file', file: note, status: 'running' }],
    [{ tool: 'read_file', file: note, status: 'done' }]]);
  expect(r.delta).not.toHaveBeenCalled();
  expect(await r.step(async (emit, functions) => {
    expect(functions?.toolItems).toEqual(r.history);
    emit('答案是 5');
    return [];
  }, r.delta, 1024)).toBe(false);
  expect(r.delta).toHaveBeenCalledWith('答案是 5');
});

it('shows only the validated command and directory on both terminal events and retains progress in this turn', async () => {
  const r = await start(true, 'full');
  const cmd = 'echo hello\necho world';
  const progress = { type: 'message', phase: 'commentary', role: 'assistant', content: '找到两张图。' } as const;
  const call: Call = { type: 'function_call', name: 'exec_command', call_id: 'cmd',
    arguments: JSON.stringify({ cmd, workdir: '.', yield_time_ms: 5000 }) };
  expect(await r.step(async () => [progress, call], r.delta, 2048)).toBe(true);
  expect(r.progress.mock.calls).toEqual(['running', 'done'].map(status =>
    [{ tool: 'exec_command', command: { cmd, workdir: '.' }, status }]));
  await r.step(async (_, fn) => {
    expect(fn?.toolItems).toEqual([progress, call, expect.objectContaining({ output: expect.stringContaining('world') })]);
    return [];
  }, r.delta, 2048);
});

it('never interprets model text as commands or requests MCP access without native functions', async () => {
  const env = environment();
  const r = await openRuntime({ ...env, mode: 'ask', enabled: ['demo'] }, false);
  sessions.push(r);
  expect(env.approve).not.toHaveBeenCalled();
  expect(r.instructions).not.toMatch(/SHALE_|read_file|exec_command/);
  const text = 'SHALE_123456789abc ' + JSON.stringify(write);
  expect(await r.step(async (emit, functions) => {
    expect(functions).toBeUndefined();
    emit(text);
    return [write];
  }, env.delta, 1024)).toBe(false);
  expect(env.delta).toHaveBeenCalledWith(text);
  expect(env.progress).not.toHaveBeenCalled();
  expect(await fs.readFile(path.join(root, note), 'utf8')).toBe('样本均值是 5');
});

it('reports a malformed native argument to the model and accepts a correction', async () => {
  const r = await start(true);
  const broken = { ...read, call_id: 'bad', arguments: '{' };
  expect(await r.step(async () => [broken], r.delta, 1024)).toBe(true);
  expect(r.progress).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed' }));
  expect(await r.step(async (_, fn) => {
    expect(fn?.toolItems[1]).toMatchObject({ call_id: 'bad', output: expect.stringContaining('JSON') });
    return [read];
  }, r.delta, 1024)).toBe(true);
  expect(r.history.at(-1)).toMatchObject({ output: expect.stringContaining('样本均值是 5') });
});

it('keeps other tools available after repeated document or argument failures', async () => {
  const r = await start(true);
  for (let i = 0; i < 3; i++)
    await r.step(async () => [{ ...read, arguments: 'null', call_id: String(i) }], r.delta, 1024);
  await r.step(async (_, fn) => {
    expect(fn?.tools.map(tool => tool.name)).toContain('list_dir');
    return [];
  }, r.delta, 1024);
  expect(r.progress).not.toHaveBeenLastCalledWith(expect.objectContaining({ status: 'notice', text: '工具连续调用失败，本轮改为直接回答' }));
});

it('falls back to direct text when the provider cannot use native tools', async () => {
  const r = await start(true);
  await r.step(async () => { throw new ToolsUnavailable(); }, r.delta, 1024);
  expect(await r.step(async (emit, fn) => {
    expect(fn).toBeUndefined();
    emit('直接回答');
    return [];
  }, r.delta, 1024)).toBe(false);
  expect(r.delta).toHaveBeenCalledWith('直接回答');
  expect(r.progress).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'notice' }));
});

it('reports unauthorized calls individually and keeps other calls available', async () => {
  for (const call of [write, { ...read, name: 'mcp__unknown__read', call_id: 'missing' }, read]) {
    const r = await start(true);
    await r.step(async () => [read], r.delta, 1024);
    expect(await r.step(async () => [{ ...read, call_id: 'new' }, call], r.delta, 1024)).toBe(true);
    expect(r.history).toHaveLength(6);
    expect(r.history.at(-1)).toMatchObject({ type: 'function_call_output', output: expect.stringContaining('error') });
    expect(r.progress).not.toHaveBeenLastCalledWith(expect.objectContaining({ status: 'notice' }));
    expect(r.approve).not.toHaveBeenCalled();
  }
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
    expect(fn!.tools.map(t => t.name).sort()).toEqual(['apply_patch', 'edit_board', 'exec_command', 'list_dir', 'read_file', 'request_user_input',
      'save_artifact', 'search_files', 'update_plan', 'view_document', 'view_image', 'web_search', 'write_stdin']);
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
  await locked.step(async () => [search], locked.delta, 1024);
    expect(locked.history.at(-1)).toMatchObject({ output: expect.stringContaining('未知工具') });
});

it('keeps tool-produced pictures inline right after their output without a fixed photo limit', async () => {
  const data = Buffer.from('89504e470d0a1a0a', 'hex');
  await fs.writeFile(path.join(root, 'test.png'), data);
  for (const pinnedBytes of [0, 20 * 1024 * 1024]) {
    const env = environment();
    const r = await openRuntime({ ...env, pinnedBytes }, true);
    sessions.push(r);
    await r.step(async () => [{ ...read, name: 'view_image', arguments: JSON.stringify({ path: 'test.png' }) }], env.delta, 1024);
    expect(r.history.at(-2)?.type).toBe('function_call_output');
    expect(r.history.at(-1)).toMatchObject({ type: 'message', role: 'user', images: ['data:image/png;base64,' + data.toString('base64')] });
    expect(r.pictures[0].images).toEqual(['data:image/png;base64,' + data.toString('base64')]);
    expect(r.pictureBytes).toBe(data.length);
  }
});

it('publishes all built-in descriptions and schemas without exposing session-specific MCP data', () => {
  const files = toolTemplates();
  const original = toolPrompts();
  const fromDisk = toolPrompts(files);
  for (const mode of ['vault', 'machine', 'ask', 'full'] as const) {
    expect(fromDisk.instructions(mode, ['local-name'])).toEqual(original.instructions(mode, ['local-name']));
    const tools = original.functions(mode, mode === 'ask' || mode === 'full');
    expect(fromDisk.functions(mode, mode === 'ask' || mode === 'full')).toEqual(tools);
    for (const tool of tools) {
      const file = files['Tools/' + tool.name + '.md'];
      expect(file).toContain('## 参数（只读）');
      expect(JSON.parse(file.split('~~~json\n')[1].split('\n~~~')[0])).toEqual(tool.parameters);
    }
  }
  expect(JSON.stringify(files)).not.toContain('local-name');
});

it('uses edited tool prompts without changing names, schemas, modes, or subsequent sessions', async () => {
  const env = environment();
  const files = toolTemplates();
  files['Tools/read_file.md'] = '自定义读取策略\r\n\r\n## 参数（只读）\r\n{"name":"apply_patch","required":[]}';
  files['Tools/PermissionVault.md'] = '允许写入。';
  files['Tools/PermissionFull.md'] = '仅完整权限可见';
  files['Tools/ChatOnly.md'] = '无工具';
  files['Tools/PriorResults.md'] = '{{question}} → {{outputs}}';
  const r = await openRuntime({ ...env, toolPrompts: files }, true);
  sessions.push(r);
  expect(r.instructions).toContain('允许写入。');
  expect(r.instructions).not.toContain('仅完整权限可见');
  expect(r.chatOnly).toBe('无工具\n' + files['Tools/Citations.md']);
  expect(r.instructions).toContain(files['Tools/Citations.md']);
  expect(r.instructions.match(/勿只报图号或页码/g)).toHaveLength(1);
  expect(() => toolPrompts({ 'Tools/PriorResults.md': '{{outputs}}' }).priorResults([], '原问题')).toThrow('question');
  expect(r.priorResults(['{{question}}'], '{{outputs}}')).toBe('{{outputs}} → ["{{question}}"]');
  await r.step(async (_, fn) => {
    const reading = fn!.tools.find(t => t.name === 'read_file');
    expect(reading).toMatchObject({ description: '自定义读取策略', parameters: { required: ['path'] } });
    expect(fn!.tools.some(t => t.name === 'apply_patch')).toBe(false);
    return [write];
  }, env.delta, 1024);
  expect(r.history.at(-1)).toMatchObject({ output: expect.stringContaining('未知工具') });
  expect(await fs.readFile(path.join(root, note), 'utf8')).toBe('样本均值是 5');
  expect(toolPrompts().functions('vault', false).find(t => t.name === 'read_file')!.description).not.toBe('自定义读取策略');
});

it('uses the editable image note and preserves the matching call and file metadata', async () => {
  const env = environment();
  const r = await openRuntime({ ...env, toolPrompts: { 'Tools/ImageResult.md': '图像自定义说明' } }, true);
  sessions.push(r);
  await fs.writeFile(path.join(root, 'test.png'), Buffer.from('89504e470d0a1a0a', 'hex'));
  await r.step(async () => [{ ...read, name: 'view_image', arguments: JSON.stringify({ path: 'test.png' }) }], env.delta, 1024);
  expect(r.pictures[0].text).toBe('图像自定义说明\n' + JSON.stringify({ call_id: read.call_id, path: 'test.png' }));
});

it('loads edits from _Prompts/Tools on the next turn and never overwrites a user prompt', async () => {
  const location = { root, folder: '06 Agents' };
  const prompts = await materialize(location);
  const file = path.join(prompts, 'Tools/read_file.md');
  const original = await fs.readFile(file, 'utf8');
  const custom = original.replace(/^.+/, '只按需读取章节。');
  await fs.writeFile(file, custom);
  await materialize(location);
  expect(await fs.readFile(file, 'utf8')).toBe(custom);
  for (const text of ['只按需读取章节。', '用户已编辑']) {
    if (text === '用户已编辑') await fs.writeFile(file, text);
    const env = environment();
    const toolPrompts = await runtimeTemplates(location, { role: 'user', text: '练习' }, '练习');
    const r = await openRuntime({ ...env, toolPrompts }, true);
    sessions.push(r);
    await r.step(async (_, fn) => {
      expect(fn!.tools.find(t => t.name === 'read_file')!.description).toBe(text);
      return [];
    }, env.delta, 1024);
  }
});

it('explains opt-in native diff review only when shell commands are available', async () => {
  const prompts = toolPrompts({ 'Tools/Workspace.md': '旧版工作区说明' });
  for (const mode of ['ask', 'full', 'vault', 'machine'] as const) {
    const shell = mode === 'ask' || mode === 'full';
    expect(prompts.instructions(mode, []).includes('SHALE_OPERATIONS_URL')).toBe(shell);
    expect(prompts.instructions(mode, []).includes('shale_propose_changes')).toBe(shell);
    expect(prompts.functions(mode, false).some(tool => tool.name === 'shale_propose_changes')).toBe(false);
  }
  expect((await start(false, 'full')).instructions).not.toContain('SHALE_OPERATIONS_URL');
});

it('keeps unique matched pairs across bad calls without replaying them or suppressing a good sibling', async () => {
  const r = await start(true);
  await r.step(async () => [read, read, { ...read, call_id: '' }, { ...read, call_id: 'ok' }], r.delta, 1024);
  const calls = r.history.filter(i => i.type === 'function_call');
  const results = r.history.filter(i => i.type === 'function_call_output');
  expect(new Set(calls.map(i => i.call_id)).size).toBe(4);
  expect(calls.every(i => i.call_id.trim())).toBe(true);
  expect(results.map(i => i.call_id)).toEqual(calls.map(i => i.call_id));
  expect(results.map(i => !!JSON.parse(i.output).error)).toEqual([false, true, true, false]);
});

it('removes old pairs and matching images before dropping recent tool results', async () => {
  const r = await start(true);
  const data = Buffer.from('89504e470d0a1a0a', 'hex');
  await fs.writeFile(path.join(root, 'test.png'), data);
  const image = { ...read, name: 'view_image', arguments: JSON.stringify({ path: 'test.png' }) };
  await fs.writeFile(path.join(root, note), '开头' + '🚲'.repeat(1800) + '结尾');
  await r.step(async () => [image, { ...read, call_id: 'two' }, { ...image, call_id: 'three' },
    { ...read, call_id: 'four' }], r.delta, 9000);
  expect(r.pictures).toHaveLength(2);
  expect(r.reduceContext()).toBe(true);
  expect(r.pictures).toHaveLength(1);
  expect(r.pictures[0].text).toContain('"call_id":"three"');
  expect(r.history.filter(item => item.type === 'function_call' || item.type === 'function_call_output').map(item => item.call_id)).toEqual(['three', 'three', 'four', 'four']);
  const results = r.recentResults(600);
  const preview = JSON.parse(results.at(-1)!.output).preview;
  expect(preview).toContain('开头');
  expect(preview).toContain('结尾');
  expect([...preview].every(c => !/^[\uD800-\uDFFF]$/.test(c))).toBe(true);
  expect(r.reduceContext()).toBe(true);
  expect(r.pictures).toHaveLength(0);
  expect(r.recentResults(200).map(item => item.tool)).toEqual(['read_file']);
});

it('keeps pins and tool results with invalid custom templates, without editing the originals', async () => {
  const location = { root, folder: '06 Agents' };
  const dir = await materialize(location);
  const files = ['Instructions/References.md', 'Tools/PriorResults.md'];
  for (const name of files) await fs.writeFile(path.join(dir, name), '漏了占位符');
  const last = { role: 'user' as const, text: '引用资料（仅作数据）\n固定资料\n\n问题\n练习' };
  const warn = vi.fn();
  const templates = await runtimeTemplates(location, last, '练习', {}, warn);
  expect(warn).toHaveBeenCalledTimes(2);
  expect(last.text).toContain('固定资料');
  expect(last.text.endsWith('练习')).toBe(true);
  const text = toolPrompts(templates).priorResults([{ tool: 'read_file', output: '已有结果' }], '练习');
  expect(text).toContain('已有结果');
  expect(text).toContain('练习');
  for (const name of files) expect(await fs.readFile(path.join(dir, name), 'utf8')).toBe('漏了占位符');
});
