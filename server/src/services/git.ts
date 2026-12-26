import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { hostname, tmpdir } from 'node:os';
import { simpleGit, type SimpleGit, type StatusResult } from 'simple-git';
import { GIT_CONFIGURATION_PATH, gitPreferences } from './gitPreferences.js';
import type { GitPreferences } from '../contracts/gitPreferences.js';
import { FILE_SYNC_CONFIGURATION_PATH, fileSyncPreferences } from './fileSyncPreferences.js';
import { getVaultRoot, vaultPathKey } from './vaultFile.js';
import type { ConflictSnapshot } from './fileSyncEngine.js';
import { redactUrlCreds } from '../lib/redact.js';
import { drainFileUpdates } from './fileupdates.js';
import { checkoutEntries, cloneConflict, cloneMetadata, GENERATED_WORKSPACE_FILES, inspectCloneTarget, publishClone, sameCloneTarget } from './gitClone.js';
import { beginBackgroundVaultWrite, withVaultMaintenance } from './vaultMaintenance.js';

/** GitHub-native sync with Git LFS support (PRD FR-4). */

export interface GitStatus {
  enabled: boolean;
  isRepo: boolean;
  branch: string;
  ahead: number;
  behind: number;
  staged: number;
  modified: number;
  notAdded: number;
  conflicted: string[];
  lfsAvailable: boolean;
  remote: string;
  clean: boolean;
}

async function git(readOnly = false): Promise<SimpleGit> {
  const root = await getVaultRoot();
  if (!readOnly) await fs.mkdir(root, { recursive: true });
  return gitAt(root, readOnly);
}

function gitAt(root: string, readOnly = false): SimpleGit {
  // `timeout.block`: abort a command that produces no output for this long, so a
  // dead network push/pull can't hang forever and wedge the serial queue below.
  // Git LFS otherwise hides progress on piped stdout. A healthy multi-GB upload
  // then looks silent for 120s and gets aborted by the existing idle timeout.
  const client = simpleGit({ baseDir: root, trimmed: true, timeout: { block: 120_000 }, config: ['lfs.forceprogress=1'] });
  // Ordinary Git status can refresh and write the index. This query needs only a snapshot.
  return readOnly ? client.customBinary(['git', '--no-optional-locks']) : client;
}

// Serialize Shale operations. Git retains ownership of locks shared with external processes.
let gitQueue: Promise<unknown> = Promise.resolve();

