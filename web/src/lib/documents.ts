import { hasBoardContact } from './boardContact';
import { isBoard } from './board';
import { isCalloutTypeEditing } from './calloutReferenceTransactions';
import { DocumentSession, type DocumentSnapshot } from '@shale/markdown-core';
import { api } from './api';
import { WorkspaceDocumentSession } from './tags/folderSession';

type DiskVersion = { raw: string; revision: string | undefined };
type DiskRead = { file: Awaited<ReturnType<typeof api.read>> } | { missing: unknown };
type DraftFailure = { version: number };
type Draft = { version?: number; failure?: DraftFailure; pending?: Promise<void> };
type RecoveryNotice = { owner: object; dismiss?: () => void };

/** Workspace service, deliberately outside the renderer. */
export class DocumentRegistry {
  private sessions = new Map<string, DocumentSession>();
  private vaults = new WeakMap<DocumentSession, string>();
  private pending = new Map<string, Promise<DocumentSession>>();
  private refreshAgain = new Set<string>();
  private deferredRefreshes = new Set<string>();
  private listeners = new Set<(snapshot: DocumentSnapshot) => void>();
  private pathListeners = new Map<string, Set<() => void>>();
  private boardSince = new WeakMap<DocumentSession,number>();
  private timers = new Map<DocumentSession, ReturnType<typeof setTimeout>>();
  private stops = new Map<DocumentSession, () => void>();
  private pathQueue: Promise<unknown> = Promise.resolve();
  private disks = new Map<string, DiskVersion>();
  private archivedDisks = new WeakSet<DiskVersion>();
  private diskFailures = new WeakMap<DiskVersion, { message: string }>();
  private diskListeners = new Set<() => void>();
  private reconciling = new Map<string, Promise<void>>();
  private diskReadEpochs = new WeakMap<DocumentSession, number>();
  private lastDiskCheck = new WeakMap<DocumentSession, number>();
  private lastActivationCheck = new WeakMap<DocumentSession, number>();
  private missing = new WeakSet<DocumentSession>();
  private activationChecks = new WeakSet<DocumentSession>();
  private saveFailures = new WeakMap<DocumentSession, number>();
  private drafts = new WeakMap<DocumentSession, Draft>();
  private draftListeners = new Set<() => void>();
  private recoveryNotices = new Map<DocumentSession, RecoveryNotice | undefined>();
  private recoveryNoticeScheduled = false;
  /** The returned dismissal is bound to this notification, even when the text is reused. */
  onNotice: (message: string, sticky?: boolean) => (() => void) | void = () => {};
  pathVersion = 0;
  private changing: { changes: readonly { from: string; to?: string }[]; done: Promise<unknown> } | undefined;
  private pinned = new WeakSet<DocumentSession>();
  private leases = new Map<DocumentSession, number>();
  onError: (error: unknown) => void = console.error;
  isOpen: (path: string) => boolean = () => false;
  canRefresh: (path: string) => boolean = () => true;
  hasInlineDiskReview: (path: string) => boolean = () => false;

