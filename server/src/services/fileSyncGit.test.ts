import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { simpleGit } from 'simple-git';
import express from 'express';
import type { WebSocket } from 'ws';
import chokidar from 'chokidar';

const fixture = vi.hoisted(() => ({ root: '', settings: { git: { enabled: true, autoCommitOnSave: true, authorName: 'Fixture', authorEmail: 'fixture@localhost', lfsPatterns: [] as string[], remote: '', branch: 'main', token: '' } } }));
vi.mock('./settings.js', () => ({ getSettings: async () => ({ vault: { path: fixture.root } }) }));

let directory: string;
let temporaryBase: string;
beforeEach(async () => {
  vi.resetModules();
  const base = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', '.agents');
  await fs.mkdir(base, { recursive: true });
  temporaryBase = await fs.realpath(base);
  directory = await fs.mkdtemp(path.join(temporaryBase, 'shale-sync-git-test-'));
  fixture.root = path.join(directory, 'vault'); await fs.mkdir(fixture.root);
  vi.stubEnv('DATA_DIR', path.join(directory, 'app-data'));
  vi.stubEnv('VAULT_PATH', fixture.root);
  fixture.settings.git.remote = '';
  fixture.settings.git.token = '';
  fixture.settings.git.branch = 'main';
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
  vi.unstubAllEnvs();
  if (path.dirname(directory) !== temporaryBase || !path.basename(directory).startsWith('shale-sync-git-test-')) throw new Error('Unsafe fixture');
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

  it('honors commit on save with file sync enabled', async () => {
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'save this version');
    const { scheduleAutoCommitOnSave } = await import('./git.js');
    scheduleAutoCommitOnSave();
    await expect.poll(() => simpleGit(fixture.root).show(['HEAD:note.md']).catch(() => ''), {
      interval: 300, timeout: 15000,
    }).toBe('save this version');
  });

  it('backs up periodically to a per-device branch without pulling remote work into the Vault', async () => {
    const remote = path.join(directory, 'remote.git'); await fs.mkdir(remote); await simpleGit(remote).init(true);
    fixture.settings.git.remote = remote;
    await fs.writeFile(path.join(fixture.root, '.shale/git.jsonc'), JSON.stringify(fixture.settings.git));
    const local = simpleGit(fixture.root);
    await fs.writeFile(path.join(fixture.root, 'already.md'), 'existing version');
    await local.add('already.md'); await local.commit('Existing version before origin');
    const originalHead = await local.revparse('HEAD');
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'local backup');
    const git = await import('./git.js');
    expect((await git.sync()).ok).toBe(true);
    const branches = (await simpleGit(remote).raw(['for-each-ref', '--format=%(refname:short)', 'refs/heads'])).trim().split('\n');
    expect(branches).toHaveLength(2); expect(branches).toContain('main');
    const backup = branches.find(branch => branch.startsWith('shale-backups/'))!; expect(backup).toBeDefined();
    for (const branch of [backup, 'main']) {
      expect((await simpleGit(remote).raw(['merge-base', originalHead, branch])).trim()).toBe(originalHead);
    }
    await simpleGit(remote).raw(['symbolic-ref', 'HEAD', 'refs/heads/main']);
    const clone = path.join(directory, 'from-remote'); await simpleGit().clone(remote, clone);
    await expect(fs.access(path.join(clone, '.shale/sync.jsonc'))).rejects.toThrow();
    await expect(git.clone()).rejects.toThrow('Vault 已有文件');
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
    await expect(git.pull()).resolves.toContain('Pulled:');
    expect(await fs.readFile(path.join(fixture.root, 'other.md'), 'utf8')).toBe('remote-only note');
  });
});

async function useGitTransport() {
  const remote = path.join(directory, 'remote.git');
  await fs.mkdir(remote);
  await simpleGit(remote).init(true);
  fixture.settings.git.remote = remote;
  await fs.writeFile(path.join(fixture.root, '.shale/git.jsonc'), JSON.stringify(fixture.settings.git));
  await fs.writeFile(path.join(fixture.root, '.shale/sync.jsonc'), '{"enabled":false}');
  return simpleGit(remote);
}

