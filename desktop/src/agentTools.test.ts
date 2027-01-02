import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { closeTerminals, executeTool, toolsFor } from './agentTools';

let base: string, root: string, outside: string;
const approval = vi.fn(async (_description: string) => false);
const ctx = (mode: Parameters<typeof toolsFor>[0]) => ({
  mode, root, pageId: 'aaaaaaaa-1111-2222-3333-000000000000', signal: new AbortController().signal, approve: approval,
});
beforeEach(async () => {
  approval.mockReset();
  const temp = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', '.agents');
  await fs.mkdir(temp, { recursive: true });
  base = await fs.realpath(await fs.mkdtemp(path.join(temp, 'agent-tools-')));
  root = path.join(base, 'vault');
  outside = path.join(base, 'outside.txt');
  await fs.mkdir(path.join(root, '子目录'), { recursive: true });
  await fs.writeFile(path.join(root, '子目录/笔记.md'), '甲乙丙丁');
  await fs.writeFile(path.join(root, 'note.txt'), '二级 ABCdef');
  await fs.writeFile(outside, 'outside');
});
afterEach(async () => { await fs.rm(base, { recursive: true, force: true }); });

it('gates tools at discovery and at dispatch, validates input independently', async () => {
  expect(toolsFor('ask')).toHaveLength(8);
  expect(toolsFor('full').map(t => t.name).sort()).toEqual(['apply_patch', 'edit_board', 'exec_command', 'list_dir', 'read_file', 'save_artifact', 'search_files', 'write_stdin']);
  for (const mode of ['vault', 'machine'] as const) {
    expect(toolsFor(mode).map(t => t.name)).toEqual(['list_dir', 'search_files', 'read_file']);
    for (const name of ['apply_patch', 'edit_board', 'exec_command', 'write_stdin', 'save_artifact', 'unknown'])
      await expect(executeTool(name, {}, ctx(mode))).rejects.toThrow('权限');
  }
  await expect(executeTool('read_file', { path: outside, mode: 'full' }, ctx('vault'))).rejects.toThrow('参数');
  await expect(executeTool('list_dir', { limit: -1 }, ctx('machine'))).rejects.toThrow('参数');
});

it('rejects traversal and linked directories in vault while allowing absolute local paths on machine', async () => {
  await fs.symlink(base, path.join(root, 'alias'), 'junction');
  for (const name of [outside, '../outside.txt', 'alias/outside.txt'])
    await expect(executeTool('read_file', { path: name }, ctx('vault'))).rejects.toThrow();
  await expect(executeTool('list_dir', { path: 'alias' }, ctx('vault'))).rejects.toThrow();
  await expect(executeTool('search_files', { query: 'outside' }, ctx('vault'))).resolves.toMatchObject({ entries: [] });
  await expect(executeTool('read_file', { path: outside }, ctx('machine'))).resolves.toMatchObject({ content: 'outside' });
  await expect(executeTool('read_file', { path: pathToFileURL(outside).href }, ctx('machine'))).resolves.toMatchObject({ content: 'outside' });
});

it('paginates across UTF-8 boundaries and finds nested files and snippets', async () => {
  const v = ctx('vault'), name = '子目录/笔记.md';
  await expect(executeTool('read_file', { path: name, limit: 5 }, v)).resolves.toMatchObject({ content: '甲', next: 3 });
  await expect(executeTool('read_file', { path: name, offset: 3 }, v)).resolves.toMatchObject({ content: '乙丙丁' });
  await expect(executeTool('read_file', { path: name, encoding: 'base64' }, v)).resolves.toMatchObject({ content: Buffer.from('甲乙丙丁').toString('base64') });
  await expect(executeTool('list_dir', { limit: 1 }, v)).resolves.toMatchObject({ next: 1 });
  await expect(executeTool('search_files', { query: '甲乙' }, v)).resolves.toMatchObject({ entries: [{ path: name, snippet: '甲乙丙丁' }] });
  await expect(executeTool('search_files', { query: 'abc' }, v)).resolves.toMatchObject({ entries: [{ path: 'note.txt' }] });
});

