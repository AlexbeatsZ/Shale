import { isCalloutTypeEditing } from './calloutReferenceTransactions';
import { DocumentSession, type DocumentSnapshot } from '@shale/markdown-core';
import { api } from './api';
import { WorkspaceDocumentSession } from './tags/folderSession';

/** Workspace service, deliberately outside the renderer. */
export class DocumentRegistry {
  private sessions = new Map<string, DocumentSession>();
  private vaults = new WeakMap<DocumentSession, string>();
  private pending = new Map<string, Promise<DocumentSession>>();
  private refreshAgain = new Set<string>();
  private deferredRefreshes = new Set<string>();
  private listeners = new Set<(snapshot: DocumentSnapshot) => void>();
  private timers = new Map<DocumentSession, ReturnType<typeof setTimeout>>();
  private stops = new Map<DocumentSession, () => void>();
  private pathQueue: Promise<unknown> = Promise.resolve();
  private disks = new Map<string, { raw: string; revision: string | undefined }>();
  private diskListeners = new Set<() => void>();
  private reconciling = new Map<string, Promise<void>>();
  private streaks = new Map<DocumentSession, { failures: number; draftVersion: number }>();
  /** Reports a document-level event the user must know about; replaced by the store. */
  onNotice: (message: string, sticky?: boolean) => void = () => {};
  pathVersion = 0;
  private changing: { from: string; to?: string; done: Promise<unknown> } | undefined;
  private pinned = new WeakSet<DocumentSession>();
  private leases = new Map<DocumentSession, number>();
  onError: (error: unknown) => void = console.error;
  isOpen: (path: string) => boolean = () => false;
  canRefresh: (path: string) => boolean = () => true;

