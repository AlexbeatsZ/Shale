import { retypedCalloutIds, rewriteContentLinks, renameDefinition, extractMetadata, contentTargets,
  DocumentSession, type MarkdownModel, type ReferenceRename } from '@shale/markdown-core';
import { api } from './api';
import { isMarkdownPath } from '../../../server/src/contracts/textFiles';

export interface CalloutReferenceDocuments {
  snapshots(): readonly { id: string }[];
  get(path: string): DocumentSession | undefined;
  acquire(path: string): Promise<{ session: DocumentSession; release: () => void }>;
}

const baselines = new WeakMap<DocumentSession, MarkdownModel>();
const running = new WeakMap<DocumentSession, { task: Promise<void>; permit?: () => boolean }>();
const editing = new WeakSet<DocumentSession>();
const pending = new WeakMap<DocumentSession, { sessions: DocumentSession[] }>();
export const isCalloutTypeEditing = (session: DocumentSession) => editing.has(session);
export function markCalloutTypeEditing(session: DocumentSession, value: boolean) {
  if(value) editing.add(session); else editing.delete(session);
}
export function trackCalloutReferences(session: DocumentSession): void {
  if (isMarkdownPath(session.id) && !baselines.has(session)) baselines.set(session, session.analysis);
}

function assertSourceReview(source: DocumentSession, canResolveSourceConflict?: () => boolean): void {
  if (canResolveSourceConflict) {
    if (!canResolveSourceConflict()) throw new Error(`${source.id} 的磁盘审阅版本已改变，已保留改型草稿`);
  } else if (source.snapshot.conflict) {
    throw new Error(`${source.id} 存在冲突，已保留改型草稿`);
  }
}

/** A synchronous all-session patch commit followed by each session's existing CAS writer. */
export async function applyCalloutReferenceRenames(source: DocumentSession, model: MarkdownModel, renames: readonly ReferenceRename[],
  sessions: readonly DocumentSession[],
  backup: (session: DocumentSession) => Promise<void> = async session => { await api.saveDraft(session.id, session.snapshot.raw); },
  canResolveSourceConflict?: () => boolean): Promise<void> {
  if (!isMarkdownPath(source.id)) return;
  if (source.analysis !== model) throw new Error('Callout来源在准备期间已变化，请重新同步引用');
  const markdownSessions = sessions.filter(session => isMarkdownPath(session.id));
  const files = markdownSessions.map(session => session.id);
  const patches = markdownSessions.map(session => {
    const model = session.analysis;
    const definition = session === source ? renameDefinition(model, renames) : [];
    return { session, model, version: session.snapshot.version,
      changes: [...definition, ...rewriteContentLinks(model, session.id, files, renames)] };
  });

  // An unedited note can still define either ID and make the rename ambiguous.
  for (const item of patches) {
    const anchors = extractMetadata(item.model).blockIds;
    for (const rename of renames) {
      const original = anchors.filter(anchor => anchor.id === rename.from);
      const destination = anchors.filter(anchor => anchor.id === rename.to);
      if (original.length > (item.session === source ? 1 : 0))
        throw new Error(`来源ID重复：${rename.from} (${item.session.id})`);
      if (!destination.length) continue;
      const restoredByUndo = item.session === source && destination.length === 1 && !original.length
        && contentTargets(item.model).targets.some(target => target.id === rename.to && target.kind === 'callout');
      if (!restoredByUndo) throw new Error(`目标ID冲突：${rename.to} (${item.session.id})`);
    }
  }
  const participants = patches.filter(item => item.changes.length || item.session === source);
  assertSourceReview(source, canResolveSourceConflict);
  for (const { session, model } of participants) {
    if (session.snapshot.locked || session !== source && session.snapshot.conflict)
      throw new Error(`${session.id} 存在冲突或正被移动，已保留改型草稿`);
    if (session.analysis !== model) throw new Error('引用文档在准备期间已变化，改型草稿已保留');
  }
  DocumentSession.editTogether(participants.filter(item => item.changes.length).map(item => ({
    session: item.session, version: item.version, changes: item.changes,
    origin: 'references.retype', joinPrevious: item.session === source,
  })));
  const touched = participants.map(item => item.session);
  baselines.set(source,source.analysis);
  pending.set(source,{sessions:touched});
  const releases=touched.map(session=>session.holdEdits());
  try {
    await Promise.all(touched.map(backup));
    assertSourceReview(source, canResolveSourceConflict);
    const refs=await Promise.allSettled(touched.filter(session=>session!==source).map(session=>session.save()));
    const failure=refs.find(result=>result.status==='rejected');
    if(failure?.status==='rejected')throw failure.reason;
    pending.delete(source);
  } finally {for(const release of releases)release();}
}

