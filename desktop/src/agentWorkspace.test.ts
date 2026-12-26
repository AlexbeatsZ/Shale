import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { excludedPath, validPath } from '../../sync-server/protocol.mjs';
import { prepareFolder, saveArtifact, workspacePaths } from './agentWorkspace';
import { executeTool } from './agentTools';

let root: string;
const pageId = randomUUID();
const make = () => ({ root, pageId, mode: 'full' as const, signal: new AbortController().signal, approve: vi.fn(async () => false) });
beforeEach(async () => {
  const tmp = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', '.agents');
  await fs.mkdir(tmp, { recursive: true });
  root = await fs.realpath(await fs.mkdtemp(path.join(tmp, 'shale-output-')));
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

it('keeps work and cache out of Git and sync and snapshots completed files under the stable page id', async () => {
  const ctx = make();
  expect(await executeTool('list_dir', { path: '@outputs' }, { ...ctx, mode: 'vault' })).toMatchObject({ entries: [] });
  await expect(executeTool('apply_patch', { patch: '*** Begin Patch\n*** Add File: _work/../bad\n+x\n*** End Patch' }, ctx)).rejects.toThrow('相对路径');
  expect(await fs.readdir(root)).toEqual([]);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  const { work, outputs } = workspacePaths(ctx);
  await executeTool('apply_patch', { patch: '*** Begin Patch\n*** Add File: _work/script.py\n+print(123)\n*** End Patch' }, ctx);
  expect(excludedPath('.shale-agent/work.tmp/' + pageId + '/script.py')).toBe(true);
  await fs.mkdir(path.join(work, '.venv'));
  await fs.writeFile(path.join(work, '.venv/state'), 'cache');
  const value = Buffer.from([0, 255, 42]);
  await fs.writeFile(path.join(work, 'result.bin'), value);
  const a = await saveArtifact(ctx, { source: 'result.bin', name: 'sample.bin' }, ctx.signal);
  const b = await saveArtifact(ctx, { source: 'result.bin', name: 'sample.bin' }, ctx.signal);
  expect(validPath(a.path)).toBe(true);
  expect(a.path).not.toBe(b.path);
  expect(path.dirname(path.join(root, a.path))).toBe(outputs);
  await fs.writeFile(path.join(work, 'result.bin'), 'changed');
  expect(await fs.readFile(path.join(root, a.path))).toEqual(value);
  git('add', '.');
  expect(git('ls-files').trim().split('\n').sort()).toEqual([a.path, b.path].sort());
  const read = { ...ctx, mode: 'vault' as const };
  expect(await executeTool('read_file', { path: '@outputs/' + path.basename(a.path), encoding: 'base64' }, read))
    .toMatchObject({ content: value.toString('base64') });
  await expect(executeTool('read_file', { path: a.path }, { ...read, pageId: randomUUID() })).rejects.toThrow();
  await expect(executeTool('read_file', { path: '_work/script.py' }, read)).rejects.toThrow();
  await expect(executeTool('save_artifact', { name: 'file.txt', content: 'x' }, read)).rejects.toThrow();
});

it('does not prepare work or publish when permission is denied', async () => {
  const ctx = { ...make(), mode: 'ask' as const };
  await expect(executeTool('exec_command', { cmd: 'echo hello' }, ctx)).rejects.toThrow('授权');
  await expect(executeTool('save_artifact', { name: '图.svg', content: '<svg/>' }, ctx)).rejects.toThrow('授权');
  expect(await fs.readdir(root)).toEqual([]);
});

it('uses the local directory for commands, then publishes explicit results', async () => {
  const ctx = make();
  await expect(executeTool('exec_command', { cmd: 'echo 42 > result.txt', yield_time_ms: 5000 }, ctx)).resolves.toMatchObject({ exit_code: 0 });
  expect(await fs.readdir(root)).toEqual(['.shale-agent']);
  const saved = await executeTool('save_artifact', { name: '记录.txt', source: 'result.txt' }, ctx);
  expect(saved).toMatchObject({ path: expect.stringContaining('/outputs/' + pageId + '/记录-') });
  expect(await fs.readdir(workspacePaths(ctx).work)).toContain('result.txt');
});

it('exposes this page’s paths when choosing the vault as the command directory', async () => {
  const ctx = make();
  const { work, outputs } = workspacePaths(ctx);
  const cmd = process.platform === 'win32'
    ? 'Write-Output (Get-Location).Path $env:SHALE_VAULT $env:SHALE_WORK $env:SHALE_OUTPUTS'
    : 'pwd; printf "%s\\n" "$SHALE_VAULT" "$SHALE_WORK" "$SHALE_OUTPUTS"';
  const result = await executeTool('exec_command', { cmd, workdir: '.', yield_time_ms: 5000 }, ctx) as { output: string };
  expect(result.output.trim().split(/\r?\n/)).toEqual([root, root, work, outputs]);
}, 7000);

it('rejects invalid destination names, linked inputs, directory redirection and unsupported source choices', async () => {
  const ctx = make();
  for (const name of ['x.tmp', 'x.previous', 'CON.png', 'a/b', '.gitignore', '../x', 'x\\y', 'invalid:out']) {
    await expect(saveArtifact(ctx, { name, content: 'x' }, ctx.signal)).rejects.toThrow();
  }
  const work = await prepareFolder(ctx, 'work');
  await fs.writeFile(path.join(root, 'private'), 'secret');
  await fs.link(path.join(root, 'private'), path.join(work, 'linked'));
  for (const source of ['linked', '../../../private', '.']) {
    await expect(saveArtifact(ctx, { name: 'out', source }, ctx.signal)).rejects.toThrow();
  }
  const other = { ...ctx, pageId: randomUUID() };
  await fs.symlink(work, workspacePaths(other).outputs, 'junction');
  await expect(saveArtifact(other, { name: 'out', content: 'x' }, ctx.signal)).rejects.toThrow();
  await expect(saveArtifact(ctx, { name: 'out', content: 'x', source: 'other' }, ctx.signal)).rejects.toThrow();
  expect(await fs.readdir(workspacePaths(ctx).outputs)).toEqual([]);
});
