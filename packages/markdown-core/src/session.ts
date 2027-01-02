import { SourceDocument, changesBetween, type SourceChange } from './source.js';
import { analyzeMarkdown, type MarkdownModel } from './syntax.js';

export interface DocumentSnapshot {
  readonly historyState?: { owner: string; value: unknown };
  readonly id: string;
  readonly version: number;
  readonly text: string;
  readonly raw: string;
  readonly revision: string | undefined;
  readonly dirty: boolean;
  readonly saving: boolean;
  readonly conflict: boolean;
  readonly locked?: boolean;
}
type SaveBase = Readonly<{ raw: string; revision: string | undefined }>;
export type DiskReviewSave = { revision: string | undefined; isCurrent: () => boolean };
export type DocumentWriter = (id: string, raw: string, baseRevision?: string) => Promise<{ revision?: string }>;
export interface EditHistoryState { owner: string; before: unknown; after: unknown }
export interface SessionEdit {
  session: DocumentSession;
  version: number;
  changes: readonly SourceChange[];
  origin: string;
  joinPrevious?: boolean;
}
type UndoGroup = { edits: SourceChange[][]; origin: string; at: number; state?: EditHistoryState };

/** One session per document. Views own selections; only this object owns saves. */
export class DocumentSession {
  private source: SourceDocument;
  private base: SaveBase;
  private version = 0;
  private saving = false;
  private conflict = false;
  private pending: Promise<void> | undefined;
  private requested = false;
  private listeners = new Set<() => void>();
  private changeListeners = new Set<(changes: readonly SourceChange[]) => void>();
  private undoStack: UndoGroup[] = [];
  private redoStack: UndoGroup[] = [];
  private current: DocumentSnapshot;
  private model: MarkdownModel | undefined;
  private historyState: DocumentSnapshot['historyState'];
  private userEdits = 0;
  private editLocks = 0;
  private deferredEmits?: (readonly SourceChange[])[];
  get userEditVersion(): number { return this.userEdits; }

  constructor(private documentId: string, raw: string, revision: string | undefined, private writer: DocumentWriter) {
    this.source = new SourceDocument(raw);
    this.base = { raw, revision };
    this.current = this.createSnapshot();
  }