const patch = (body: string) => ({ patch: '*** Begin Patch\n' + body + '\n*** End Patch' });
const windows = process.platform === 'win32';

it('asks once per patch and command before writing anything', async () => {
  const ask = ctx('ask');
  const change = patch('*** Update File: ' + outside + '\n@@\n-outside\n+inside');
  await expect(executeTool('apply_patch', change, ask)).rejects.toThrow('授权');
  await expect(executeTool('exec_command', { cmd: 'echo hello' }, ask)).rejects.toThrow('授权');
  expect(await fs.readFile(outside, 'utf8')).toBe('outside');
  approval.mockResolvedValueOnce(true);
  await executeTool('apply_patch', change, ask);
  expect(await fs.readFile(outside, 'utf8')).toBe('inside');
  expect(approval).toHaveBeenCalledTimes(3);
  expect(approval).toHaveBeenLastCalledWith(expect.stringContaining(outside));
});

it('applies multi-file changes with ordered hunks, rename, deletion, CRLF and literal dollar signs', async () => {
  const full = ctx('full');
  await fs.writeFile(path.join(root, 'old.md'), '一\r\n二\r\n三\r\n四\r\n');
  const changes = patch([
    '*** Update File: old.md', '*** Move to: 新名字.md', '@@ 一', '-二', '+$$', '@@', ' 三', '-四', '+五', '*** End of File',
    '*** Add File: 新建/文件.md', '+今天', '+', '+好', '*** Delete File: note.txt',
  ].join('\n'));
  await expect(executeTool('apply_patch', changes, full)).resolves.toMatchObject({ applied: true });
  expect(await fs.readFile(path.join(root, '新名字.md'), 'utf8')).toBe('一\r\n$$\r\n三\r\n五\r\n');
  expect(await fs.readFile(path.join(root, '新建/文件.md'), 'utf8')).toBe('今天\n\n好\n');
  expect((await fs.readdir(root)).sort()).toEqual(['子目录', '新名字.md', '新建'].sort());
  expect(approval).not.toHaveBeenCalled();
});

it('preflights every patch and rolls back earlier files if a later publish fails', async () => {
  const full = ctx('full');
  const initial = '*** Update File: note.txt\n@@\n-二级 ABCdef\n+changed\n';
  const perform = (tail: string) => executeTool('apply_patch', patch(initial + tail), full);
  await expect(perform('*** Add File: 子目录/笔记.md\n+new')).rejects.toThrow('已存在');
  await expect(perform('*** Delete File: ./note.txt')).rejects.toThrow('重复');
  await expect(perform('*** Update File: 子目录/笔记.md\n@@\n-missing\n+new')).rejects.toThrow('匹配');
  const rename = fs.rename;
  const mock = vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (String(to).endsWith('笔记.md')) throw Error('simulated write failure');
    await rename(from, to);
  });
  try {
    await expect(perform('*** Add File: extra.txt\n+new\n*** Update File: 子目录/笔记.md\n@@\n-甲乙丙丁\n+new')).rejects.toThrow('simulated');
  } finally { mock.mockRestore(); }
  expect(await fs.readFile(path.join(root, 'note.txt'), 'utf8')).toBe('二级 ABCdef');
  expect(await fs.readFile(path.join(root, '子目录/笔记.md'), 'utf8')).toBe('甲乙丙丁');
  expect((await fs.readdir(root)).sort()).toEqual(['note.txt', '子目录']);
  expect(await fs.readdir(path.join(root, '子目录'))).toEqual(['笔记.md']);
});

