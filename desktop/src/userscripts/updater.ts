import type { ScriptRecord } from '../../../web/src/lib/userscripts/types';
import { randomUUID } from 'node:crypto';
import { compareVersions, identity, needsApproval, parseMetadata } from './metadata';
import { scriptFetch } from './network';
import { prepareBundle, UserscriptStore } from './store';

interface SuccessfulCheck { revision: number; checkedAt: number }
interface RunningCheck { automatic: boolean; promise: Promise<void> }

/** Single updater: per-id coalescing, CAS installs, bounded schedule and disposal. */
export class UserscriptUpdater {
  private running = new Map<string, RunningCheck>();
  private controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private store: UserscriptStore, private onError: (error: unknown) => void) {}
  start() { this.timer = setTimeout(() => void this.tick(), 60000); this.timer.unref(); }
  private async tick() {
    try {
      const d = this.store.snapshot();
      if (d.autoUpdate) for (const s of d.scripts) {
        if (this.controller.signal.aborted) break;
        if (s.autoUpdate && s.update.state !== 'import-review' && s.update.state !== 'approval-required' &&
            Date.now() - (s.update.autoCheckedAt ?? 0) >= d.intervalHours * 3600000) await this.check(s.id, 'automatic');
      }
    } catch (error) { this.onError(error); }
    finally {
      if (!this.controller.signal.aborted) { this.timer = setTimeout(() => void this.tick(), 60000); this.timer.unref(); }
    }
  }
  check(id: string, reason: 'manual' | 'automatic' = 'manual'): Promise<void> {
    if (this.controller.signal.aborted) return Promise.resolve();
    const existing = this.running.get(id);
    if (existing) {
      existing.automatic ||= reason === 'automatic';
      return existing.promise;
    }
    const running: RunningCheck = { automatic: reason === 'automatic', promise: Promise.resolve() };
    running.promise = Promise.resolve().then(async () => {
      if (this.controller.signal.aborted) return;
      const checked = await this.perform(this.store.get(id));
      // Record the scheduled success after completion, including an automatic tick
      // joining an in-flight manual check. Manual requests never move this clock.
      if (checked && running.automatic && !this.controller.signal.aborted) await this.store.mutate(d => {
        const current = d.scripts.find(s => s.id === id);
        if (current?.revision === checked.revision && current.update.checkedAt === checked.checkedAt)
          current.update.autoCheckedAt = checked.checkedAt;
      });
    }).finally(() => this.running.delete(id));
    this.running.set(id, running); return running.promise;
  }
  private async perform(old: ScriptRecord): Promise<SuccessfulCheck | undefined> {
    if (old.update.state === 'import-review' || old.update.state === 'approval-required') return;
    const raw = old.metadata.raw;
    const downloadUrl = raw.downloadurl?.[0] || old.sourceUrl;
    const updateUrl = raw.updateurl?.[0] || downloadUrl;
    if (downloadUrl === 'none' || updateUrl === 'none' || !updateUrl || !downloadUrl || !old.metadata.version) {
      return this.state(old, { state: 'unavailable', checkedAt: Date.now(), error: 'Updates require @version and an HTTP(S) source/update/download URL; none disables updates' });
    }
    try {
      let pending = old.update.pending;
      let validators = { ...old.update.validators };
      if (!pending) {
        const cached = validators[updateUrl], headers: Record<string, string> = {};
        if (cached?.etag) headers['If-None-Match'] = cached.etag;
        if (cached?.modified) headers['If-Modified-Since'] = cached.modified;
        const meta = await scriptFetch(updateUrl, { headers, signal: this.controller.signal });
        if (meta.status === 304) return this.state(old, { ...old.update, state: 'current', checkedAt: Date.now(), error: undefined });
        if (meta.status !== 200) throw new Error('Update metadata HTTP ' + meta.status);
        const metadata = parseMetadata(meta.bytes.toString('utf8'));
        if (identity(metadata) !== identity(old.metadata)) throw new Error('Update script identity does not match');
        if (!metadata.version) throw new Error('Update has no @version');
        validators[updateUrl] = { etag: meta.headers.etag, modified: meta.headers['last-modified'] };
        if (compareVersions(metadata.version, old.metadata.version) <= 0) {
          return this.state(old, { state: 'current', checkedAt: Date.now(), validators });
        }
        const downloaded = updateUrl === downloadUrl ? meta : await scriptFetch(downloadUrl, { signal: this.controller.signal });
        if (downloaded.status !== 200) throw new Error('Download HTTP ' + downloaded.status);
        pending = await prepareBundle(downloaded.bytes.toString('utf8'), this.controller.signal);
        if (identity(pending.metadata) !== identity(old.metadata) || compareVersions(pending.metadata.version, metadata.version) < 0) throw new Error('Downloaded source identity/version does not match metadata');
      }
      const approvalNeeded = needsApproval(old.approved, pending.metadata);
      return await this.store.mutate(d => {
        if (this.controller.signal.aborted) return;
        const current = d.scripts.find(s => s.id === old.id);
        if (!current || current.revision !== old.revision) throw new Error('Script changed during update; downloaded result discarded');
        const checkedAt = Date.now(), autoCheckedAt = current.update.autoCheckedAt;
        if (!approvalNeeded) {
          Object.assign(current, pending, { revision: current.revision + 1, updatedAt: Date.now(),
            update: { state: 'updated', checkedAt, autoCheckedAt, validators } });
        } else current.update = { state: 'approval-required', checkedAt, autoCheckedAt, validators,
          availableVersion: pending!.metadata.version, pending, candidateId: randomUUID() };
        return { revision: current.revision, checkedAt };
      });
    } catch (e) {
      if (!this.controller.signal.aborted) await this.state(old, { ...old.update, state: 'error', error: String(e) });
    }
  }
  private state(old: ScriptRecord, update: ScriptRecord['update']) {
    return this.store.mutate(d => {
      if (this.controller.signal.aborted) return;
      const s = d.scripts.find(s => s.id === old.id);
      if (s?.revision !== old.revision) return;
      s.update = { ...update, autoCheckedAt: s.update.autoCheckedAt };
      if (update.checkedAt !== undefined) return { revision: s.revision, checkedAt: update.checkedAt };
    });
  }
  async stop() { this.controller.abort(); clearTimeout(this.timer); await Promise.allSettled([...this.running.values()].map(r => r.promise)); }
}
