import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executeTool, toolsFor } from './agentTools';

let base: string, root: string, outside: string;
const approval = vi.fn(async (_description: string) => false);
const ctx = (mode: Parameters<typeof toolsFor>[0]) => ({
  mode, root, pageId: 'aaaaaaaa-1111-2222-3333-000000000000', signal: new AbortController().signal, approve: approval,
});
beforeEach(async () => {
  approval.mockReset();
  const temp = path.join(os.tmpdir(), '.agents');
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
  expect(toolsFor('ask')).toHaveLength(7);
  expect(toolsFor('full')).toEqual(toolsFor('ask'));
  for (const mode of ['vault', 'machine'] as const) {
    expect(toolsFor(mode).map(t => t.name)).toEqual(['list_dir', 'search_files', 'read_file']);
    for (const name of ['write_file', 'edit_file', 'run_command', 'save_artifact', 'unknown'])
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

it('asks first for each action and preserves existing files when denied', async () => {
  const ask = ctx('ask');
  await expect(executeTool('write_file', { path: outside, content: 'new', overwrite: true }, ask)).rejects.toThrow('授权');
  await expect(executeTool('run_command', { command: 'echo hello' }, ask)).rejects.toThrow('授权');
  expect(await fs.readFile(outside, 'utf8')).toBe('outside');
  approval.mockResolvedValueOnce(true);
  await executeTool('edit_file', { path: outside, old_text: 'out', new_text: 'in' }, ask);
  expect(await fs.readFile(outside, 'utf8')).toBe('inside');
  expect(approval).toHaveBeenCalledTimes(3);
  expect(approval).toHaveBeenLastCalledWith(expect.stringContaining(outside));
});

it('creates, refuses accidental overwrite and performs literal unique replacements in full mode', async () => {
  const full = ctx('full'), file = { path: 'sub/file.txt', content: 'two two' };
  await executeTool('write_file', file, full);
  await expect(executeTool('write_file', file, full)).rejects.toThrow('存在');
  await expect(executeTool('edit_file', { path: file.path, old_text: 'two', new_text: 'three' }, full)).rejects.toThrow('匹配');
  await executeTool('write_file', { ...file, overwrite: true, content: 'one' }, full);
  await executeTool('edit_file', { path: file.path, old_text: 'one', new_text: '$$' }, full);
  expect(await fs.readFile(path.join(root, file.path), 'utf8')).toBe('$$');
  expect(approval).not.toHaveBeenCalled();
});

it('runs locally in the chosen directory with bounded output and stops on timeout or cancellation', async () => {
  const full = ctx('full');
  const command = process.platform === 'win32' ? 'Get-Content outside.txt' : 'cat outside.txt';
  await expect(executeTool('run_command', { cwd: base, command }, full)).resolves.toMatchObject({
    exitCode: 0, timedOut: false, output: expect.stringContaining('outside'),
  });
  const noisy = process.platform === 'win32' ? '"a" * 20000' : 'printf "%20000s" x';
  await expect(executeTool('run_command', { command: noisy }, full)).resolves.toMatchObject({ truncated: true });
  const slow = process.platform === 'win32' ? 'Start-Sleep 10' : 'sleep 10';
  await expect(executeTool('run_command', { command: slow, timeout_ms: 120 }, full)).resolves.toMatchObject({ timedOut: true });
  const controller = new AbortController();
  const running = executeTool('run_command', { command: slow }, { ...full, signal: controller.signal });
  setTimeout(() => controller.abort(), 100);
  await expect(running).rejects.toThrow();
  expect(approval).not.toHaveBeenCalled();
}, 10000);