/** Registry invokes this before source persistence, never for each transient type keystroke. */
export function synchronizeCalloutReferences(session: DocumentSession, documents: CalloutReferenceDocuments,
  canResolveSourceConflict?: () => boolean): Promise<void> {
  if (!isMarkdownPath(session.id)) return Promise.resolve();
  const existing = running.get(session);
  if (existing) {
    if (!canResolveSourceConflict || canResolveSourceConflict === existing.permit) return existing.task;
    // An editor-triggered save preparation may have started before the
    // conflict. The reviewed commit must use its own current-candidate check.
    return existing.task.catch(() => {}).then(() => synchronizeCalloutReferences(session, documents, canResolveSourceConflict));
  }
  const task = performSynchronization(session, documents, canResolveSourceConflict).finally(() => running.delete(session));
  running.set(session, { task, permit: canResolveSourceConflict });
  return task;
}
async function performSynchronization(session: DocumentSession, documents: CalloutReferenceDocuments,
  canResolveSourceConflict?: () => boolean): Promise<void> {
  if (canResolveSourceConflict) assertSourceReview(session, canResolveSourceConflict);
  trackCalloutReferences(session);
  {
    const before=baselines.get(session)!,model=session.analysis,renames=retypedCalloutIds(before,model,session.id);
    const retry=pending.get(session);
    if(retry&&!renames.length){
      assertSourceReview(session, canResolveSourceConflict);
      const references = retry.sessions.filter(other => other !== session);
      await Promise.all(references.map(other => api.saveDraft(other.id, other.snapshot.raw)));
      assertSourceReview(session, canResolveSourceConflict);
      await Promise.all(references.map(other => other.save()));
      pending.delete(session);
    }
    if(!renames.length){baselines.set(session,model);return;}
    const info=await api.contentReferenceFiles(renames.map(rename=>rename.from));
    for(const rename of renames){
      const original=await api.resolve('^'+rename.from,session.id);
      if(original.status==='ambiguous'||original.status==='resolved'&&original.path!==session.id)throw new Error(`来源ID重复或不属于当前文档：${rename.from}`);
      const resolved=await api.resolve('^'+rename.to,session.id);
      if(resolved.status==='ambiguous'||resolved.status==='resolved'&&resolved.path!==session.id)throw new Error(`目标ID已存在：${rename.to}`);
    }
    const indexed = new Set(info.paths);
    const paths = [...new Set([...documents.snapshots().map(snapshot => snapshot.id), ...indexed])]
      .filter(path => path !== session.id && isMarkdownPath(path));
    const acquired = await Promise.allSettled(paths.map(async (path): Promise<{
      session: DocumentSession; release?: () => void;
    }> => {
      const open = documents.get(path);
      // Unindexed open sessions can contain unsaved links or duplicate IDs.
      // Refresh clean indexed sources to observe links newly added on disk.
      if (open && (!indexed.has(path) || open.snapshot.dirty || open.snapshot.conflict || open.snapshot.locked))
        return { session: open };
      return documents.acquire(path);
    }));
    const leases=acquired.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
    const failed=acquired.find(result=>result.status==='rejected');
    if(failed?.status==='rejected'){for(const lease of leases)lease.release?.();throw failed.reason;}
    try{
      if(session.analysis!==model)throw new Error('改型准备期间源文档已变化，稍后重试');
      await applyCalloutReferenceRenames(session, model, renames, [session, ...leases.map(lease => lease.session)],
        undefined, canResolveSourceConflict);
      baselines.set(session,session.analysis);
    }finally{for(const lease of leases)lease.release?.();}
  }
}
