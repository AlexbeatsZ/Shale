import path from 'node:path';
import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { FileSyncPreferencesSchema, type FileSyncStatus } from '../contracts/fileSync.js';
import { gitPreferences } from './gitPreferences.js';
import { getVaultRoot, vaultPathKey } from './vaultFile.js';
import { FileSyncEngine } from './fileSyncEngine.js';
import { fileSyncPreferences, parseFileSyncPreferences, readFileSyncPreferencesSource } from './fileSyncPreferences.js';
import { writeVaultConfiguration } from './vaultConfiguration.js';
import { queueFileUpdate, drainFileUpdates, setFileSyncNotifier } from './fileupdates.js';
import { withVaultMaintenance } from './vaultMaintenance.js';
import { broadcast } from './realtime.js';

const CHANGE_DELAY_MS = 350;
const MAX_CHANGE_WAIT_MS = 1200;
const BOARD_INTERVAL_MS = 2000;
const BOARD_LEASE_MS = 7000;

let current: { root: string; signature: string; engine: FileSyncEngine } | undefined;
let engineInitializing: Promise<FileSyncEngine> | undefined;
let recovering = false;
let timer: NodeJS.Timeout | undefined;
let debounce: NodeJS.Timeout | undefined;
let firstChange = 0;
let boardTimer: NodeJS.Timeout | undefined;
let boardUntil = 0;
let lastCheck = 0;
type SyncRequest = { rescan?: boolean; probe?: boolean };
let queued: { options: SyncRequest; result: Promise<FileSyncStatus> } | undefined;
let tail: Promise<void> = Promise.resolve();
let deferredRetry: NodeJS.Timeout | undefined;
let deferredAttempts = 0;
let lastAttempt = 0;
let stopping = false;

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
  lastAttempt = 0;
}

/** One active pass and at most one successor. A manual scan or local change takes priority over a probe. */
export function runFileSync(options: SyncRequest = {}): Promise<FileSyncStatus> {
  if (queued) {
    queued.options.rescan ||= options.rescan;
    queued.options.probe &&= options.probe;
    return queued.result;
  }
  const request = { ...options };
  const result = tail.then(() => performSync(request)).finally(() => {
    if (queued?.options === request) queued = undefined;
  });
  queued = { options: request, result };
  tail = result.then(() => {}, () => {});
  return result;
}

async function performSync(options: SyncRequest): Promise<FileSyncStatus> {
  let engine = await fileSyncEngine();
  while (!stopping && engine.busy) {
    await engine.waitForIdle();
    engine = await fileSyncEngine();
  }
  queued = undefined;
  if (stopping || recovering || (options.probe && (!engine.preferences.enabled || Date.now() >= boardUntil))) return engine.status();
  clearDeferredRetry();
  clearTimeout(debounce);
  debounce = undefined;
  lastCheck = Date.now();
  if (!options.probe || options.rescan) lastAttempt = lastCheck;
  if (options.rescan) engine.requestFullScan();
  const status = await engine.run({ probe: options.probe && !options.rescan });
  const transientDeferred = !options.rescan && !stopping && status.phase === 'idle' && !!status.deferredPaths?.length && deferredAttempts === 0;
  broadcast({ type: 'file-sync', ...status, ...(transientDeferred ? { transientDeferred: true } : {}) });
  if (!stopping && status.phase === 'idle' && status.deferredPaths?.length) {
    if (deferredAttempts < 5) {
      const delay = Math.min(15000, 2000 * 2 ** Math.min(deferredAttempts, 3));
      deferredAttempts += 1;
      deferredRetry = setTimeout(() => {
        deferredRetry = undefined;
        scheduleSync();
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
  clearBoardLease();
  try { if ((await fileSyncPreferences()).enabled) await (await fileSyncEngine()).recover(); }
  catch (error) { console.warn('[file-sync] recovery paused:', (error as Error).message); }
  finally { recovering = false; }
}

function scheduleSync(options?: SyncRequest) {
  if (!stopping) void runFileSync(options).catch(error => console.warn('[file-sync]', error.message));
}

export function noteFileSyncChange(relative: string): void {
  current?.engine.noteChanged(relative);
  if (stopping || !current?.engine.preferences.enabled) return;
  clearDeferredRetry();
  deferredAttempts = 0;
  const now = Date.now();
  if (!debounce) firstChange = now;
  else clearTimeout(debounce);
  // A continuous stream of saves cannot postpone the first pending edit indefinitely.
  debounce = setTimeout(() => {
    debounce = undefined;
    scheduleSync();
  }, Math.max(0, Math.min(CHANGE_DELAY_MS, firstChange + MAX_CHANGE_WAIT_MS - now)));
  debounce.unref();
}

function clearBoardLease() {
  clearTimeout(boardTimer);
  boardTimer = undefined;
  boardUntil = 0;
}

// One short lease shared by all windows. Renewals never restart the two-second clock.
export function noteBoardActive(): void {
  if (stopping || recovering) return;
  boardUntil = Date.now() + BOARD_LEASE_MS;
  if (!boardTimer) scheduleBoardCheck();
}

function scheduleBoardCheck() {
  const now = Date.now();
  const delay = Math.max(0, lastCheck + BOARD_INTERVAL_MS - now);
  if (stopping || now + delay >= boardUntil) return;
  boardTimer = setTimeout(() => {
    boardTimer = undefined;
    if (stopping || Date.now() >= boardUntil) return;
    if (Date.now() - lastCheck >= BOARD_INTERVAL_MS && !recovering) {
      lastCheck = Date.now();
      scheduleSync({ probe: true });
    }
    scheduleBoardCheck();
  }, delay);
  boardTimer.unref();
}

export function startFileSync(): void {
  stopping = false;
  setFileSyncNotifier(noteFileSyncChange);
  if (timer) clearInterval(timer);
  timer = setInterval(() => {
    void (async () => {
      const preferences = await fileSyncPreferences();
      if (preferences.enabled && Date.now() - lastAttempt >= preferences.intervalSec * 1000) await runFileSync();
    })().catch(error => console.warn('[file-sync]', error.message));
  }, 5000);
  timer.unref();
}

export async function stopFileSync(): Promise<void> {
  stopping = true;
  clearInterval(timer);
  clearBoardLease();
  clearDeferredRetry();
  deferredAttempts = 0;
  clearTimeout(debounce);
  debounce = undefined;
  // Wait for an already running sync to finish cleanly (bounded), without starting
  // a brand-new network pass that could stall shutdown past the exit deadline.
  if (current?.engine.busy) {
    await Promise.race([
      current.engine.waitForIdle(),
      new Promise<void>(resolve => setTimeout(resolve, 5000).unref()),
    ]);
  }
}