  get snapshot(): DocumentSnapshot { return this.current; }
  /** Identity of the acknowledged disk baseline, including rewrites with an unchanged revision. */
  get saveBase(): SaveBase { return this.base; }
  get id(): string { return this.documentId; }
  /** Validate the entire in-memory batch before publishing any session notifications. */
  static editTogether(edits: readonly SessionEdit[]): void {
    if (new Set(edits.map(edit => edit.session)).size !== edits.length) throw new Error('A session may occur only once in an edit batch');
    for (const edit of edits) {
      if (edit.session.editLocks || edit.session.deferredEmits || edit.session.version !== edit.version)
        throw new Error('Document changed or is locked before the edit batch');
      // SourceDocument owns range/overlap validation and raw-byte preservation.
      new SourceDocument(edit.session.source.raw).apply(edit.changes);
    }
    for (const edit of edits) edit.session.deferredEmits = [];
    try {
      for (const edit of edits) edit.session.edit(edit.version, edit.changes, edit.origin, undefined, { joinPrevious: edit.joinPrevious });
    } finally {
      const notifications = edits.map(edit => ({ session: edit.session, batches: edit.session.deferredEmits! }));
      for (const item of notifications) item.session.deferredEmits = undefined;
      for (const item of notifications) item.session.emit(item.batches);
    }
  }
  /** Explicit file operations freeze edits while saving and changing identity. */
  holdEdits(): () => void {
    this.editLocks++;
    this.emit();
    let released = false;
    return () => { if (!released) { released = true; this.editLocks--; this.emit(); } };
  }
  relocate(id: string): void {
    if (this.saving || this.current.dirty || this.conflict) throw new Error('Save the document before changing its path');
    this.documentId = id;
    this.model = undefined;
    this.version++;
    this.emit();
  }
  /** Lazy, shared by views/embeds/metadata, unaffected by save-state snapshots. */
  get analysis(): MarkdownModel {
    if (this.model?.version === this.version) return this.model;
    this.model = analyzeMarkdown(this.source.text, this.id, this.version);
    return this.model;
  }
  /** Adopt the model the originating editor already computed for this exact text. */
  acceptAnalysis(model: MarkdownModel): void {
    if (model.id === this.id && model.text === this.source.text) {
      this.model = model.version === this.version ? model : { ...model, version: this.version };
    }
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  /** Exact normalized patches for mapping pending operations before view updates. */
  subscribeChanges = (listener: (changes: readonly SourceChange[]) => void): (() => void) => {
    this.changeListeners.add(listener);
    return () => { this.changeListeners.delete(listener); };
  };

  edit(baseVersion: number, changes: readonly SourceChange[], origin = 'edit', state?: EditHistoryState,
    { joinPrevious, analysis }: { joinPrevious?: boolean; analysis?: MarkdownModel } = {}): void {
    if (this.editLocks) throw new Error('Document path is changing; editing is temporarily paused');
    if (baseVersion !== this.version) throw new Error('Document changed before edit could be applied');
    if (!changes.length) return;
    this.historyState = undefined;
    const before = this.source.raw;
    const inverse = this.source.apply(changes);
    if (this.source.raw === before) return;
    if (origin !== 'format') this.userEdits++;
    const now = Date.now();
    const previous = this.undoStack.at(-1);
    // A checkpoint replaces the complete output of the preceding checkpoint.
    // Keep the first inverse and adjust only its span. An intervening edit,
    // undo/redo, different request or rebased range starts a new group.
    const last = previous?.edits[0]?.[0];
    if (last && origin.startsWith('checkpoint:') && previous?.origin === origin && previous.at > 0 &&
        !state && !previous.state && previous.edits.length === 1 && previous.edits[0].length === 1 &&
        changes.length === 1 && last.from === changes[0].from && last.to === changes[0].to) {
      last.to = inverse[0].to;
      previous.at = now;
    } else if (previous && (joinPrevious || previous.origin === origin && (origin.startsWith('input.type:') && now - previous.at < 500 || origin.startsWith('snippet:') || origin.startsWith('vim:')))) {
      previous.edits.push(inverse);
      previous.at = now;
      if (previous.state && state?.owner === previous.state.owner) previous.state.after = state.after;
    } else this.undoStack.push({ edits: [inverse], origin, at: now, state });
    if (origin === 'board' && this.undoStack.length > 120) this.undoStack.splice(0, this.undoStack.length - 120);
    this.redoStack = [];
    this.version++;
    // Synchronous observers (embeds, chat navigation) must see the editor's model
    // on their first read, before they trigger a second parse of the same revision.
    if (analysis) this.acceptAnalysis(analysis);
    this.emit([changes]);
  }

  /** Compatibility for callers supplying a complete editor string; patch only its difference. */
  setText(text: string, origin = 'replace'): void {
    this.replaceText(text, origin, false);
  }

  /** Compatibility adapters that already computed exact raw-source patches. */
  setRawText(text: string, origin = 'replace.raw'): void {
    this.replaceText(text, origin, true);
  }

  private replaceText(text: string, origin: string, preserveRaw: boolean): void {
    const normalized = text.replace(/^\ufeff/, '').replace(/\r\n|\r/g, '\n');
    const before = this.source.text;
    if (before === normalized) return;
    const raw = preserveRaw ? new SourceDocument(text) : undefined;
    let delta=0;
    const changes=changesBetween(before,normalized).map(change=>{
      const start=change.from+delta;delta+=change.insert.length-(change.to-change.from);
      return {...change,...(raw?{rawInsert:raw.raw.slice(raw.rawOffset(start),raw.rawOffset(start+change.insert.length))}:{})};
    });
    this.edit(this.version, changes, origin);
  }

  undo(): boolean { return this.moveHistory(this.undoStack, this.redoStack, false); }
  redo(): boolean { return this.moveHistory(this.redoStack, this.undoStack, true); }

  /** External updates are accepted only when they cannot discard local work. */
  acceptExternal(raw: string, revision?: string): boolean {
    if (raw === this.base.raw) {
      // Identical bytes: only the remembered identity (and a stale conflict flag) can be out of date.
      const stale = revision !== this.base.revision || this.conflict && !this.current.dirty;
      if (revision !== undefined && revision !== this.base.revision) this.base = { raw, revision };
      if (!this.current.dirty) this.conflict = false;
      if (stale) this.emit();
      return true;
    }
    if (this.current.dirty || this.saving) { this.conflict = true; this.emit(); return false; }
    const source = new SourceDocument(raw);
    const changes = changesBetween(this.source.text, source.text);
    this.source = source;
    this.base = { raw, revision };
    this.version++;
    this.undoStack = [];
    this.redoStack = [];
    this.historyState = undefined;
    this.conflict = false;
    this.emit([changes]);
    return true;
  }

  /**
   * The disk version differs from the one this session was built on while it holds unsaved text.
   * Never silently choose: benign differences re-base at once, real ones go to diff review.
   * `raw === null` means the file was deleted; the local text is kept and re-creates it.
   */
  reconcileDisk(raw: string | null, revision?: string): 'rebased' | 'review' {
    if (raw === null || raw === this.source.raw || raw === this.base.raw) {
      if (raw === null || raw !== this.base.raw || revision !== this.base.revision || this.conflict)
        this.rebase(raw ?? '', raw === null ? undefined : revision);
      return 'rebased';
    }
    if (!this.conflict) { this.conflict = true; this.emit(); }
    return 'review';
  }

  /** Last persisted revision token (used to ignore self-write watcher echoes). */
  get baseRevision(): string | undefined { return this.base.revision; }

  /** Adopt a disk version as the new save base while keeping the current text; the next save writes over it. */
  rebase(raw: string, revision: string | undefined): void {
    this.base = { raw, revision };
    this.conflict = false;
    this.emit();
  }

  clearConflict(): void {
    if (!this.conflict) return;
    this.conflict = false;
    this.emit();
  }

  save(expectedRaw?: string, diskReview?: DiskReviewSave): Promise<void> {
    if (expectedRaw !== undefined && this.source.raw !== expectedRaw)
      return Promise.reject(new Error('Reviewed content changed before save; edits were preserved'));
    if (diskReview && (!this.conflict || this.pending || !diskReview.isCurrent()))
      return Promise.reject(new Error('磁盘版本审阅状态已变化，请重试'));
    if (this.conflict && !diskReview)
      return Promise.reject(Object.assign(new Error('磁盘上的版本与本机不同，保存已暂停，未保存内容仍保留；请在笔记顶部审阅两个版本'), { code: 'DISK_REVIEW_PENDING' }));
    // A failed reviewed write keeps the original baseline and conflict.
    if (!this.pending && !diskReview && this.source.raw === this.base.raw) return Promise.resolve();
    this.requested = true;
    if (this.pending) return this.pending;
    // Publish the shared promise before persist can notify listeners, skip a
    // write, or throw synchronously and clear pending in its finally block.
    let resolve!: () => void, reject!: (error: unknown) => void;
    const pending = this.pending = new Promise<void>((ok, fail) => { resolve = ok; reject = fail; });
    void this.persist(diskReview).then(resolve, reject);
    return pending;
  }

  /** Await an existing writer without requesting another save or formatting. */
  whenSaved(): Promise<void> { return this.pending ?? Promise.resolve(); }

  private async persist(review?: { revision: string | undefined }): Promise<void> {
    this.saving = true;
    this.emit();
    try {
      while (this.requested) {
        this.requested = false;
        if (!review && this.source.raw === this.base.raw) continue;
        const raw = this.source.raw;
        // Even when adopting the exact disk bytes, check that the reviewed revision is current.
        const result = await this.writer(this.id, raw, review ? review.revision : this.base.revision);
        this.base = { raw, revision: result.revision };
        if (review) { this.conflict = false; review = undefined; }
      }
    } catch (error) {
      // Only a revision mismatch means the disk differs. Other 409s (maintenance lease, Vault switch) are
      // transient or unrelated and must never lock the session; the registry retries them.
      const failure = error as { status?: number; code?: string };
      if (failure.status === 409 && failure.code === 'REVISION_CONFLICT') this.conflict = true;
      throw error;
    } finally {
      this.saving = false;
      this.pending = undefined;
      this.emit();
    }
  }

  private moveHistory(from: UndoGroup[], to: UndoGroup[], redo: boolean): boolean {
    if (this.editLocks) return false;
    const group = from.pop();
    if (!group) return false;
    const inverse: SourceChange[][] = [];
    const edits = [...group.edits].reverse();
    for (const edit of edits) inverse.push(this.source.apply(edit));
    to.push({ edits: inverse, origin: group.origin, at: 0, state: group.state });
    this.historyState = group.state ? { owner: group.state.owner, value: redo ? group.state.after : group.state.before } : undefined;
    this.userEdits++;
    this.version++;
    this.emit(edits);
    return true;
  }

  private createSnapshot(): DocumentSnapshot {
    return Object.freeze({ id: this.id, version: this.version, text: this.source.text, raw: this.source.raw,
      historyState: this.historyState,
      revision: this.base.revision, dirty: this.source.raw !== this.base.raw, saving: this.saving, conflict: this.conflict, locked: this.editLocks > 0 });
  }
  private emit(batches: readonly (readonly SourceChange[])[] = []): void {
    this.current = this.createSnapshot();
    if (this.deferredEmits) { this.deferredEmits.push(...batches); return; }
    if (this.changeListeners.size) for (const changes of batches) if (changes.length) {
      const normalized = changes.map(change => ({ ...change, insert: change.insert.replace(/\r\n|\r/g, '\n') }));
      for (const listener of this.changeListeners) listener(normalized);
    }
    for (const listener of this.listeners) listener();
  }
}
