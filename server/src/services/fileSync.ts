import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { FileSyncPreferencesSchema } from '../contracts/fileSync.js';
import { gitPreferences } from './gitPreferences.js';
import { getVaultRoot, vaultPathKey } from './vaultFile.js';
import { FileSyncEngine } from './fileSyncEngine.js';
import { fileSyncPreferences, parseFileSyncPreferences, readFileSyncPreferencesSource } from './fileSyncPreferences.js';
import { writeVaultConfiguration } from './vaultConfiguration.js';
import { queueFileUpdate, drainFileUpdates, setFileSyncNotifier } from './fileupdates.js';
import { withVaultMaintenance } from './vaultMaintenance.js';
import { broadcast } from './realtime.js';

let current: { root: string; signature: string; engine: FileSyncEngine } | undefined;
let engineInitializing: Promise<FileSyncEngine> | undefined;
let recovering = false;
let timer: NodeJS.Timeout | undefined;
let debounce: NodeJS.Timeout | undefined;
let deferredRetry: NodeJS.Timeout | undefined;
let deferredAttempts = 0;
let lastAttempt = 0;
let suspendUntil = 0;
let stopping = false;

export function pauseFileSync(durationMs: number): void {
  if (durationMs <= 0) { suspendUntil = 0; return; }
  suspendUntil = Math.max(suspendUntil, Date.now() + Math.min(durationMs, 300_000));
}

function clearDeferredRetry() {
  if (deferredRetry) {
    clearTimeout(deferredRetry);
    deferredRetry = undefined;
  }
}

export { fileSyncPreferences } from './fileSyncPreferences.js';

export async function fileSyncEngine(): Promise<FileSyncEngine> {
  const root = await getVaultRoot(); const preferences = await fileSyncPreferences();
  const signature = JSON.stringify(preferences);
  if (current?.root === root && current.signature === signature) return current.engine;
  if (engineInitializing) {
    const initialized = await engineInitializing;
    if (current?.root === root && current.signature === signature) return initialized;
  }
  const init = (async () => {
    const directory = path.join(config.dataDir, 'file-sync', createHash('sha256').update(vaultPathKey(root)).digest('hex'));
    const engine = new FileSyncEngine(root, directory, preferences, {
      publish: async (work, paths) => {
        if (vaultPathKey(await getVaultRoot()) !== vaultPathKey(root)) throw new Error('Vault 已切换，同步未写入文件');
        if (recovering) return work();
        return withVaultMaintenance(drainFileUpdates, async blocked => {
          if (vaultPathKey(await getVaultRoot()) !== vaultPathKey(root)) throw new Error('Vault 已切换，同步已停止');
          return work(blocked);
        }, { unattended: true, syncPaths: paths });
      },
      changed: async (relative, deleted, directory) => {
        await queueFileUpdate(relative, deleted ? directory ? 'unlinkDir' : 'unlink' : directory ? 'addDir' : 'change', { fromSync: true });
      },
      conflict: async snapshot => {
        if (!(await gitPreferences()).enabled) return [];
        const { recordSyncConflict } = await import('./git.js');
        return recordSyncConflict(root, snapshot);
      },
    });
    await engine.load(); current = { root, signature, engine }; lastAttempt = 0;
    return engine;
  })().finally(() => { if (engineInitializing === init) engineInitializing = undefined; });
  engineInitializing = init;
  return init;
}

export async function saveFileSyncPreferences(value: unknown): Promise<void> {
  const parsed = FileSyncPreferencesSchema.strict().safeParse(value);
  if (!parsed.success) throw Object.assign(new Error('同步设置格式无效'), { status: 400 });
  if (current?.engine.busy) throw Object.assign(new Error('正在同步，请完成后再修改连接设置'), { status: 409 });
  const previous = await readFileSyncPreferencesSource();
  if (parsed.data.token === '••••••••') parsed.data.token = previous.preferences.token;
  const preferences = parseFileSyncPreferences(parsed.data);
  if (preferences.enabled) {
    try { await (await fileSyncEngine()).validateRoot(); }
    catch (error) { throw Object.assign(error as Error, { status: 400 }); }
  }
  await writeVaultConfiguration({ ...previous.source, content: JSON.stringify(preferences, null, 2) + '\n' });
  clearDeferredRetry();
  deferredAttempts = 0;
  current = undefined;
}

/** `rescan` walks the whole Vault first; only the explicit sync button asks for it. */
export async function runFileSync(options: { rescan?: boolean } = {}) {
  clearDeferredRetry();
  const engine = await fileSyncEngine(); lastAttempt = Date.now();
  if (options.rescan) engine.requestFullScan();
  const status = await engine.run();
  const transientDeferred = !options.rescan && !stopping && status.phase === 'idle' && !!status.deferredPaths?.length && deferredAttempts === 0;
  broadcast({ type: 'file-sync', ...status, ...(transientDeferred ? { transientDeferred: true } : {}) });
  if (!stopping && status.phase === 'idle' && status.deferredPaths?.length) {
    if (deferredAttempts < 5) {
      const delay = Math.min(15000, 2000 * 2 ** Math.min(deferredAttempts, 3));
      deferredAttempts += 1;
      deferredRetry = setTimeout(() => {
        deferredRetry = undefined;
        void runFileSync().catch(error => console.warn('[file-sync]', error.message));
      }, delay);
      deferredRetry.unref();
    }
  } else {
    deferredAttempts = 0;
  }
  return status;
}

export async function recoverFileSync(): Promise<void> {
  recovering = true;
  try { if ((await fileSyncPreferences()).enabled) await (await fileSyncEngine()).recover(); }
  catch (error) { console.warn('[file-sync] recovery paused:', (error as Error).message); }
  finally { recovering = false; }
}

export function noteFileSyncChange(relative: string): void {
  if (!current) return;
  current.engine.noteChanged(relative);
  if (stopping) return;
  if (!current.engine.preferences.enabled) return;
  clearDeferredRetry();
  deferredAttempts = 0;
  if (debounce) clearTimeout(debounce);
  const wait = Math.max(1500, suspendUntil - Date.now());
  debounce = setTimeout(() => {
    debounce = undefined;
    if (Date.now() < suspendUntil) return;
    void runFileSync().catch(error => console.warn('[file-sync]', error.message));
  }, wait);
  debounce.unref();
}

export function startFileSync(): void {
  stopping = false;
  setFileSyncNotifier(noteFileSyncChange);
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    void (async () => {
      if (Date.now() < suspendUntil) return;
      const preferences = await fileSyncPreferences();
      if (preferences.enabled && Date.now() - lastAttempt >= preferences.intervalSec * 1000) await runFileSync();
    })().catch(error => console.warn('[file-sync]', error.message));
  }, 5000);
  timer.unref();
}

export async function stopFileSync(): Promise<void> {
  stopping = true;
  clearInterval(timer);
  clearDeferredRetry();
  deferredAttempts = 0;
  clearTimeout(debounce);
  debounce = undefined;
  // Wait for an already running sync to finish cleanly (bounded), without starting
  // a brand-new network pass that could stall shutdown past the exit deadline.
  if (current?.engine.busy) {
    await Promise.race([
      current.engine.run().catch(() => undefined),
      new Promise<void>(resolve => setTimeout(resolve, 5000).unref()),
    ]);
  }
}
