import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { simpleGit } from 'simple-git';

const fixture = vi.hoisted(() => ({ root: '', settings: { git: { enabled: true, autoCommitOnSave: true, authorName: 'Fixture', authorEmail: 'fixture@localhost', lfsPatterns: [] as string[], remote: '', branch: 'main', token: '' } } }));
vi.mock('./vaultFile.js', async importOriginal => ({ ...await importOriginal<typeof import('./vaultFile.js')>(), getVaultRoot: async () => fixture.root }));
vi.mock('./vaultMaintenance.js', () => ({ beginBackgroundVaultWrite: () => () => {} }));

let directory: string;
beforeEach(async () => {
  vi.resetModules();
  const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
  directory = await fs.mkdtemp(path.join(base, 'shale-sync-git-test-'));
  fixture.root = path.join(directory, 'vault'); await fs.mkdir(fixture.root);
  fixture.settings.git.remote = '';
  await fs.mkdir(path.join(fixture.root, '.shale'), { recursive: true });
  await fs.writeFile(path.join(fixture.root, '.shale/sync.jsonc'), JSON.stringify({ enabled: true, endpoints: ['http://127.0.0.1:18744'], token: 'fixture-only-git-token-0123456789-abcdef' }));
  await fs.writeFile(path.join(fixture.root, '.shale/git.jsonc'), JSON.stringify(fixture.settings.git));
  const client = simpleGit(fixture.root); await client.init();
  await client.raw(['symbolic-ref', 'HEAD', 'refs/heads/main']);
  await client.addConfig('user.name', 'Fixture'); await client.addConfig('user.email', 'fixture@localhost');
  await client.addConfig('commit.gpgsign', 'false');
});
afterEach(async () => {
  vi.useRealTimers();
  if (!path.resolve(directory).startsWith(path.join(os.tmpdir(), '.agents', 'shale-sync-git-test-'))) throw new Error('Unsafe fixture');
  await fs.rm(directory, { recursive: true, force: true });
});