function queueGit<T>(fn: () => Promise<T>): Promise<T> {
  const result = gitQueue.then(fn);
  gitQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function withGitLock<T>(fn: () => Promise<T>, holdVaultWrite = true): Promise<T> {
  return queueGit(async () => {
    const release = holdVaultWrite ? beginBackgroundVaultWrite() : () => {};
    try { return await fn(); }
    finally { release(); }
  });
}

// Public, serialized git operations. Each delegates to its private *Impl below;
// callers that already hold the lock (e.g. syncImpl) call the *Impl directly to
// avoid re-entering the queue and dead-locking.
export const status = (): Promise<GitStatus> => queueGit(statusImpl);
export const pull = (): Promise<string> => withGitLock(async () => { await requireGitTransport(); return pullImpl(); });
export const push = (): Promise<string> => withGitLock(pushImpl, false);
export const commitAll = (message?: string): Promise<string> => withGitLock(() => commitAllImpl(message));
export const init = (): Promise<void> => withGitLock(initImpl);
export const sync = (message?: string): Promise<{ ok: boolean; log: string[] }> =>
  queueGit(async () => await nativeSyncEnabled() ? backupImpl(message) : syncImpl(message));

/** Connection files hold access tokens. Git backup never records them; file sync still carries them between devices. */
const CREDENTIAL_CONFIGURATION_PATHS = [FILE_SYNC_CONFIGURATION_PATH, GIT_CONFIGURATION_PATH];
const CREDENTIAL_CONFIGURATION_LOWER = new Set(CREDENTIAL_CONFIGURATION_PATHS.map(file => file.toLowerCase()));
// An exact-match glob avoids git add treating an ignored file as explicitly requested.
const CREDENTIAL_ADD_EXCLUSIONS = CREDENTIAL_CONFIGURATION_PATHS.map(file =>
  `:(icase,exclude,top,glob)${file.replace(/\.jsonc$/, '.json[c]')}`);

/** Exclude the connection files and untrack copies committed by earlier versions; working files stay. */
async function excludeCredentialConfigurations(client: SimpleGit): Promise<void> {
  const exclude = path.join((await client.raw(['rev-parse', '--absolute-git-dir'])).trim(), 'info', 'exclude');
  const existing = await fs.readFile(exclude, 'utf8').catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return ''; throw error; });
  const lines = new Set(existing.split(/\r?\n/));
  const missing = CREDENTIAL_CONFIGURATION_PATHS.map(file => `/${file}`).filter(line => !lines.has(line));
  if (missing.length) {
    await fs.mkdir(path.dirname(exclude), { recursive: true });
    await fs.appendFile(exclude, (existing && !existing.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n');
  }
  await client.raw(['rm', '--cached', '--ignore-unmatch', '-q', '--', ...CREDENTIAL_CONFIGURATION_PATHS]);
}

async function nativeSyncEnabled(): Promise<boolean> {
  return (await fileSyncPreferences()).enabled;
}

async function requireGitTransport(): Promise<void> {
  if (await nativeSyncEnabled()) throw Object.assign(new Error('文件同步已启用，Git 仅用于备份；请先停用文件同步再拉取或克隆'), { status: 409 });
}

async function backupImpl(message?: string): Promise<{ ok: boolean; log: string[] }> {
  const client = await git();
  let output: string[];
  // Hold the vault write gate only during local repo/index mutation, not during network git push/LFS.
  const release = beginBackgroundVaultWrite();
  try {
    if (!await isRepo(client)) await initImpl();
    output = [await commitAllImpl(message)];
  } finally {
    release();
  }
  const settings = await gitPreferences();
  if (!settings.remote) return { ok: true, log: output };
  const identity = createHash('sha256').update(`${hostname()}:${vaultPathKey(await getVaultRoot())}`).digest('hex').slice(0, 16);
  const branch = `shale-backups/${identity}`;
  try {
    await prepareOrigin(client, settings);
    const conflicts = (await client.raw(['for-each-ref', '--format=%(refname)', 'refs/heads/shale-conflicts/'])).split('\n').filter(Boolean);
    await client.raw(['push', 'origin', `HEAD:refs/heads/${branch}`, ...conflicts.map(reference => `${reference}:${reference}`)]);
    output.push(`备份已推送到 ${branch}`);
    const repositoryBranch = settings.branch || 'main';
    try {
      await client.raw(['push', 'origin', `HEAD:refs/heads/${repositoryBranch}`]);
      output.push(`仓库分支 ${repositoryBranch} 已更新`);
    } catch (error) {
      output.push(`仓库分支 ${repositoryBranch} 未更新，设备备份已保留：${redactUrlCreds((error as Error).message)}`);
    }
    return { ok: true, log: output };
  } catch (error) { return { ok: false, log: [...output, `备份推送失败：${redactUrlCreds((error as Error).message)}`] }; }
}

export function recordSyncConflict(root: string, snapshot: ConflictSnapshot): Promise<string[]> {
  return withGitLock(async () => {
    if (vaultPathKey(await getVaultRoot()) !== vaultPathKey(root)) throw new Error('Vault 已切换，未创建冲突分支');
    if (!(await gitPreferences()).enabled) return [];
    const client = await git();
    if (!await isRepo(client)) await client.init();
    await configureIdentity(client);
    const gitDirectory = (await client.raw(['rev-parse', '--absolute-git-dir'])).trim();
    const indexFile = path.join(gitDirectory, `sync-index-${randomUUID()}`);
    const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|LANG|LC_.*)$/i.test(name)));
    const isolated = simpleGit({ baseDir: root, trimmed: true }).env({ ...environment, GIT_INDEX_FILE: indexFile });
    const parent = await client.raw(['rev-parse', '--verify', 'HEAD']).then(value => value.trim(), () => null);
    const branches: string[] = [];
    try {
      for (const side of ['local', 'remote'] as const) {
        await isolated.raw(parent ? ['read-tree', parent] : ['read-tree', '--empty']);
        await isolated.raw(['update-index', '--force-remove', '--', ...CREDENTIAL_CONFIGURATION_PATHS]);
        for (const file of snapshot.files.filter(entry => !CREDENTIAL_CONFIGURATION_LOWER.has(entry.path.toLowerCase()))) {
          const source = file[side];
          if (source) {
            const object = (await isolated.raw(['hash-object', '-w', '--no-filters', '--', source])).trim();
            await isolated.raw(['update-index', '--add', '--cacheinfo', '100644', object, file.path]);
          } else await isolated.raw(['update-index', '--force-remove', '--', file.path]);
        }
        const tree = (await isolated.raw(['write-tree'])).trim();
        const commit = (await isolated.raw(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `sync(conflict): ${snapshot.id} ${side}`])).trim();
        const branch = `shale-conflicts/${snapshot.id}/${side}`;
        await isolated.raw(['update-ref', `refs/heads/${branch}`, commit, '0'.repeat(commit.length)]);
        branches.push(branch);
      }
      return branches;
    } finally {
      await fs.unlink(indexFile).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  });
}

