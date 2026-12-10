import { useEffect, useMemo, useSyncExternalStore } from 'react';

export const AUTOSAVE_DELAY_MS = 600;
export type AutosaveErrors<T> = Partial<Record<keyof T, string>>;
type Fields = Record<string, unknown>;
type Options<T extends Fields> = {
  validate?: (key: keyof T, value: T[keyof T]) => string | undefined;
  persist: (patch: Partial<T>) => Promise<unknown>;
  onIdle?: () => void;
  /** A closed page cannot show its inline error. Never include field values here. */
  onDetachedError?: (message: string) => void;
  delay?: number;
};
type Snapshot<T> = { errors: AutosaveErrors<T>; draft: Partial<T>; retryable: boolean; canDiscard: boolean };

/**
 * One page's write queue survives navigation until it has saved every valid edit.
 * Failed edits stay in memory for retry, including passwords; nothing is written
 * to browser storage. A newer edit always supersedes an older response/error.
 */
export class SettingsAutosave<T extends Fields> {
  private pending: Partial<T> = {};
  private versions = new Map<keyof T, number>();
  private failed = new Set<keyof T>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<boolean> = Promise.resolve(true);
  private inflight = 0;
  private listeners = new Set<() => void>();
  private snapshot: Snapshot<T> = { errors: {}, draft: {}, retryable: false, canDiscard: false };
  constructor(public options: Options<T>) {}
  getSnapshot = () => this.snapshot;
  attached = () => this.listeners.size > 0;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(patch: Partial<Snapshot<T>> = {}) {
    this.snapshot = { ...this.snapshot, ...patch, retryable: this.failed.size > 0, canDiscard: this.inflight === 0 && Object.keys(patch.errors ?? this.snapshot.errors).length > 0 };
    for (const listener of this.listeners) listener();
  }
  busy = () => !!this.timer || this.inflight > 0 || Object.keys(this.snapshot.draft).length > 0;
  change = <K extends keyof T>(key: K, value: T[K], debounce = false) => {
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
    this.failed.delete(key);
    const errors = { ...this.snapshot.errors };
    const error = this.options.validate?.(key, value);
    if (error) errors[key] = error; else delete errors[key];
    this.publish({ errors, draft: { ...this.snapshot.draft, [key]: value } });
    if (error) { delete this.pending[key]; return; }
    this.pending = { ...this.pending, [key]: value };
    if (debounce) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { void this.flush(); }, this.options.delay ?? AUTOSAVE_DELAY_MS);
    } else void this.flush();
  };
  /** Explicitly abandon only unsent/failed settings; a request already sent must settle. */
  discard = (): boolean => {
    if (this.inflight) return false;
    clearTimeout(this.timer); this.timer = undefined;
    for (const key of Object.keys(this.snapshot.draft) as (keyof T)[]) this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
    this.pending = {}; this.failed.clear();
    this.publish({ errors: {}, draft: {} });
    return true;
  };
  private settled = async (): Promise<boolean> => {
    let queue: Promise<boolean>;
    do { queue = this.queue; await queue; } while (queue !== this.queue);
    return !Object.keys(this.snapshot.errors).length && !Object.keys(this.pending).length;
  };
  /** False means an invalid/failed/pending edit remains: dependent actions must stop. */
  flush = (): Promise<boolean> => {
    clearTimeout(this.timer); this.timer = undefined;
    const patch = this.pending; this.pending = {};
    const keys = Object.keys(patch) as (keyof T)[];
    if (!keys.length) return this.settled();
    const versions = new Map(keys.map(key => [key, this.versions.get(key)]));
    const persist = this.options.persist;
    this.inflight++;
    this.queue = this.queue.then(async () => {
      try {
        await persist(patch);
        const errors = { ...this.snapshot.errors }, draft = { ...this.snapshot.draft };
        for (const key of keys) if (this.versions.get(key) === versions.get(key)) {
          delete errors[key]; delete draft[key]; this.failed.delete(key);
        }
        this.publish({ errors, draft });
        return true;
      } catch (cause) {
        const message = `保存失败：${String(cause instanceof Error ? cause.message : cause)}`;
        const errors = { ...this.snapshot.errors };
        for (const key of keys) if (this.versions.get(key) === versions.get(key)) {
          this.pending[key] = patch[key]; this.failed.add(key); errors[key] = message;
        }
        this.publish({ errors });
        if (!this.listeners.size && this.failed.size) this.options.onDetachedError?.(message);
        return false;
      } finally {
        this.inflight--;
        this.publish();
        if (!this.busy() && !Object.keys(this.snapshot.errors).length) this.options.onIdle?.();
      }
    });
    return this.settled();
  };
}

// Vault switches reload the renderer, so these page keys belong only to this
// renderer's Vault session. Successful queues are discarded after unmount.
const pages = new Map<string, SettingsAutosave<Fields>>();
export function useAutosave<T extends Fields>({ scope, ...options }: Options<T> & { scope: string }) {
  const saver = useMemo(() => {
    const existing = pages.get(scope) as SettingsAutosave<T> | undefined;
    const value = existing ?? new SettingsAutosave<T>(options);
    pages.set(scope, value as SettingsAutosave<Fields>);
    return value;
  }, [scope]); // eslint-disable-line react-hooks/exhaustive-deps
  saver.options = options;
  const snapshot = useSyncExternalStore(saver.subscribe, saver.getSnapshot);
  useEffect(() => () => {
    // Invalid text stays as a recoverable draft, and is never sent to the server.
    void saver.flush().then(() => {
      if (!saver.attached() && !saver.busy() && pages.get(scope) === saver) pages.delete(scope);
    });
  }, [saver, scope]);
  return { ...snapshot, change: saver.change, flush: saver.flush, busy: saver.busy, discard: saver.discard };
}

/** The existing native close/reload barrier and background events share these page queues. */
export const hasPendingSettings = () => [...pages.values()].some(saver => saver.busy());
export async function flushPendingSettings(): Promise<boolean> {
  const results = await Promise.all([...pages.values()].map(saver => saver.flush()));
  return results.every(Boolean) && !hasPendingSettings();
}