// Real disk and Git fixtures share I/O with the 12 MiB transfer cases; match the packaged runner limit.
describe('Git as backup, not file transport', { timeout: 30000 }, () => {
  it('never records token-bearing connection files and untracks copies from earlier backups', async () => {
    const client = simpleGit(fixture.root);
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'note');
    await fs.writeFile(path.join(fixture.root, '.shale/math.jsonc'), '{}');
    await fs.writeFile(path.join(fixture.root, '.gitignore'), '!/.shale/sync.jsonc\n!/.shale/git.jsonc\n');
    // Earlier versions force-added both connection files.
    await client.add(['--force', '.']); await client.commit('earlier backup');
    const { commitAll } = await import('./git.js');
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'later');
    await commitAll(); await commitAll();
    const tracked = (await client.raw(['ls-files'])).split('\n');
    expect(tracked).toContain('.shale/math.jsonc');
    expect(tracked).not.toContain('.shale/sync.jsonc');
    expect(tracked).not.toContain('.shale/git.jsonc');
    expect(await client.raw(['grep', '-I', 'fixture-only-git-token', 'HEAD']).catch(() => '')).toBe('');
    const exclude = await fs.readFile(path.join(fixture.root, '.git/info/exclude'), 'utf8');
    expect(exclude.split('\n').filter(line => line.endsWith('sync.jsonc'))).toHaveLength(1);
    const { fileSyncPreferences } = await import('./fileSyncPreferences.js');
    expect(await fileSyncPreferences()).toMatchObject({ enabled: true, token: 'fixture-only-git-token-0123456789-abcdef' });
  });

  it('preserves both exact versions in branches without switching HEAD or changing the real index', async () => {
    const client = simpleGit(fixture.root);
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'original'); await client.add('.'); await client.commit('fixture initial');
    const head = await client.revparse('HEAD');
    await fs.writeFile(path.join(fixture.root, 'staged.md'), 'unrelated staging'); await client.add('staged.md');
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'dirty worktree');
    const index = await fs.readFile(path.join(fixture.root, '.git/index'));
    const local = path.join(directory, 'local'); const remote = path.join(directory, 'remote');
    await fs.writeFile(local, Buffer.from([0, 255, 128, 1])); await fs.writeFile(remote, Buffer.from([2, 0, 254]));
    const { recordSyncConflict } = await import('./git.js');
    const branches = await recordSyncConflict(fixture.root, { id: randomUUID(), files: [{ path: 'note.md', local, remote }] });
    expect(branches).toHaveLength(2); expect(await client.revparse('HEAD')).toBe(head);
    expect(await fs.readFile(path.join(fixture.root, '.git/index'))).toEqual(index);
    expect(await fs.readFile(path.join(fixture.root, 'note.md'), 'utf8')).toBe('dirty worktree');
    const objects = await Promise.all(branches.map(branch => client.raw(['rev-parse', `${branch}:note.md`])));
    expect(objects[0].trim()).toBe((await client.raw(['hash-object', '--no-filters', local])).trim());
    expect(objects[1].trim()).toBe((await client.raw(['hash-object', '--no-filters', remote])).trim());
    for (const branch of branches) {
      const files = await client.raw(['ls-tree', '-r', '--name-only', branch]);
      expect(files).not.toMatch(/\.shale\/(?:git|sync)\.jsonc/);
    }
  });

  it('supports first-use conflict branches without a HEAD commit', async () => {
    const local = path.join(directory, 'local'); await fs.writeFile(local, 'first local');
    const { recordSyncConflict } = await import('./git.js');
    const branches = await recordSyncConflict(fixture.root, { id: randomUUID(), files: [{ path: 'new.md', local, remote: null }] });
    expect(branches).toHaveLength(2); const client = simpleGit(fixture.root);
    expect(await client.show([`${branches[0]}:new.md`])).toBe('first local');
    expect((await client.raw(['ls-tree', '-r', branches[1]])).trim()).toBe('');
    await expect(client.revparse(['--verify', 'HEAD'])).rejects.toThrow();
  });

  it('never commits on save when native file sync is enabled', async () => {
    vi.useFakeTimers();
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'do not commit each save');
    const { scheduleAutoCommitOnSave } = await import('./git.js'); scheduleAutoCommitOnSave();
    await vi.advanceTimersByTimeAsync(6000);
    vi.useRealTimers();
    await expect(simpleGit(fixture.root).revparse(['--verify', 'HEAD'])).rejects.toThrow();
  });

  it('backs up periodically to a per-device branch without pulling remote work into the Vault', async () => {
    const remote = path.join(directory, 'remote.git'); await fs.mkdir(remote); await simpleGit(remote).init(true);
    fixture.settings.git.remote = remote;
    await fs.writeFile(path.join(fixture.root, '.shale/git.jsonc'), JSON.stringify(fixture.settings.git));
    await simpleGit(fixture.root).addRemote('origin', remote);
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'local backup');
    const git = await import('./git.js');
    expect((await git.sync()).ok).toBe(true);
    const branches = (await simpleGit(remote).raw(['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).trim().split('\n');
    expect(branches).toHaveLength(2); expect(branches).toContain('main');
    const backup = branches.find(branch => branch.startsWith('shale-backups/'))!; expect(backup).toBeDefined();
    await simpleGit(remote).raw(['symbolic-ref', 'HEAD', 'refs/heads/main']);
    const clone = path.join(directory, 'from-remote'); await simpleGit().clone(remote, clone);
    await expect(fs.access(path.join(clone, '.shale/sync.jsonc'))).rejects.toThrow();
    await expect(git.pull()).rejects.toThrow('仅用于备份'); await expect(git.clone()).rejects.toThrow('仅用于备份');
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'later backup'); expect((await git.sync()).ok).toBe(true);
    expect(await simpleGit(remote).show([`${backup}:note.md`])).toBe('later backup');
    const other = simpleGit(clone); await other.addConfig('user.name', 'Other'); await other.addConfig('user.email', 'other@localhost');
    await other.pull('origin', 'main', ['--ff-only']);
    await fs.writeFile(path.join(clone, 'other.md'), 'remote-only note'); await other.add('.'); await other.commit('other device'); await other.push('origin', 'main');
    const remoteHead = await simpleGit(remote).revparse('main');
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'divergent backup');
    const result = await git.sync(); expect(result.ok).toBe(true); expect(result.log.join('\n')).toContain('设备备份已保留');
    expect(await simpleGit(remote).revparse('main')).toBe(remoteHead);
    expect(await simpleGit(remote).show([`${backup}:note.md`])).toBe('divergent backup');
    await expect(fs.access(path.join(fixture.root, 'other.md'))).rejects.toThrow();
  });
});