it('runs in a chosen directory and limits tokens, lifetime and cancellation', async () => {
  const full = ctx('full');
  const cmd = windows ? 'Get-Content outside.txt' : 'cat outside.txt';
  await expect(executeTool('exec_command', { workdir: base, cmd, yield_time_ms: 5000 }, full)).resolves.toMatchObject({
    exit_code: 0, timedOut: false, output: expect.stringContaining('outside'),
  });
  const noisy = windows ? '"a" * 20000' : 'printf "%20000s" x';
  await expect(executeTool('exec_command', { cmd: noisy, max_output_tokens: 4, yield_time_ms: 5000 }, full))
    .resolves.toMatchObject({ truncated: true });
  const slow = windows ? 'Start-Sleep 10' : 'sleep 10';
  await expect(executeTool('exec_command', { cmd: slow, timeout_ms: 120, yield_time_ms: 5000 }, full))
    .resolves.toMatchObject({ timedOut: true });
  const controller = new AbortController();
  const running = executeTool('exec_command', { cmd: slow }, { ...full, signal: controller.signal });
  setTimeout(() => controller.abort(), 100);
  await expect(running).rejects.toThrow();
  expect(approval).not.toHaveBeenCalled();
}, 15000);

it('retains interactive commands across polls, scopes ids to one turn and rechecks each input', async () => {
  const ask = ctx('ask');
  approval.mockResolvedValueOnce(true);
  const cmd = windows ? 'Write-Output "ready"; $line = [Console]::ReadLine(); Write-Output "received $line"'
    : 'echo ready; read -r line; echo "received $line"';
  const start = await executeTool('exec_command', { cmd, yield_time_ms: 0 }, ask) as { session_id: number };
  const poll = { session_id: start.session_id, chars: '', yield_time_ms: 50 };
  expect(start.session_id).toBeGreaterThan(0);
  try {
    await expect(executeTool('write_stdin', poll, ctx('full'))).rejects.toThrow('不存在');
    let output = '';
    await vi.waitFor(async () => {
      const part = await executeTool('write_stdin', poll, ask) as { output: string };
      output += part.output;
      expect(output).toContain('ready');
    }, { timeout: 5000 });
    expect(approval).toHaveBeenCalledTimes(1);
    await expect(executeTool('write_stdin', { ...poll, chars: 'no\n' }, ask)).rejects.toThrow('授权');
    approval.mockResolvedValueOnce(true);
    await expect(executeTool('write_stdin', { ...poll, chars: 'yes\n', yield_time_ms: 5000 }, ask))
      .resolves.toMatchObject({ exit_code: 0, output: expect.stringContaining('received yes') });
    expect(approval).toHaveBeenCalledTimes(3);
    await expect(executeTool('write_stdin', poll, ask)).rejects.toThrow('不存在');
  } finally { await closeTerminals(ask.signal); }
}, 12000);

it('cancels persistent sessions on interrupt and turn close', async () => {
  const full = ctx('full');
  const cmd = windows ? 'Start-Sleep 60' : 'sleep 60';
  const launch = () => executeTool('exec_command', { cmd, yield_time_ms: 5 }, full) as Promise<{session_id: number}>;
  const first = await launch(), second = await launch();
  try {
    const stopped = await executeTool('write_stdin', { session_id: first.session_id, chars: '\u0003', yield_time_ms: 5000 }, full);
    expect(stopped).not.toHaveProperty('session_id');
  } finally { await closeTerminals(full.signal); }
  await expect(executeTool('write_stdin', { session_id: second.session_id, chars: '' }, full)).rejects.toThrow('不存在');
}, 12000);

it('allows EOF and reports a nonzero process exit without another session id', async () => {
  const full = ctx('full');
  const cmd = windows ? '[Console]::In.ReadToEnd(); exit 7' : 'cat; exit 7';
  const start = await executeTool('exec_command', { cmd, yield_time_ms: 0 }, full) as { session_id: number };
  try {
    const send = (chars: string, wait: number) => executeTool('write_stdin', {
      session_id: start.session_id, chars, yield_time_ms: wait,
    }, full);
    await send('finish\n', 0);
    const end = await send('\u0004', 5000);
    expect(end).toMatchObject({ exit_code: 7, output: expect.stringContaining('finish') });
    expect(end).not.toHaveProperty('session_id');
  } finally { await closeTerminals(full.signal); }
}, 7000);