  get(path: string): DocumentSession | undefined { return this.sessions.get(path); }
  /** Current saved/unsaved state for explicit maintenance operations. */
  snapshots(): DocumentSnapshot[] { return [...this.sessions.values()].map(session => session.snapshot); }
  subscribe(listener: (snapshot: DocumentSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Observe a path even while its session is still loading, without pinning it. */
  subscribePath(path: string, listener: () => void): () => void {
    let listeners = this.pathListeners.get(path);
    if (!listeners) this.pathListeners.set(path, listeners = new Set());
    listeners.add(listener);
    return () => {
      if (listeners.delete(listener) && !listeners.size) this.pathListeners.delete(path);
    };
  }

  private notifyPath(path: string) {
    this.pathListeners.get(path)?.forEach(listener => listener());
  }

  private publish(snapshot: DocumentSnapshot) {
    this.notifyPath(snapshot.id);
    for (const listener of this.listeners) listener(snapshot);
  }

  pin(session: DocumentSession) { this.pinned.add(session); }

  /** The disk version awaiting review for a note whose unsaved text differs from it. */
  diskConflict(path: string) { return this.disks.get(path); }
  subscribeDiskConflicts(listener: () => void): () => void {
    this.diskListeners.add(listener);
    return () => { this.diskListeners.delete(listener); };
  }
  private setDisk(path: string, disk: DiskVersion | undefined) {
    if (disk ? this.disks.get(path)?.revision === disk.revision && this.disks.get(path)?.raw === disk.raw : !this.disks.has(path)) return;
    if (disk) this.disks.set(path, disk); else this.disks.delete(path);
    for (const listener of this.diskListeners) listener();
    const session = this.sessions.get(path);
    if (session) this.trackRecoveryNotice(session);
  }

  private trackRecoveryNotice(session: DocumentSession) {
    if (!this.recoveryNotices.has(session)) this.recoveryNotices.set(session, undefined);
    this.refreshRecoveryNotices();
  }

  /** Re-check after the workspace and CodeMirror have had a chance to mount or hide the inline review. */
  refreshRecoveryNotices = () => {
    if (!this.recoveryNotices.size || this.recoveryNoticeScheduled) return;
    this.recoveryNoticeScheduled = true;
    setTimeout(() => {
      this.recoveryNoticeScheduled = false;
      for (const [session, notice] of this.recoveryNotices) {
        const snapshot = session.snapshot;
        const isCurrent = this.sessions.get(snapshot.id) === session;
        const disk = isCurrent ? this.disks.get(snapshot.id) : undefined;
        const draftFailure = isCurrent && (snapshot.dirty || snapshot.conflict) ? this.drafts.get(session)?.failure : undefined;
        const diskFailure = disk ? this.diskFailures.get(disk) : undefined;
        const recovery = draftFailure ?? diskFailure ?? disk;
        if (!recovery) {
          notice?.dismiss?.();
          this.recoveryNotices.delete(session);
          continue;
        }
        if (disk && this.hasInlineDiskReview(snapshot.id)) {
          notice?.dismiss?.();
          this.recoveryNotices.set(session, undefined);
          continue;
        }
        if (notice?.owner === recovery) continue;
        notice?.dismiss?.();
        const message = draftFailure ? `${snapshot.id} 的恢复草稿保存失败，编辑仍保留在会话中`
          : diskFailure?.message ?? `${snapshot.id} 在磁盘上有另一个版本，请在笔记顶部逐块审阅后保存`;
        this.recoveryNotices.set(session, { owner: recovery, dismiss: this.onNotice(message, true) || undefined });
      }
    }, 0);
  }

  /**
   * The reviewed disk version remains available until the CAS write succeeds.
   * A different disk revision requires a fresh review, while other errors can be retried.
   */
  async finishDiskReview(path: string): Promise<void> {
    const session = this.sessions.get(path), disk = this.disks.get(path);
    if (!session || !disk) throw new Error('磁盘版本审阅状态已变化，请重试');
    const isCurrent = () => this.sessions.get(path) === session && this.disks.get(path) === disk && session.snapshot.conflict;
    try {
      if (!this.archivedDisks.has(disk)) {
        try {
          const result = await api.saveDraft(path, disk.raw, 'disk', this.vaults.get(session));
          if (result?.ok !== true) throw new Error('无效的备份响应');
        } catch (cause) {
          throw Object.assign(new Error(`无法保存磁盘版本的备份，已保留审阅：${cause instanceof Error ? cause.message : String(cause)}`, { cause }),
            { code: 'DISK_BACKUP_FAILED' });
        }
        this.archivedDisks.add(disk);
      }
      if (!isCurrent()) throw new Error('磁盘版本审阅状态已变化，请重试');
      await session.save(undefined, { revision: disk.revision, isCurrent });
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'REVISION_CONFLICT' && isCurrent()) {
        this.diskReadEpochs.set(session, (this.diskReadEpochs.get(session) ?? 0) + 1);
        await this.reconcile(path);
      }
      if (isCurrent()) {
        const message = code === 'DISK_BACKUP_FAILED' ? '磁盘版本备份失败' : '未能写入已审阅的内容';
        const detail = `${path}：${message}，请打开笔记重试完成审阅`;
        if (this.diskFailures.get(disk)?.message !== detail) {
          this.diskFailures.set(disk, { message: detail });
          this.trackRecoveryNotice(session);
        }
      }
      throw error;
    }
  }

  /**
   * A conflicted or externally changed session meets the disk. Benign differences re-base silently;
   * a real difference is queued for diff review. Unsaved text is never discarded or left unreachable.
   */
  reconcile(path: string): Promise<void> {
    const running = this.reconciling.get(path);
    if (running) return running;
    const session = this.sessions.get(path);
    if (!session || this.temporary.has(session)) return Promise.resolve();
    const job = this.readCurrentDisk(path, session, result => {
      if (!this.canRefresh(path)) { this.deferredRefreshes.add(path); return; }
      this.applyReconciliation(session, 'file' in result ? result.file : null);
    }).catch(error => {
      // The disk could not be read (offline, busy): the edits stay in memory and the check repeats.
      this.onError(error);
      if (this.sessions.get(path) === session && session.snapshot.conflict)
        setTimeout(() => { if (this.sessions.get(path) === session && session.snapshot.conflict) void this.reconcile(path); }, 3000);
    }).finally(() => this.reconciling.delete(path));
    this.reconciling.set(path, job);
    return job;
  }

  private applyReconciliation(session: DocumentSession, disk: { content: string; revision?: string } | null) {
    const path = session.id, current = this.disks.get(path);
    if (current && disk?.content === current.raw && disk.revision === current.revision) return;
    if (!current && !session.snapshot.dirty) {
      if (disk) session.acceptExternal(disk.content, disk.revision); else session.clearConflict();
      return;
    }
    if (disk && session.reconcileDisk(disk.content, disk.revision) === 'review') {
      this.setDisk(path, { raw: disk.content, revision: disk.revision });
    } else if (!disk) {
      session.reconcileDisk(null);
      this.onNotice(`${path} 在磁盘上已被删除，已保留你的版本并将重新创建`);
    }
  }

  private async readCurrentDisk(path: string, session: DocumentSession, apply: (result: DiskRead) => void): Promise<void> {
    while (this.sessions.get(path) === session) {
      // Filesystem notifications can precede the HTTP save acknowledgement.
      // Inspect the current writer on both sides of the read.
      await session.whenSaved().catch(() => {});
      if (this.sessions.get(path) !== session) return;
      const base = session.saveBase, review = this.disks.get(path), epoch = this.diskReadEpochs.get(session);
      let result: DiskRead;
      try { result = { file: await api.read(path, this.vaults.get(session)) }; }
      catch (error) {
        if ((error as { status?: number })?.status !== 404) throw error;
        result = { missing: error };
      }
      await session.whenSaved().catch(() => {});
      if (this.sessions.get(path) !== session) return;
      if (session.saveBase !== base || this.disks.get(path) !== review || this.diskReadEpochs.get(session) !== epoch) continue;
      this.lastDiskCheck.set(session, Date.now());
      if ('missing' in result) this.missing.add(session); else this.missing.delete(session);
      apply(result);
      return;
    }
  }

  draftStatus(path: string): 'pending' | 'saved' | 'failed' {
    const session = this.sessions.get(path);
    if (!session) return 'pending';
    const draft = this.drafts.get(session), { version } = session.snapshot;
    if (draft?.version === version) return 'saved';
    if (draft?.failure?.version === version) return 'failed';
    return 'pending';
  }

  subscribeDrafts = (listener: () => void): (() => void) => {
    this.draftListeners.add(listener);
    return () => { this.draftListeners.delete(listener); };
  };

  private notifyDraft() { for (const listener of this.draftListeners) listener(); }

  private queueDraft(session: DocumentSession, work: (draft: Draft) => Promise<void>): Promise<void> {
    const draft = this.drafts.get(session) ?? {};
    this.drafts.set(session, draft);
    const next = (draft.pending ?? Promise.resolve()).then(() => work(draft)).finally(() => {
      if (draft.pending === next) draft.pending = undefined;
    });
    draft.pending = next;
    return next;
  }

  /** Unsaved text must also exist outside renderer memory while it cannot be written. */
  private backUp(session: DocumentSession): Promise<void> {
    return this.queueDraft(session, async draft => {
      const snapshot = session.snapshot;
      if ((!snapshot.dirty && !snapshot.conflict) || draft.version === snapshot.version) return;
      try {
        const result = await api.saveDraft(snapshot.id, snapshot.raw, 'draft', this.vaults.get(session));
        if (result?.ok !== true) throw new Error('无效的草稿响应');
        draft.version = snapshot.version;
        draft.failure = undefined;
      } catch (error) {
        if (draft.failure?.version !== snapshot.version) {
          console.warn('Recovery draft save failed', error);
          draft.failure = { version: snapshot.version };
        }
      }
      this.notifyDraft();
      this.trackRecoveryNotice(session);
    });
  }

  async retryConflictDraft(path: string): Promise<void> {
    const session = this.sessions.get(path);
    if (!session?.snapshot.conflict || !this.canRefresh(path)) return;
    await this.backUp(session);
    if (this.sessions.get(path) === session && session.snapshot.conflict && this.draftStatus(path) === 'failed' && !this.timers.has(session))
      this.scheduleDraft(session, 3000);
  }

  private clearSavedDraft(session: DocumentSession) {
    const draft = this.drafts.get(session);
    if (!draft?.pending && draft?.version === undefined && !draft?.failure) return;
    this.refreshRecoveryNotices();
    const path = session.id;
    void this.queueDraft(session, async state => {
      if (session.snapshot.dirty || session.snapshot.conflict || session.id !== path) return;
      await api.clearDraft(path, this.vaults.get(session)).catch(() => {});
      state.version = undefined;
      state.failure = undefined;
      this.notifyDraft();
    });
  }

  async open(path: string): Promise<DocumentSession> {
    const session = await this.openSession(path);
    this.pin(session);
    return session;
  }

  /**
   * An existing, retained tab can paint its current session without awaiting a
   * full disk GET. Watcher/reconnect refreshes remain authoritative; a quiet
   * periodic check also covers a missed event without serializing tab clicks.
   * Cold or known-deleted clean notes still require a successful disk read.
   */
  async openForActivation(path: string): Promise<DocumentSession> {
    await this.waitForPath(path);
    const session = this.sessions.get(path);
    if (!session) return this.open(path);
    if (session.snapshot.locked) throw new Error('笔记正在移动，请稍后重试');
    if (this.temporary.has(session)) return session;
    if (this.missing.has(session) && !session.snapshot.dirty) return this.open(path);
    this.pin(session);
    const stale = () => Date.now() - Math.max(this.lastDiskCheck.get(session) ?? 0, this.lastActivationCheck.get(session) ?? 0) >= 5000;
    if (!session.snapshot.dirty && this.canRefresh(path) && !this.pending.has(path)
      && !this.activationChecks.has(session) && stale()) {
      this.activationChecks.add(session);
      setTimeout(() => {
        this.activationChecks.delete(session);
        if (this.sessions.get(path) !== session || !this.canRefresh(path) || this.pending.has(path) || session.snapshot.dirty
          || !stale()) return;
        // Throttle failed checks as well as successful ones during backend outages.
        this.lastActivationCheck.set(session, Date.now());
        void this.refreshQuietly(path).then(() => {
          if (this.sessions.get(path) === session && this.missing.has(session) && !session.snapshot.dirty)
            this.onNotice(`${path} 在磁盘上已被删除，当前会话仅保留缓存内容`);
        }).catch(error => this.onError(error));
      }, 0);
    }
    return session;
  }

  /** Invalidate a cached existence check immediately, even before the tree refresh. */
  markDeleted(path: string, recursive = false) {
    for (const [id, session] of this.sessions) if (id === path || (recursive && this.under(id, path))) {
      this.missing.add(session);
      this.diskReadEpochs.set(session, (this.diskReadEpochs.get(session) ?? 0) + 1);
    }
  }

  /** True only if the session can be hidden without losing the newest edits. */
  canRetain(path: string): boolean {
    const session = this.sessions.get(path);
    return !session || (this.canRefresh(path) && !session.snapshot.locked &&
      ((!session.snapshot.dirty && !session.snapshot.conflict && !session.snapshot.saving) || this.draftStatus(path) === 'saved'));
  }

  /** Keep the session and normal autosave alive; require durable recovery first. */
  async prepareRetained(path: string): Promise<void> {
    const session = this.sessions.get(path);
    if (!session) return;
    const ensureCurrent = () => {
      if (this.sessions.get(path) !== session || session.snapshot.locked) throw new Error('笔记正在移动，请稍后重试');
      if (!this.canRefresh(path)) throw new Error('Vault 已切换，请先处理旧会话的内容');
    };
    for (let attempt = 0; attempt < 4; attempt++) {
      ensureCurrent();
      if (this.canRetain(path)) break;
      // Undo can restore the old baseline while an older write is in flight.
      // Wait for that unusual case: "clean" is not yet a durable baseline.
      if (session.snapshot.saving && !session.snapshot.dirty && !session.snapshot.conflict)
        await session.whenSaved().catch(() => {});
      else await this.backUp(session);
      ensureCurrent();
      if (this.draftStatus(path) === 'failed' && !this.canRetain(path))
        throw new Error(`${path} 的恢复草稿保存失败，已保留当前标签和编辑，请重试`);
    }
    if (!this.canRetain(path)) throw new Error('准备切换期间笔记又有修改，请稍后重试');
    if (session.snapshot.dirty && !session.snapshot.conflict && !session.snapshot.saving && !this.timers.has(session))
      this.scheduleSave(session, 900);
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
        this.publish(state);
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
    const loading = api.read(path).then(file => this.register(path, file.content, file.revision, file.vault))
      .finally(() => this.pending.delete(path));
    this.pending.set(path, loading);
    return loading;
  }

  // A provisional path is a workspace identity only. Never read, replace or
  // reconcile a real file that appears at the same path while a chat is open.
  private temporary = new Map<DocumentSession, () => boolean>();
  onCreated: (path: string) => void = () => {};
  temporaryPaths() { return Array.from(this.temporary.keys(), doc => doc.id); }
  isTemporary(path: string) {
    const doc = this.sessions.get(path);
    return !!doc && this.temporary.has(doc);
  }

  startTemporary(path: string, raw: string, vault: string, retain: (doc: DocumentSession) => boolean) {
    if (this.sessions.has(path) || this.pending.has(path)) throw Error('此名称已被使用，请重试。');
    return this.register(path, raw, undefined, vault, retain);
  }

  discardTemporary(path: string) {
    const doc = this.sessions.get(path);
    if (!doc || doc.snapshot.dirty || doc.snapshot.saving || doc.snapshot.locked) return false;
    const retain = this.temporary.get(doc);
    if (!retain || retain()) return false;
    this.cancelSave(doc);
    this.stops.get(doc)?.();
    this.stops.delete(doc);
    this.sessions.delete(path);
    this.temporary.delete(doc);
    this.notifyPath(path);
    return true;
  }

  // Explicit save, naming or task assignment can precede the first edit.
  async keepTemporary(path: string, destination = path) {
    const doc = this.sessions.get(path);
    if (!doc || !this.temporary.has(doc)) return;
    if (doc.snapshot.saving || (doc.snapshot.locked && destination === path)) throw Error('对话正在保存，请稍后重试。');
    const release = doc.holdEdits();
    try {
      const { raw } = doc.snapshot;
      const result = await api.createText(destination, raw, this.vaults.get(doc));
      doc.rebase(raw, result.revision);
      this.temporary.delete(doc);
      if (destination === path) this.onCreated(path);
    } finally { release(); }
  }

  private register(path: string, raw: string, revision: string | undefined, vault: string,
    retain?: (doc: DocumentSession) => boolean): DocumentSession {
    const session: DocumentSession = new WorkspaceDocumentSession(path, raw, revision, async (id, content, base) => {
      if (!this.temporary.has(session)) return api.write(id, content, base, vault);
      // The first write already includes the question. createOnly is atomic,
      // even if another device has just synchronized a file with this name.
      const result = await api.createText(id, content, vault);
      this.temporary.delete(session);
      this.onCreated(id);
      return result;
    }, this);
    if (retain) this.temporary.set(session, () => retain(session));
    this.vaults.set(session, vault);
    this.lastDiskCheck.set(session, Date.now());
    this.sessions.set(path, session);
    let previous = session.snapshot;
    this.stops.set(session, session.subscribe(() => {
      const snapshot = session.snapshot;
      const changed = snapshot.version !== previous.version;
      if (snapshot.conflict) {
        if (!previous.conflict) {
          this.cancelSave(session);
          void this.reconcile(session.id);
          void this.retryConflictDraft(session.id);
        } else if (changed) {
          this.scheduleDraft(session, 900);
          this.notifyDraft();
        }
      } else {
        if (!snapshot.dirty || snapshot.locked) { this.cancelSave(session); this.boardSince.delete(session); }
        else if (changed || !previous.dirty || previous.locked || previous.conflict) {
          if (isBoard(snapshot.text)) {
            const now = performance.now(), since = this.boardSince.get(session) ?? now;
            this.boardSince.set(session,since);
            this.scheduleSave(session, Math.max(0, Math.min(350, 1500 - (now - since))));
          } else this.scheduleSave(session, 900);
        }
        this.setDisk(session.id, undefined);
        if (!snapshot.dirty && (previous.dirty || previous.conflict)) this.clearSavedDraft(session);
      }
      previous = snapshot;
      this.publish(snapshot);
    }));
    this.publish(session.snapshot);
    return session;
  }

  /** Observe disk refreshes even when a session is dirty, without discarding it. */
  async refresh(path: string): Promise<DocumentSession> {
    const requested = this.sessions.get(path);
    await this.waitForPath(path);
    if (requested && this.sessions.get(path) !== requested) return requested;
    const existing = this.sessions.get(path);
    if (!existing) return this.open(path);
    if (this.temporary.has(existing)) return existing;
    if (!this.canRefresh(path)) { this.deferredRefreshes.add(path); return existing; }
    const pending = this.pending.get(path);
    if (pending) {
      this.refreshAgain.add(path);
      return pending.then(() => this.refreshAgain.delete(path) ? this.refresh(path) : existing);
    }
    const loading = (async () => {
      do {
        this.refreshAgain.delete(path);
        await this.readCurrentDisk(path, existing, result => {
          if (!this.canRefresh(path)) { this.deferredRefreshes.add(path); return; }
          if ('missing' in result) throw result.missing;
          this.applyReconciliation(existing, result.file);
        });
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
    // Conflict tabs may close. Attempt to flush the latest edit, even if the
    // background timer has not yet run, and keep reporting backup failures.
    if (session.snapshot.conflict) { await this.retryConflictDraft(session.id); return; }
    let busyAttempts = 0;
    let dirtyPasses = 0;
    while (session.snapshot.dirty || session.snapshot.saving) {
      try {
        await session.save();
        busyAttempts = 0;
        if (!session.snapshot.dirty || ++dirtyPasses >= 4) break;
      } catch (error) {
        if (session.snapshot.conflict) break;
        // A maintenance lease (sync publishing) is a pause, not a failure: wait it out.
        if ((error as { code?: string })?.code !== 'VAULT_BUSY' || ++busyAttempts > 24) throw error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    if (session.snapshot.conflict) { await this.retryConflictDraft(session.id); return; }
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
      this.changing = { changes: [{ from, to }], done: gate };
      const releases: (() => void)[] = [];
      try {
        await Promise.allSettled(loads);
        validate?.();
        const affected = [...this.sessions].filter(([id]) => this.under(id, from));
        const targets = to ? [...this.sessions].filter(([id]) => this.under(id, to) && !this.under(id, from)) : [];
        if (targets.some(([id, session]) => this.temporary.has(session) || this.isOpen(id) || session.snapshot.dirty || session.snapshot.conflict || session.snapshot.saving))
          throw new Error('目标路径仍有打开、未保存或冲突的文档，请先处理后重试');
        // A temporary document can be explicitly saved under a different
        // name even if the first create failed because its name was taken.
        const naming = to && this.isTemporary(from) ? from : undefined;
        for (const [id] of affected) if (id !== naming) await this.saveLeaving(id);
        for (const [, session] of affected) releases.push(session.holdEdits());
        if (affected.some(([id, session]) => (id !== naming && session.snapshot.dirty) || session.snapshot.saving || session.snapshot.conflict))
          throw new Error('笔记保存期间又有修改，请保存后重试');
        validate?.();
        const result = await work();
        for (const [id, session] of targets) {
          this.cancelSave(session); this.stops.get(session)?.(); this.stops.delete(session); this.temporary.delete(session); this.sessions.delete(id);
          this.notifyPath(id);
        }
        for (const [id, session] of affected) {
          this.sessions.delete(id);
          this.notifyPath(id);
          this.cancelSave(session);
          if (to) {
            const next = to + id.slice(from.length);
            this.sessions.set(next, session);
            session.relocate(next);
          } else { this.stops.get(session)?.(); this.stops.delete(session); this.temporary.delete(session); }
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

  /** Batch move shares one save/freeze/identity transaction across all items. */
  changePaths<T>(
    moves: readonly { from: string; to: string }[],
    work: (ready: { from: string; to: string }[]) => Promise<{ result: T; applied: readonly { from: string; to: string }[] }>,
    apply: (applied: readonly { from: string; to: string }[]) => void,
  ): Promise<{ result: T | undefined; blocked: { from: string; to: string; error: string }[] }> {
    const job = this.pathQueue.catch(() => {}).then(async () => {
      this.pathVersion++;
      const loads = [...this.pending.values()];
      let done!: () => void;
      const gate = new Promise<void>(resolve => { done = resolve; });
      this.changing = { changes: moves, done: gate };
      const releases: (() => void)[] = [];
      try {
        await Promise.allSettled(loads);
        const ready: { from: string; to: string }[] = [];
        const blocked: { from: string; to: string; error: string }[] = [];
        for (const move of moves) {
          const targets = [...this.sessions].filter(([id]) => this.under(id, move.to) && !this.under(id, move.from));
          if (targets.some(([id, session]) => this.temporary.has(session) || this.isOpen(id) || session.snapshot.dirty || session.snapshot.conflict || session.snapshot.saving)) {
            blocked.push({ ...move, error: '目标路径仍有打开、未保存或冲突的文档，请先处理后重试' });
            continue;
          }
          const affected = [...this.sessions].filter(([id]) => this.under(id, move.from));
          const itemReleases: (() => void)[] = [];
          try {
            for (const [id] of affected) await this.saveLeaving(id);
            for (const [, session] of affected) itemReleases.push(session.holdEdits());
            if (affected.some(([, session]) => session.snapshot.dirty || session.snapshot.saving || session.snapshot.conflict))
              throw new Error('笔记保存期间又有修改，请保存后重试');
            releases.push(...itemReleases);
            ready.push(move);
          } catch (error) {
            for (const release of itemReleases) release();
            blocked.push({ ...move, error: error instanceof Error ? error.message : String(error) });
          }
        }
        if (!ready.length) return { result: undefined, blocked };
        const { result, applied } = await work(ready);
        if (applied.length) {
          const obsolete = [...this.sessions].filter(([id]) =>
            applied.some(move => this.under(id, move.to) && !this.under(id, move.from)));
          for (const [id, session] of obsolete) {
            this.cancelSave(session); this.stops.get(session)?.(); this.stops.delete(session); this.temporary.delete(session); this.sessions.delete(id);
            this.notifyPath(id);
          }
          const relocated: { old: string; next: string; session: DocumentSession }[] = [];
          for (const [id, session] of this.sessions) {
            const match = applied.find(move => this.under(id, move.from));
            if (!match) continue;
            relocated.push({ old: id, next: match.to + id.slice(match.from.length), session });
          }
          for (const { old, session } of relocated) {
            this.sessions.delete(old);
            this.notifyPath(old);
            this.cancelSave(session);
          }
          for (const { next, session } of relocated) {
            this.sessions.set(next, session);
            session.relocate(next);
          }
          apply(applied);
        }
        return { result, blocked };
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
    if (change && change.changes.some(item => this.under(path, item.from) || (item.to !== undefined && this.under(path, item.to)))) await change.done;
  }
  /** Saves run on a timer; any failure that is not a disk conflict is retried with backoff, never abandoned. */
  private scheduleSave(session: DocumentSession, delay: number) {
    this.cancelSave(session);
    this.timers.set(session, setTimeout(() => {
      this.timers.delete(session);
      const since=this.boardSince.get(session);
      if (since!==undefined && hasBoardContact(session)) {
        const remaining=1500-(performance.now()-since);
        if (remaining>0) { this.scheduleSave(session,Math.min(100,remaining)); return; }
      }
      this.boardSince.delete(session);
      if (isCalloutTypeEditing(session)) { this.scheduleSave(session, 900); return; }
      void session.save().then(() => {
        if (!session.snapshot.dirty && this.saveFailures.delete(session)) this.onNotice(`${session.id} 已保存`);
      }, (error: unknown) => {
        if (this.sessions.get(session.id) !== session || session.snapshot.conflict || !session.snapshot.dirty) return;
        const failures = (this.saveFailures.get(session) ?? 0) + 1;
        this.saveFailures.set(session, failures);
        const busy = (error as { code?: string })?.code === 'VAULT_BUSY';
        if (busy ? failures === 2 : failures === 1) this.onError(error);
        void this.backUp(session);
        this.scheduleSave(session, busy ? Math.min(500 * failures, 2000) : Math.min(1000 * 2 ** Math.min(failures, 4), 15000));
      });
    }, delay));
  }
  private scheduleDraft(session: DocumentSession, delay: number) {
    this.cancelSave(session);
    this.timers.set(session, setTimeout(() => {
      this.timers.delete(session);
      void this.retryConflictDraft(session.id);
    }, delay));
  }
  private cancelSave(session: DocumentSession) {
    clearTimeout(this.timers.get(session));
    this.timers.delete(session);
  }
}

export async function saveSessionRetryingBusy(session: DocumentSession, maxAttempts = 20, intervalMs = 500): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try { await session.save(); return; }
    catch (error) {
      if ((error as { code?: string })?.code !== 'VAULT_BUSY' || attempt >= maxAttempts) throw error;
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
  }
}

export const documents = new DocumentRegistry();