async function useGitTransport() {
  const remote = path.join(directory, 'remote.git');
  await fs.mkdir(remote);
  await simpleGit(remote).init(true);
  fixture.settings.git.remote = remote;
  await fs.writeFile(path.join(fixture.root, '.shale/git.jsonc'), JSON.stringify(fixture.settings.git));
  await fs.writeFile(path.join(fixture.root, '.shale/sync.jsonc'), '{"enabled":false}');
  await simpleGit(fixture.root).addRemote('origin', remote);
  return simpleGit(remote);
}

async function diverge(files: Record<string, [local: string, remote: string]>) {
  const server = await useGitTransport();
  for (const name of Object.keys(files)) {
    const target = path.join(fixture.root, name);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'base\n');
  }
  const service = await import('./git.js');
  await service.commitAll();
  await service.push();
  const clone = path.join(directory, 'peer');
  await simpleGit().clone(fixture.settings.git.remote, clone, ['--branch', 'main']);
  const peer = simpleGit(clone);
  await peer.addConfig('user.name', 'Peer');
  await peer.addConfig('user.email', 'peer@localhost');
  await peer.addConfig('commit.gpgsign', 'false');
  for (const [name, [local, remote]] of Object.entries(files)) {
    await fs.writeFile(path.join(fixture.root, name), local);
    await fs.writeFile(path.join(clone, name), remote);
  }
  await peer.add('.');
  await peer.commit('Edit on peer');
  await peer.push('origin', 'main');
  return { service, server, client: simpleGit(fixture.root) };
}