  get(path: string): DocumentSession | undefined { return this.sessions.get(path); }
  /** Current saved/unsaved state for explicit maintenance operations. */
  snapshots(): DocumentSnapshot[] { return [...this.sessions.values()].map(session => session.snapshot); }
  subscribe(listener: (snapshot: DocumentSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  pin(session: DocumentSession) { this.pinned.add(session); }

  /** The disk version awaiting review for a note whose unsaved text differs from it. */
  diskConflict(path: string) { return this.disks.get(path); }
  subscribeDiskConflicts(listener: () => void): () => void {
    this.diskListeners.add(listener);
    return () => { this.diskListeners.delete(listener); };
  }
  private setDisk(path: string, disk: { raw: string; revision: string | undefined } | undefined) {
    if (disk ? this.disks.get(path)?.revision === disk.revision && this.disks.get(path)?.raw === disk.raw : !this.disks.has(path)) return;
    if (disk) this.disks.set(path, disk); else this.disks.delete(path);
    for (const listener of this.diskListeners) listener();
  }

  /**
   * Review finished: keep the user's text, remember the disk version as a recovery copy, adopt the disk
   * revision as the save base and write. Another disk change in between simply starts a new review.
   */
  async finishDiskReview(path: string): Promise<void> {
    const session = this.sessions.get(path), disk = this.disks.get(path);
    if (!session || !disk) return;
    await api.saveDraft(path, disk.raw, 'disk').catch(error => {
      throw new Error(`无法保存磁盘版本的备份，已保留审阅：${error instanceof Error ? error.message : String(error)}`);
    });
    session.rebase(disk.raw, disk.revision);
    this.setDisk(path, undefined);
    try {
      await session.save();
      if (!session.snapshot.dirty) void api.clearDraft(path).catch(() => {});
    } catch (error) { this.onError(error); }
  }

  /**
   * A conflicted or externally changed session meets the disk. Benign differences re-base silently;
   * a real difference is queued for diff review. Unsaved text is never discarded or left unreachable.
   */
  reconcile(path: string): Promise<void> {
    const running = this.reconciling.get(path);
    if (running) return running;
    const job = (async () => {
      const session = this.sessions.get(path);
      if (!session) return;
      await session.whenSaved().catch(() => {});
      let disk: { content: string; revision: string | undefined } | null;
      try {
        const file = await api.read(path, this.vaults.get(session));
        disk = { content: file.content, revision: file.revision };
      } catch (error) {
        if ((error as { status?: number })?.status !== 404) throw error;
        disk = null;
      }
      if (this.sessions.get(path) !== session) return;
      if (!session.snapshot.dirty) {
        if (disk) session.acceptExternal(disk.content, disk.revision); else session.clearConflict();
        this.setDisk(path, undefined);
        return;
      }
      if (session.reconcileDisk(disk?.content ?? null, disk?.revision) === 'review') {
        const first = !this.disks.has(path);
        this.setDisk(path, { raw: disk!.content, revision: disk!.revision });
        void this.backUp(session, true);
        if (first) this.onNotice(`${path} 在磁盘上有另一个版本，你的修改已暂存并备份；请在笔记顶部逐块审阅后保存`, true);
      } else {
        this.setDisk(path, undefined);
        if (!disk) this.onNotice(`${path} 在磁盘上已被删除，已保留你的版本并将重新创建`);
      }
    })().catch(error => {
      // The disk could not be read (offline, busy): the edits stay in memory and the check repeats.
      this.onError(error);
      const session = this.sessions.get(path);
      if (session?.snapshot.conflict) setTimeout(() => { if (this.sessions.get(path) === session && session.snapshot.conflict) void this.reconcile(path); }, 3000);
    }).finally(() => this.reconciling.delete(path));
    this.reconciling.set(path, job);
    return job;
  }

  /** Unsaved text must also exist outside renderer memory while it cannot be written. */
  private backUp(session: DocumentSession, force = false): Promise<void> {
    const streak = this.streaks.get(session) ?? { failures: 0, draftVersion: -1 };
    this.streaks.set(session, streak);
    const snapshot = session.snapshot;
    if (!snapshot.dirty || !force && streak.draftVersion === snapshot.version) return Promise.resolve();
    streak.draftVersion = snapshot.version;
    return api.saveDraft(session.id, snapshot.raw).then(() => {}, () => { streak.draftVersion = -1; });
  }

  async open(path: string): Promise<DocumentSession> {
    const session = await this.openSession(path);
    this.pin(session);
    return session;
  }

  /** Virtual chapters share real sessions, without retaining every unread file. */
  async acquire(path: string) {
    const session = await this.openSession(path);
    this.leases.set(session, (this.leases.get(session) ?? 0) + 1);
    let released = false;
    return { session, release: () => {
      if (released) return;
      released = true;
      const remaining = (this.leases.get(session) ?? 1) - 1;
      if (remaining) this.leases.set(session, remaining); else this.leases.delete(session);
      // Passive React cleanup can run before another view's lease is attached.
      setTimeout(() => {
        const state = session.snapshot;
        if (this.leases.has(session) || this.pinned.has(session) || session.userEditVersion || this.isOpen(session.id)
          || state.dirty || state.saving || state.conflict || state.locked || this.sessions.get(session.id) !== session) return;
        this.cancelSave(session); this.stops.get(session)?.(); this.stops.delete(session); this.sessions.delete(session.id);
        for (const listener of this.listeners) listener(state);
      }, 0);
    } };
  }

  private async openSession(path: string): Promise<DocumentSession> {
    await this.waitForPath(path);
    const existing = this.sessions.get(path);
    if (existing?.snapshot.dirty) return existing;
    if (existing) return this.refresh(path);
    const pending = this.pending.get(path);
    if (pending) return pending;
    const loading = api.read(path).then((file) => {
      const session = new WorkspaceDocumentSession(path, file.content, file.revision, (id, raw, revision) => api.write(id, raw, revision, file.vault));
      this.vaults.set(session, file.vault);
      this.sessions.set(path, session);
      let version = session.snapshot.version, locked = !!session.snapshot.locked, held = session.snapshot.conflict;
      this.stops.set(session, session.subscribe(() => {
        const snapshot = session.snapshot;
        if (snapshot.conflict && !held) void this.reconcile(session.id);
        if (!snapshot.dirty || snapshot.conflict || snapshot.locked) this.cancelSave(session);
        else if (snapshot.version !== version || locked || held) this.scheduleSave(session, 900);
        if (!snapshot.conflict) this.setDisk(session.id, undefined);
        version = snapshot.version;
        locked = !!snapshot.locked;
        held = snapshot.conflict;
        for (const listener of this.listeners) listener(snapshot);
      }));
      for (const listener of this.listeners) listener(session.snapshot);
      return session;
    }).finally(() => this.pending.delete(path));
    this.pending.set(path, loading);
    return loading;
  }

  /** Observe disk refreshes even when a session is dirty, without discarding it. */
  async refresh(path: string): Promise<DocumentSession> {
    const requested = this.sessions.get(path);
    await this.waitForPath(path);
    if (requested && this.sessions.get(path) !== requested) return requested;
    const existing = this.sessions.get(path);
    if (!existing) return this.open(path);
    if (!this.canRefresh(path)) { this.deferredRefreshes.add(path); return existing; }
    // A filesystem echo can precede the HTTP save response. Compare only after
    // the existing writer has settled, so its acknowledged bytes are savedRaw.
    await existing.whenSaved().catch(() => {});
    await this.waitForPath(path);
    if (this.sessions.get(path) !== existing) return existing;
    const pending = this.pending.get(path);
    if (pending) {
      this.refreshAgain.add(path);
      return pending.then(() => this.refreshAgain.delete(path) ? this.refresh(path) : existing);
    }
    const loading = (async () => {
      do {
        this.refreshAgain.delete(path);
        const revision = existing.snapshot.revision;
        const file = await api.read(path, this.vaults.get(existing));
        await existing.whenSaved().catch(() => {});
        if (this.sessions.get(path) !== existing) return existing;
        // A save completed during the read: its response may acknowledge bytes
        // newer than this read. Read again rather than rolling them back.
        if (existing.snapshot.revision !== revision) { this.refreshAgain.add(path); continue; }
        if (!this.canRefresh(path)) { this.deferredRefreshes.add(path); break; }
        if (!existing.acceptExternal(file.content, file.revision)) void this.reconcile(path);
      } while (this.refreshAgain.has(path));
      return existing;
    })().finally(() => this.pending.delete(path));
    this.pending.set(path, loading);
    return loading;
  }

  /** Background refresh: a file deleted behind an open session is not an error, the session keeps its text. */
  async refreshQuietly(path: string): Promise<void> {
    try { await this.refresh(path); }
    catch (error) { if ((error as { status?: number })?.status !== 404) throw error; }
  }

  async saveLeaving(path: string | null | undefined): Promise<void> {
    const session = path ? this.sessions.get(path) : undefined;
    if (!session) return;
    if (path && !this.canRefresh(path)) throw new Error('Vault 已切换，请先处理旧会话的内容');
    if (session.snapshot.locked) throw new Error('笔记正在移动，请稍后重试');
    // A disk-version review keeps the unsaved text in this session (and in a backup copy): leaving the tab is safe.
    if (session.snapshot.conflict) return;
    for (let attempt = 0; session.snapshot.dirty || session.snapshot.saving; attempt++) {
      try { await session.save(); break; }
      catch (error) {
        // A maintenance lease (sync publishing) is a pause, not a failure: wait it out.
        if ((error as { code?: string })?.code !== 'VAULT_BUSY' || attempt >= 8) throw error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    if (session.snapshot.conflict) return;
    if (session.snapshot.dirty || session.snapshot.locked) throw new Error('笔记保存期间又有修改，请保存后重试');
  }

  flushDeferredRefreshes() {
    for (const path of this.deferredRefreshes) if (this.canRefresh(path)) {
      this.deferredRefreshes.delete(path);
      void this.refresh(path).catch(error => this.onError(error));
    }
  }

  async pathsSettled() { await this.pathQueue.catch(() => {}); }

  /** Rename/delete callers share one save/freeze/identity transaction. */
  changePath<T>(from: string, to: string | undefined, work: () => Promise<T>, apply: () => void, validate?: () => void): Promise<T> {
    const job = this.pathQueue.catch(() => {}).then(async () => {
      this.pathVersion++;
      const loads = [...this.pending.values()];
      let done!: () => void;
      const gate = new Promise<void>(resolve => { done = resolve; });
      this.changing = { from, to, done: gate };
      const releases: (() => void)[] = [];
      try {
        await Promise.allSettled(loads);
        validate?.();
        const affected = [...this.sessions].filter(([id]) => this.under(id, from));
        const targets = to ? [...this.sessions].filter(([id]) => this.under(id, to) && !this.under(id, from)) : [];
        if (targets.some(([id, session]) => this.isOpen(id) || session.snapshot.dirty || session.snapshot.conflict || session.snapshot.saving))
          throw new Error('目标路径仍有打开、未保存或冲突的文档，请先处理后重试');
        for (const [id] of affected) await this.saveLeaving(id);
        for (const [, session] of affected) releases.push(session.holdEdits());
        if (affected.some(([, session]) => session.snapshot.dirty || session.snapshot.saving || session.snapshot.conflict))
          throw new Error('笔记保存期间又有修改，请保存后重试');
        validate?.();
        const result = await work();
        for (const [id, session] of targets) {
          this.cancelSave(session); this.stops.get(session)?.(); this.stops.delete(session); this.sessions.delete(id);
        }
        for (const [id, session] of affected) {
          this.sessions.delete(id);
          this.cancelSave(session);
          if (to) {
            const next = to + id.slice(from.length);
            this.sessions.set(next, session);
            session.relocate(next);
          } else { this.stops.get(session)?.(); this.stops.delete(session); }
        }
        apply();
        return result;
      } finally {
        for (const release of releases) release();
        this.changing = undefined;
        this.pathVersion++;
        done();
      }
    });
    this.pathQueue = job;
    return job;
  }

  private under(path: string, root: string) { return path === root || path.startsWith(root + '/'); }
  private async waitForPath(path: string) {
    const change = this.changing;
    if (change && (this.under(path, change.from) || change.to && this.under(path, change.to))) await change.done;
  }
  /** Saves run on a timer; any failure that is not a disk conflict is retried with backoff, never abandoned. */
  private scheduleSave(session: DocumentSession, delay: number) {
    this.cancelSave(session);
    this.timers.set(session, setTimeout(() => {
      this.timers.delete(session);
      if (isCalloutTypeEditing(session)) { this.scheduleSave(session, 900); return; }
      void session.save().then(() => {
        const streak = this.streaks.get(session);
        if (streak?.failures) {
          this.streaks.delete(session);
          void api.clearDraft(session.id).catch(() => {});
          this.onNotice(`${session.id} 已保存`);
        }
      }, (error: unknown) => {
        if (this.sessions.get(session.id) !== session || session.snapshot.conflict || !session.snapshot.dirty) return;
        const streak = this.streaks.get(session) ?? { failures: 0, draftVersion: -1 };
        this.streaks.set(session, streak);
        streak.failures++;
        if (streak.failures === 1) this.onError(error);
        void this.backUp(session);
        this.scheduleSave(session, Math.min(1000 * 2 ** Math.min(streak.failures, 4), 15000));
      });
    }, delay));
  }
  private cancelSave(session: DocumentSession) {
    clearTimeout(this.timers.get(session));
    this.timers.delete(session);
  }
}

export const documents = new DocumentRegistry();