/** Compose the configured HTTPS remote with any separate token. */
function authedRemote(settings: GitPreferences): string {
  if (settings.token && /^https:\/\//i.test(settings.remote)) {
    const url = new URL(settings.remote);
    if (!url.username && !url.password) {
      url.username = encodeURIComponent(settings.token);
      return url.href;
    }
  }
  return settings.remote;
}

async function prepareOrigin(client: SimpleGit, settings: GitPreferences): Promise<void> {
  const remote = authedRemote(settings);
  if (!remote) return;
  const remotes = await client.getRemotes();
  if (!remotes.some(entry => entry.name === 'origin')) {
    await client.raw(['remote', 'add', '--', 'origin', remote]);
    return;
  }
  const fetch = await client.getConfig('remote.origin.url');
  const push = await client.getConfig('remote.origin.pushurl');
  // Do not silently push Vault data to a second URL or rewrite a custom push destination.
  if (fetch.values.length > 1 || push.values.length > 1 || push.values.some(url => url !== remote)) {
    throw Object.assign(new Error('Git 的 origin 配置了多个地址或独立的推送地址，请在 Git 中调整后重试。'), { status: 409 });
  }
  if (fetch.value !== remote) await client.raw(['remote', 'set-url', '--', 'origin', remote]);
}

async function isRepo(g: SimpleGit): Promise<boolean> {
  if (!await g.checkIsRepo()) return false;
  const top = (await g.raw(['rev-parse', '--show-toplevel'])).trim();
  return vaultPathKey(await fs.realpath(top)) === vaultPathKey(await fs.realpath(await getVaultRoot()));
}

async function requireVaultRepo(g: SimpleGit): Promise<void> {
  if (!await isRepo(g)) throw Object.assign(new Error('当前 Vault 尚未初始化为 Git 仓库'), { status: 409 });
}

export async function lfsAvailable(client?: SimpleGit): Promise<boolean> {
  try {
    const g = client ?? await git();
    await g.raw(['lfs', 'version']);
    return true;
  } catch {
    return false;
  }
}

async function configureIdentity(g: SimpleGit, s?: GitPreferences): Promise<void> {
  s ??= await gitPreferences();
  await g.addConfig('user.name', s.authorName || 'Shale');
  await g.addConfig('user.email', s.authorEmail || 'shale@localhost');
}

/** Write/refresh .gitattributes so LFS patterns are tracked. */
export async function ensureLfsAttributes(): Promise<void> {
  const s = await gitPreferences();
  if (!s.lfsPatterns.length) return;
  const root = await getVaultRoot();
  const file = path.join(root, '.gitattributes');
  let existing = '';
  try {
    existing = await fs.readFile(file, 'utf8');
  } catch {
    /* none */
  }
  const lines = new Set(
    existing
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
  );
  for (const p of s.lfsPatterns) {
    lines.add(`${p} filter=lfs diff=lfs merge=lfs -text`);
  }
  // Write a CANONICAL (sorted) .gitattributes so every device/instance produces a
  // byte-identical file. Otherwise each side rewrites it in a different order and
  // every sync conflicts on .gitattributes — which silently wedges the repo in an
  // unfinished merge and stops sync entirely. Only write when content changes.
  const content = [...lines].sort().join('\n') + '\n';
  if (content !== existing) await fs.writeFile(file, content);

  // Install the LFS filters locally, but DON'T `git lfs track`: that rewrites
  // .gitattributes itself (non-deterministically), reintroducing the conflict above.
  if (await lfsAvailable()) {
    const g = await git();
    await g.raw(['lfs', 'install', '--local']).catch(() => {});
  }
}

async function initImpl(): Promise<void> {
  const g = await git();
  const s = await gitPreferences();
  if (!(await isRepo(g))) {
    await g.init();
    await g.checkoutLocalBranch(s.branch || 'main').catch(() => {});
  }
  await requireFinishedMerge(g);
  await configureIdentity(g, s);
  await prepareOrigin(g, s);
  await ensureLfsAttributes();
}