describe('Git file transport', { timeout: 30000 }, () => {
  it('leaves an aged external index lock alone during status and failed commits', async () => {
    const service = await import('./git.js');
    const file = path.join(fixture.root, '.git', 'index.lock');
    const lock = await fs.open(file, 'wx');
    try {
      await lock.writeFile('held by another Git process');
      const old = new Date(Date.now() - 60_000);
      await fs.utimes(file, old, old);
      await expect(service.status()).resolves.toMatchObject({ isRepo: true });
      await expect(service.commitAll()).rejects.toThrow(/index\.lock/);
      expect(await fs.readFile(file, 'utf8')).toBe('held by another Git process');
    } finally {
      await lock.close();
      await fs.unlink(file);
    }
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'saved after lock release');
    await expect(service.commitAll()).resolves.toContain('Committed');
  });

  it('stops before pushing when the remote branch cannot be pulled', async () => {
    const remote = await useGitTransport();
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'local note');
    const service = await import('./git.js');
    const result = await service.sync();
    expect(result.ok).toBe(false);
    expect(result.log).toEqual([expect.stringContaining('Committed'), expect.stringContaining('Pull failed:')]);
    expect(await remote.raw(['for-each-ref', '--format=%(refname)', 'refs/heads'])).toBe('');
  });

  it('leaves mixed conflicts and subsequent manual staging intact across sync attempts', async () => {
    const config = '.shale/callouts.jsonc';
    const snippet = '.shale/snippets/custom.js';
    const workspace = '.shale/workspace.json';
    const { service, server, client } = await diverge({
      [config]: ['{"local":true}\n', '{"remote":true}\n'],
      [snippet]: ['const local = true;\n', 'const remote = true;\n'],
      [workspace]: ['{"layout":"local"}\n', '{"layout":"peer"}\n'],
      '.gitattributes': ['*.md text\n', '*.md -text\n'],
    });
    const peerHead = await server.revparse('main');
    const result = await service.sync();
    expect(result.ok).toBe(false);
    expect(result.log.join('\n')).toContain('Conflicts need manual resolution');
    expect((await service.status()).conflicted.sort()).toEqual(['.gitattributes', config, snippet, workspace].sort());
    expect(await client.show([`:2:${config}`])).toBe('{"local":true}\n');
    expect(await client.show([`:3:${config}`])).toBe('{"remote":true}\n');
    expect(await client.revparse('MERGE_HEAD')).toBe(peerHead);
    const localHead = await client.revparse('HEAD');

    await fs.writeFile(path.join(fixture.root, config), '{"manual":true}\n');
    await client.add(config);
    await expect(service.commitAll()).rejects.toThrow('Conflicts need manual resolution');
    expect((await service.sync()).ok).toBe(false);
    expect(await client.show([`:${config}`])).toBe('{"manual":true}\n');
    expect(await client.revparse('MERGE_HEAD')).toBe(peerHead);

    await client.raw(['checkout', '--ours', '--', snippet, workspace, '.gitattributes']);
    await client.add([snippet, workspace, '.gitattributes']);
    expect((await service.sync()).log.join('\n')).toContain('Finish or abort the current Git merge');
    expect(await client.revparse('MERGE_HEAD')).toBe(peerHead);
    expect(await client.revparse('HEAD')).toBe(localHead);
    expect(await server.revparse('main')).toBe(peerHead);

    await client.raw(['commit', '--no-edit']);
    expect((await service.sync()).ok).toBe(true);
    expect(await server.show([`main:${config}`])).toBe('{"manual":true}\n');
  });

  it('publishes a completed merge when conflicts are confined to generated workspace snapshots', async () => {
    const workspace = '.shale/workspace.json';
    const mobileWorkspace = '.shale/workspace-mobile.json';
    const { service, server, client } = await diverge({
      [workspace]: ['{"layout":"local"}\n', '{"layout":"peer"}\n'],
      [mobileWorkspace]: ['{"layout":"mobile local"}\n', '{"layout":"mobile peer"}\n'],
    });
    await fs.unlink(path.join(fixture.root, mobileWorkspace));
    const result = await service.sync();
    expect(result.ok, result.log.join('\n')).toBe(true);
    expect(result.log).toContain('Pulled (auto-resolved generated-file conflicts)');
    expect(await client.raw(['rev-list', '--parents', '-1', 'HEAD']).then(line => line.trim().split(' '))).toHaveLength(3);
    expect(await server.show([`main:${workspace}`])).toBe('{"layout":"local"}\n');
    await expect(server.show([`main:${mobileWorkspace}`])).rejects.toThrow();
    expect((await server.raw(['ls-tree', '-r', '--name-only', 'main'])).split('\n')).not.toContain('.shale/sync.jsonc');
  });

  it('does not report a generated workspace merge as successful if its commit is rejected', async () => {
    const { service, server, client } = await diverge({ '.shale/workspace.json': ['local\n', 'peer\n'] });
    await service.commitAll();
    const peerHead = await server.revparse('main');
    const hooks = path.join(fixture.root, '.git', 'hooks');
    await fs.mkdir(hooks, { recursive: true });
    await fs.writeFile(path.join(hooks, 'pre-commit'), '#!/bin/sh\necho fixture-reject-merge >&2\nexit 1\n', { mode: 0o755 });
    const result = await service.sync();
    expect(result.ok).toBe(false);
    expect(result.log).toEqual(['Nothing to commit', expect.stringContaining('fixture-reject-merge')]);
    expect(await client.revparse('MERGE_HEAD')).toBe(peerHead);
    expect(await server.revparse('main')).toBe(peerHead);
  });
});
