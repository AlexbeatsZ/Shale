import { gitPreferences } from './gitPreferences.js';
import { sync } from './git.js';
import { fileSyncPreferences } from './fileSyncPreferences.js';

/** Periodic auto-sync when enabled in settings (PRD FR-4). */
let timer: NodeJS.Timeout | null = null;
let running = false;
let active: Promise<void> | undefined;

export async function stopAutoSync(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  await active;
}

export function startAutoSync(): void {
  if (timer) clearInterval(timer);
  // Embedded Android runtimes ship no git binary (SELinux denies spawn with EACCES).
  if (process.env.SHALE_EMBEDDED === '1' || process.platform === 'android') return;
  // Re-evaluate settings each tick so toggling takes effect without restart.
  timer = setInterval(() => { if (!running) active = tick(); }, 30_000);
  timer.unref();
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const preferences = await gitPreferences();
    if (!preferences.enabled || !preferences.autoSync) return;
    const native = (await fileSyncPreferences()).enabled;
    if (!preferences.remote && !native) return;
    const intervalMs = preferences.intervalSec * 1000;
    if (Date.now() - (lastRun ?? 0) < intervalMs) return;
    const started = Date.now();
    const res = await sync();
    lastRun = started;
    if (res.ok) console.log('[autosync] ok:', res.log.join(' | '));
    else console.warn('[autosync] not-ok:', res.log.join(' | '));
  } catch (e) {
    // Maintenance did not admit this backup. Leave it due for the next tick.
    if (e instanceof Error && 'code' in e && e.code === 'VAULT_BUSY') return;
    lastRun = Date.now();
    console.warn('[autosync] failed:', e instanceof Error ? e.message : String(e));
  } finally {
    running = false;
  }
}

let lastRun: number | null = null;