export async function clone(): Promise<void> {
  const root = await getVaultRoot();
  await requireGitTransport();
  const original = await inspectCloneTarget(root);
  const settings = await gitPreferences();
  const remote = authedRemote(settings);
  if (!remote) throw cloneConflict('请先填写 Git 远端地址');
  const temporary = await fs.mkdtemp(path.join(tmpdir(), 'shale-git-clone-'));
  try {
    const checkout = path.join(temporary, 'checkout');
    // Keep Git's remote path resolution relative to the Vault, even though the checkout is elsewhere.
    await gitAt(root).raw(['clone', '--no-local', '--origin', 'origin', '--branch', settings.branch, '--', remote, checkout]);
    const client = gitAt(checkout);
    if ((await client.raw(['symbolic-ref', '-q', 'HEAD']).catch(() => '')).trim() !== `refs/heads/${settings.branch}`) {
      throw cloneConflict(`Git 未检出设置中的分支：${settings.branch}`);
    }
    const entries = await checkoutEntries(client, original);
    await configureIdentity(client, settings);
    await excludeCredentialConfigurations(client);
    if (await lfsAvailable(client)) await client.raw(['lfs', 'pull']).catch(() => {});
    entries.push(...await cloneMetadata(checkout));

    // The lease drains ordinary HTTP and background Git writes. The clone cannot hold their queue or writer count.
    await withVaultMaintenance(drainFileUpdates, async () => {
      if (vaultPathKey(await getVaultRoot()) !== vaultPathKey(root)) throw cloneConflict('克隆期间 Vault 已切换');
      const target = await inspectCloneTarget(root);
      if (!sameCloneTarget(original, target)) throw cloneConflict('克隆期间 Vault 配置已修改，请重试');
      await requireGitTransport();
      await publishClone(root, checkout, target, entries);
    }, { unattended: true });
  } catch (error) {
    if (error instanceof Error) error.message = redactUrlCreds(error.message);
    throw error;
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}

async function statusImpl(): Promise<GitStatus> {
  const s = await gitPreferences();
  const g = await git(true);
  // checkIsRepo returns false for a normal non-repository directory. Runtime or
  // permission failures must reach the status UI instead of claiming Git is off.
  const repo = await isRepo(g);
  if (!repo) {
    return {
      enabled: s.enabled,
      isRepo: false,
      branch: s.branch,
      ahead: 0,
      behind: 0,
      staged: 0,
      modified: 0,
      notAdded: 0,
      conflicted: [],
      lfsAvailable: await lfsAvailable(g),
      remote: redactUrlCreds(s.remote),
      clean: true,
    };
  }
  const st = await g.status();
  return {
    enabled: s.enabled,
    isRepo: true,
    branch: st.current ?? s.branch,
    ahead: st.ahead,
    behind: st.behind,
    staged: st.staged.length,
    modified: st.modified.length,
    notAdded: st.not_added.length,
    conflicted: st.conflicted,
    lfsAvailable: await lfsAvailable(g),
    remote: redactUrlCreds(s.remote),
    clean: st.isClean(),
  };
}

export interface GitCommit {
  hash: string;
  date: string;
  message: string;
  author: string;
}

/**
 * Recent commits touching `filePath` (vault-relative), newest first. Returns []
 * when the vault isn't a git repo or the file has no history yet — the version
 * history UI treats that as "no versions".
 */
export async function log(filePath: string, limit = 50): Promise<GitCommit[]> {
  const g = await git();
  if (!(await isRepo(g))) return [];
  try {
    const res = await g.log({ file: filePath, maxCount: limit });
    return res.all.map((c) => ({
      hash: c.hash,
      date: c.date,
      message: c.message,
      author: c.author_name,
    }));
  } catch {
    return [];
  }
}

/** File contents at a specific commit (`git cat-file blob <hash>:<path>`). */
export async function showFile(hash: string, filePath: string): Promise<string> {
  if (!/^[0-9a-f]{4,64}$/i.test(hash)) throw Object.assign(new Error('Invalid commit hash'), { status: 400 });
  if (!filePath || filePath.startsWith('-') || /[\0\r\n]/.test(filePath) || filePath.split(/[\\/]/).includes('..'))
    throw Object.assign(new Error('Invalid file path'), { status: 400 });
  const g = await git(true);
  await requireVaultRepo(g);
  return g.raw(['cat-file', 'blob', `${hash}:${filePath}`]);
}

async function hasMergeHead(g: SimpleGit): Promise<boolean> {
  const file = await g.raw(['rev-parse', '--git-path', 'MERGE_HEAD']);
  try {
    await fs.access(path.resolve(await getVaultRoot(), file.trim()));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

const manualConflicts = (files: string[]) =>
  Object.assign(new Error(`Conflicts need manual resolution: ${files.join(', ')}`), { status: 409 });

async function requireFinishedMerge(g: SimpleGit): Promise<void> {
  await requireVaultRepo(g);
  const { conflicted } = await g.status();
  if (conflicted.length) throw manualConflicts(conflicted);
  if (await hasMergeHead(g)) {
    throw Object.assign(new Error('Finish or abort the current Git merge before continuing'), { status: 409 });
  }
}

async function finishGeneratedMerge(g: SimpleGit, status: StatusResult): Promise<void> {
  for (const file of status.files.filter(file => status.conflicted.includes(file.path))) {
    if (file.index === 'D') await g.raw(['rm', '--', file.path]);
    else {
      await g.raw(['checkout', '--ours', '--', file.path]);
      await g.add(['--', file.path]);
    }
  }
  await excludeCredentialConfigurations(g);
  await g.raw(['commit', '--no-edit']);
}

async function pullImpl(allowGeneratedMerge = false): Promise<string> {
  const g = await git();
  await requireFinishedMerge(g);
  await ensureLfsAttributes();
  const s = await gitPreferences();
  await prepareOrigin(g, s);
  // `--allow-unrelated-histories`: a vault that was `git init`'d locally and a
  // remote that already has commits have no common ancestor; without this, the
  // first pull aborts with "refusing to merge unrelated histories" and sync can
  // never converge. Harmless (no-op) once the histories share a base.
  let message: string;
  try {
    const res = await g.pull('origin', s.branch || 'main', {
      '--no-rebase': null,
      '--allow-unrelated-histories': null,
    });
    message = `Pulled: ${res.summary.changes} changes, +${res.summary.insertions}/-${res.summary.deletions}`;
  } catch (error) {
    if (!await hasMergeHead(g)) throw error;
    const status = await g.status();
    if (!status.conflicted.length) throw error;
    if (!allowGeneratedMerge || !status.conflicted.every(file => GENERATED_WORKSPACE_FILES.has(file))) {
      throw manualConflicts(status.conflicted);
    }
    await finishGeneratedMerge(g, status);
    message = 'Pulled (auto-resolved generated-file conflicts)';
  }
  if (await lfsAvailable(g)) await g.raw(['lfs', 'pull']).catch(() => {});
  return message;
}

/**
 * Build a human-readable commit message from what `git add .` staged, so the
 * vault history (and the Version History UI) shows exactly which notes synced
 * instead of a generic "Shale auto-sync". Returns a one-line subject that
 * names the notes plus a body listing every changed path grouped by kind.
 */
export function describeChanges(st: StatusResult): { subject: string; body: string } {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];
  const renamed: string[] = [];
  for (const f of st.files) {
    // `index` is the staged status; fall back to working-tree status. '?' = new
    // untracked file (becomes 'A' after add, but be defensive), 'C' = copied.
    const x = (f.index?.trim() || f.working_dir?.trim() || '').toUpperCase();
    if (x === 'A' || x === '?' || x === 'C') added.push(f.path);
    else if (x === 'D') deleted.push(f.path);
    else if (x === 'R') renamed.push(f.path);
    else modified.push(f.path);
  }
  const all = [...added, ...modified, ...deleted, ...renamed];
  const total = all.length;
  // Display name: basename without the .md extension (notes read best that way).
  const name = (p: string) => (p.split('/').pop() || p).replace(/\.md$/i, '');

  let subject: string;
  if (total === 0) {
    subject = 'Vault sync';
  } else if (total === 1) {
    const verb = added.length ? 'Add' : deleted.length ? 'Delete' : renamed.length ? 'Rename' : 'Update';
    subject = `${verb} ${name(all[0])}`;
  } else {
    const counts = [
      added.length && `${added.length} new`,
      modified.length && `${modified.length} edited`,
      deleted.length && `${deleted.length} deleted`,
      renamed.length && `${renamed.length} renamed`,
    ].filter(Boolean).join(', ');
    const names = all.slice(0, 3).map(name).join(', ');
    const more = total > 3 ? ` +${total - 3} more` : '';
    subject = `Sync ${total} notes (${counts}): ${names}${more}`;
  }
  // Keep the subject a sane git title length.
  if (subject.length > 72) subject = subject.slice(0, 71) + '…';

  const section = (label: string, arr: string[]): string => {
    if (!arr.length) return '';
    const CAP = 100;
    const lines = arr.slice(0, CAP).map((p) => `  ${p}`);
    if (arr.length > CAP) lines.push(`  …and ${arr.length - CAP} more`);
    return `${label} (${arr.length}):\n${lines.join('\n')}`;
  };
  const body = [
    section('Added', added),
    section('Modified', modified),
    section('Deleted', deleted),
    section('Renamed', renamed),
  ].filter(Boolean).join('\n\n');

  return { subject, body };
}

async function commitAllImpl(message?: string): Promise<string> {
  const g = await git();
  await requireFinishedMerge(g);
  await configureIdentity(g);
  await ensureLfsAttributes();
  await excludeCredentialConfigurations(g);
  await g.add(['--', '.', ...CREDENTIAL_ADD_EXCLUSIONS]);
  const st = await g.status();
  if (st.staged.length === 0 && st.isClean()) return 'Nothing to commit';
  const { subject, body } = describeChanges(st);
  // A caller-supplied message (e.g. a manual commit with a typed message) wins
  // as the subject; otherwise auto-derive one naming the notes. The file list
  // always goes in the body so `git log` shows precisely what was synced.
  const finalSubject = message?.trim() || subject;
  const full = body ? `${finalSubject}\n\n${body}` : finalSubject;
  const res = await g.commit(full);
  return `Committed ${res.commit || ''} (${res.summary.changes} files): ${finalSubject}`;
}

async function pushImpl(): Promise<string> {
  const g = await git();
  await requireVaultRepo(g);
  const s = await gitPreferences();
  await prepareOrigin(g, s);
  await g.push('origin', s.branch || 'main', ['--set-upstream']);
  return 'Pushed to origin';
}

// Debounced auto-commit (+push) after saves, when enabled in settings.
let autoCommitTimer: NodeJS.Timeout | null = null;
export function cancelAutoCommit(): void {
  if (autoCommitTimer) { clearTimeout(autoCommitTimer); autoCommitTimer = null; }
}
export function scheduleAutoCommitOnSave(): void {
  if (autoCommitTimer) clearTimeout(autoCommitTimer);
  const scheduledRoot = getVaultRoot().then(vaultPathKey).catch(() => undefined);
  autoCommitTimer = setTimeout(async () => {
    autoCommitTimer = null;
    try {
      const origin = await scheduledRoot;
      if (origin && vaultPathKey(await getVaultRoot()) !== origin) return;
      const s = await gitPreferences();
      if (!s.enabled || !s.autoCommitOnSave || await nativeSyncEnabled()) return;
      // Full sync (pull→merge→push), not a bare push: pushing without first
      // integrating the remote is exactly what left the repo permanently rejected
      // ("fetch first") once another device had pushed in the meantime.
      if (s.remote) {
        const result = await sync();
        if (!result.ok) console.warn('[git] auto-sync failed:', result.log.join(' | '));
      }
      else await commitAll();
    } catch (e: any) {
      console.warn('[git] auto-commit failed:', redactUrlCreds(e.message));
    }
  }, 5000);
  autoCommitTimer.unref();
}

/** Convenience: stage+commit+pull+push in one go. Reports conflicts. Runs entirely
 *  inside the git queue (via the exported `sync` wrapper), so it calls the unlocked
 *  *Impl helpers directly — re-entering withGitLock here would dead-lock. */
async function syncImpl(message?: string): Promise<{ ok: boolean; log: string[] }> {
  const log: string[] = [];
  const g = await git();
  const release = beginBackgroundVaultWrite();
  try {
    if (!(await isRepo(g))) {
      await initImpl();
      log.push('Initialized repository');
    }
    try {
      log.push(await commitAllImpl(message));
    } catch (error) {
      return { ok: false, log: [...log, `Commit failed: ${redactUrlCreds(error instanceof Error ? error.message : error)}`] };
    }
    try {
      log.push(await pullImpl(true));
    } catch (error) {
      return { ok: false, log: [...log, `Pull failed: ${redactUrlCreds(error instanceof Error ? error.message : error)}`] };
    }
  } finally {
    release();
  }
  try {
    log.push(await pushImpl());
  } catch (e: any) {
    // Redact: a push failure echoes the authenticated remote URL (PAT embedded).
    log.push(`Push failed: ${redactUrlCreds(e.message)}`);
    return { ok: false, log };
  }
  return { ok: true, log };
}