async function cloneFixture(files: Record<string, string> = { 'notes/note.md': 'remote note' }) {
  const bare = await useGitTransport();
  const source = path.join(directory, 'clone-source');
  await fs.mkdir(source);
  const author = simpleGit(source);
  await author.init();
  await author.raw(['symbolic-ref', 'HEAD', 'refs/heads/main']);
  await author.addConfig('user.name', 'Fixture'); await author.addConfig('user.email', 'fixture@localhost');
  await author.addConfig('commit.gpgsign', 'false');
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(source, relative);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  await author.add('.'); await author.commit('Remote fixture');
  await author.addRemote('origin', fixture.settings.git.remote); await author.push('origin', 'main');
  await fs.rm(path.join(fixture.root, '.git'), { recursive: true });
  return { bare, author };
}

async function withCloneEndpoint(work: (request: () => Promise<Response>) => Promise<void>) {
  const { gitRouter } = await import('../routes/git.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { guardVaultMutations } = await import('./vaultMaintenance.js');
  const { vaultConfigurationIdentity } = await import('./vaultConfiguration.js');
  const { vault } = await vaultConfigurationIdentity();
  const app = express();
  app.use(guardVaultMutations, express.json());
  app.use('/api/git', gitRouter);
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Fixture port unavailable');
    await work(() => fetch(`http://127.0.0.1:${address.port}/api/git/clone`, { method: 'POST', headers: { 'X-Vault-Identity': vault } }));
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

describe('Git clone into a new Vault', { timeout: 30000 }, () => {
  it('clones through the normal route and indexes the checkout while preserving configuration and local layout', async () => {
    const layout = '.shale/workspace.json';
    const note = 'notes/New note.md';
    const { author } = await cloneFixture({ [note]: '# Remote note', [layout]: '{"layout":"remote"}' });
    await fs.writeFile(path.join(fixture.root, layout), '{"layout":"local"}');
    const gitPath = path.join(fixture.root, '.shale/git.jsonc');
    const syncPath = path.join(fixture.root, '.shale/sync.jsonc');
    const gitConfig = '// save in Settings\n' + await fs.readFile(gitPath, 'utf8');
    await fs.writeFile(syncPath, JSON.stringify({ enabled: true, endpoints: ['http://127.0.0.1:18744'], token: 'fixture-only-git-token-0123456789-abcdef' }));
    const syncConfig = await fs.readFile(syncPath);
    await fs.writeFile(gitPath, gitConfig);
    const { bindMaintenanceClients, maintenanceClientMessage } = await import('./vaultMaintenance.js');
    const { enableFileUpdates, queueFileUpdate } = await import('./fileupdates.js');
    const { setBroadcaster } = await import('./realtime.js');
    const events: string[] = [];
    const client = { readyState: 1, send(raw: string) {
      const message = JSON.parse(raw);
      events.push(message.phase);
      if (message.phase === 'prepare') maintenanceClientMessage(client as WebSocket, { ...message, type: 'maintenance-ack', blockers: [] });
    } };
    bindMaintenanceClients(() => [client as WebSocket]);
    enableFileUpdates();
    setBroadcaster(message => {
      const event = message as { type?: string; path?: string; indexed?: boolean };
      if (event.type === 'fs' && event.path === note && event.indexed) events.push('indexed');
    });
    const watcher = chokidar.watch(fixture.root, { ignoreInitial: true, ignored: /[/\\]\.git(?:[/\\]|$)/ });
    watcher.on('add', absolute => void queueFileUpdate(path.relative(fixture.root, absolute), 'add'));
    try {
      await new Promise<void>(resolve => watcher.once('ready', resolve));
      await withCloneEndpoint(async request => {
        const response = await request();
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ isRepo: true, branch: 'main', remote: fixture.settings.git.remote });
      });
      expect(await fs.readFile(path.join(fixture.root, note), 'utf8')).toBe('# Remote note');
      expect(await fs.readFile(path.join(fixture.root, layout), 'utf8')).toBe('{"layout":"local"}');
      expect(await fs.readFile(gitPath, 'utf8')).toBe(gitConfig);
      expect(await fs.readFile(syncPath)).toEqual(syncConfig);
      expect(await simpleGit(fixture.root).revparse('HEAD')).toBe(await author.revparse('HEAD'));
      const local = simpleGit(fixture.root);
      expect((await local.raw(['check-ignore', '.shale/git.jsonc', '.shale/sync.jsonc'])).trim().split('\n')).toHaveLength(2);
      await vi.waitFor(() => expect(events).toEqual(['prepare', 'release', 'indexed']));
    } finally {
      await watcher.close();
      bindMaintenanceClients(() => []);
      setBroadcaster(() => {});
    }
  });

  it('refuses existing notes, tracked credentials, and a missing remote branch without writing into the Vault', async () => {
    const { author } = await cloneFixture({ 'note.md': 'remote', '.shale/git.jsonc': '{}\n' });
    const { clone } = await import('./git.js');
    const existing = path.join(fixture.root, 'note.md');
    const config = path.join(fixture.root, '.shale/git.jsonc');
    const original = await fs.readFile(config);
    await fs.writeFile(existing, 'local note');
    await expect(clone()).rejects.toThrow('Vault 已有文件或目录');
    expect(await fs.readFile(existing, 'utf8')).toBe('local note');
    await fs.unlink(existing);
    await expect(clone()).rejects.toThrow('Git 仓库跟踪了连接配置');
    expect(await fs.readdir(fixture.root)).toEqual(['.shale']);
    expect(await fs.readFile(config)).toEqual(original);
    await fs.writeFile(config, JSON.stringify({ ...fixture.settings.git, branch: 'missing-branch' }));
    await expect(clone()).rejects.toThrow('missing-branch');
    expect(await fs.readdir(fixture.root)).toEqual(['.shale']);
    expect(await author.revparse('HEAD')).toBeTruthy();
  });

  it('keeps a concurrent file and rolls back only unchanged files from a failed publication', async () => {
    await cloneFixture({ 'a-mine.md': 'clone', 'b-edited.md': 'clone', 'c-collision.md': 'clone' });
    const { clone } = await import('./git.js');
    const changed = path.join(fixture.root, 'b-edited.md');
    const collision = path.join(fixture.root, 'c-collision.md');
    const open = fs.open.bind(fs);
    vi.spyOn(fs, 'open').mockImplementation(async (file, flags, mode) => {
      if (file === collision && flags === 'wx') {
        await fs.writeFile(changed, 'changed by another writer');
        await fs.writeFile(collision, 'created by another writer', { flag: 'wx' });
      }
      return open(file, flags, mode);
    });
    await expect(clone()).rejects.toThrow('克隆期间 Vault 出现了同名');
    expect(await fs.readdir(fixture.root)).toEqual(['.shale', 'b-edited.md', 'c-collision.md']);
    expect(await fs.readFile(changed, 'utf8')).toBe('changed by another writer');
    expect(await fs.readFile(collision, 'utf8')).toBe('created by another writer');
  });

  it('rejects a stale Vault identity when the Vault switches during temporary clone preparation', async () => {
    await cloneFixture();
    const original = fixture.root;
    const other = path.join(directory, 'different-vault');
    await fs.mkdir(other);
    const mkdtemp = fs.mkdtemp.bind(fs);
    vi.spyOn(fs, 'mkdtemp').mockImplementation(async (...args: Parameters<typeof fs.mkdtemp>) => {
      const result = await mkdtemp(...args);
      if (String(args[0]).endsWith('shale-git-clone-')) fixture.root = other;
      return result;
    });
    await withCloneEndpoint(async request => {
      const response = await request();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'VAULT_CHANGED' });
    });
    expect(await fs.readdir(original)).toEqual(['.shale']);
    expect(await fs.readdir(other)).toEqual([]);
  });
});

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
  it('configures a missing origin through initialization while preserving the local branch and commits', async () => {
    await useGitTransport();
    const service = await import('./git.js');
    const local = simpleGit(fixture.root);
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'keep this');
    await service.commitAll();
    await local.checkoutLocalBranch('existing-local');
    const originalHead = await local.revparse('HEAD');
    await service.init();
    expect(await local.revparse('HEAD')).toBe(originalHead);
    expect(await local.revparse(['--abbrev-ref', 'HEAD'])).toBe('existing-local');
    expect((await local.remote(['get-url', 'origin']))?.trim()).toBe(fixture.settings.git.remote);
  });

  it('attaches origin for the first explicit push and reattaches it for a subsequent pull', async () => {
    const bare = await useGitTransport();
    const service = await import('./git.js');
    const local = simpleGit(fixture.root);
    await fs.writeFile(path.join(fixture.root, 'original.md'), 'local first version');
    await service.commitAll();
    const originalHead = await local.revparse('HEAD');
    await service.push();
    expect(await bare.revparse('main')).toBe(originalHead);
    const peerPath = path.join(directory, 'explicit-pull-peer');
    await simpleGit().clone(fixture.settings.git.remote, peerPath, ['--branch', 'main']);
    const peer = simpleGit(peerPath);
    await peer.addConfig('user.name', 'Peer'); await peer.addConfig('user.email', 'peer@localhost');
    await peer.addConfig('commit.gpgsign', 'false');
    await fs.writeFile(path.join(peerPath, 'peer.md'), 'peer update');
    await peer.add('.'); await peer.commit('Edit on peer'); await peer.push('origin', 'main');
    await local.removeRemote('origin');
    await expect(service.pull()).resolves.toContain('Pulled:');
    expect(await local.revparse('HEAD')).toBe(await bare.revparse('main'));
    expect(await fs.readFile(path.join(fixture.root, 'peer.md'), 'utf8')).toBe('peer update');
  });

  it('does not attach a Vault remote or push data to another repository through an existing custom push URL', async () => {
    const configured = await useGitTransport();
    const different = path.join(directory, 'different.git');
    await fs.mkdir(different); await simpleGit(different).init(true);
    const local = simpleGit(fixture.root);
    await local.addRemote('origin', fixture.settings.git.remote);
    await local.raw(['remote', 'set-url', '--push', 'origin', different]);
    await fs.writeFile(path.join(fixture.root, 'note.md'), 'must not go to other repo');
    const service = await import('./git.js');
    await service.commitAll();
    await expect(service.push()).rejects.toThrow('独立的推送地址');
    expect((await local.remote(['get-url', '--push', 'origin']))?.trim()).toBe(different);
    expect(await configured.raw(['for-each-ref', '--format=%(refname)', 'refs/heads'])).toBe('');
    expect(await simpleGit(different).raw(['for-each-ref', '--format=%(refname)', 'refs/heads'])).toBe('');
  });

  it('keeps a nested Vault separate from a parent Git repository', async () => {
    await useGitTransport();
    const parent = simpleGit(directory);
    await parent.init();
    await parent.addConfig('user.name', 'Parent'); await parent.addConfig('user.email', 'parent@localhost');
    await parent.addConfig('commit.gpgsign', 'false');
    await fs.writeFile(path.join(directory, 'private.md'), 'parent-only document');
    await parent.add('private.md'); await parent.commit('Parent history');
    const head = await parent.revparse('HEAD');
    await fs.rm(path.join(fixture.root, '.git'), { recursive: true });
    const service = await import('./git.js');
    expect(await service.status()).toMatchObject({ isRepo: false });
    await expect(service.commitAll()).rejects.toThrow('当前 Vault 尚未初始化');
    await expect(service.push()).rejects.toThrow('当前 Vault 尚未初始化');
    await service.init();
    expect(await service.status()).toMatchObject({ isRepo: true });
    expect(await simpleGit(fixture.root).getRemotes()).toEqual([{ name: 'origin' }]);
    expect(await parent.getRemotes()).toEqual([]);
    expect(await parent.revparse('HEAD')).toBe(head);
  });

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
