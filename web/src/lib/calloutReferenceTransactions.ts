import { retypedCalloutIds, rewriteContentLinks, renameDefinition, extractMetadata, contentTargets,
  DocumentSession, type MarkdownModel, type ReferenceRename } from '@shale/markdown-core';
import { api } from './api';
import { documents } from './documents';

const baselines = new WeakMap<DocumentSession, MarkdownModel>();
const running = new WeakMap<DocumentSession, Promise<void>>();
const editing = new WeakSet<DocumentSession>();
const pending = new WeakMap<DocumentSession, { sessions: DocumentSession[] }>();
export const isCalloutTypeEditing = (session: DocumentSession) => editing.has(session);
export function markCalloutTypeEditing(session: DocumentSession, value: boolean) {
  if(value) editing.add(session); else editing.delete(session);
}
export function trackCalloutReferences(session: DocumentSession) { if(!baselines.has(session)) baselines.set(session,session.analysis); }

/** A synchronous all-session patch commit followed by each session's existing CAS writer. */
export async function applyCalloutReferenceRenames(source: DocumentSession, model: MarkdownModel, renames: readonly ReferenceRename[],
  sessions: readonly DocumentSession[], backup: (session: DocumentSession)=>Promise<void> = async session => { await api.saveDraft(session.id,session.snapshot.raw); }):Promise<void> {
  if(source.analysis!==model)throw new Error('Callout来源在准备期间已变化，请重新同步引用');
  const files=sessions.map(session=>session.id), capture=sessions.map(session=>({session,model:session.analysis,version:session.snapshot.version}));
  for(const item of capture){
    if(item.session.snapshot.conflict||item.session.snapshot.locked)throw new Error(`${item.session.id} 存在冲突或正被移动，已保留改型草稿`);
    for(const rename of renames){
      const target=contentTargets(item.model).targets.find(target=>target.id===rename.to);
      const anchors=extractMetadata(item.model).blockIds.filter(anchor=>anchor.id===rename.to);
      if(anchors.length&&!(item.session===source&&anchors.length===1&&target?.kind==='callout'&&!extractMetadata(item.model).blockIds.some(anchor=>anchor.id===rename.from)))throw new Error(`目标ID冲突：${rename.to} (${item.session.id})`);
      if(item.session!==source&&extractMetadata(item.model).blockIds.some(anchor=>anchor.id===rename.from))throw new Error(`来源ID重复：${rename.from} (${item.session.id})`);
    }
  }
  const patches=capture.map(item=>({...item,changes:[...(item.session===source?renameDefinition(item.model,renames):[]),...rewriteContentLinks(item.model,item.session.id,files,renames)]}));
  if(capture.some(item=>item.session.analysis!==item.model))throw new Error('引用文档在准备期间已变化，改型草稿已保留');
  DocumentSession.editTogether(patches.filter(item=>item.changes.length).map(item=>({session:item.session,version:item.version,
    changes:item.changes,origin:'references.retype',joinPrevious:item.session===source})));
  const touched=patches.filter(item=>item.changes.length||item.session===source).map(item=>item.session);
  baselines.set(source,source.analysis);
  pending.set(source,{sessions:touched});
  const releases=touched.map(session=>session.holdEdits());
  try {
    await Promise.all(touched.map(backup));
    const refs=await Promise.allSettled(touched.filter(session=>session!==source).map(session=>session.save()));
    const failure=refs.find(result=>result.status==='rejected');
    if(failure?.status==='rejected')throw failure.reason;
    pending.delete(source);
  } finally {for(const release of releases)release();}
}

/** Registry invokes this before source persistence, never for each transient type keystroke. */
export function synchronizeCalloutReferences(session: DocumentSession):Promise<void>{
  const existing=running.get(session);if(existing)return existing;
  const job=performSynchronization(session).finally(()=>running.delete(session));running.set(session,job);return job;
}
async function performSynchronization(session:DocumentSession):Promise<void>{
  trackCalloutReferences(session);
  {
    const before=baselines.get(session)!,model=session.analysis,renames=retypedCalloutIds(before,model,session.id);
    const retry=pending.get(session);
    if(retry&&!renames.length){
      await Promise.all(retry.sessions.filter(other=>other!==session).map(async other=>{await api.saveDraft(other.id,other.snapshot.raw);await other.save();}));
      pending.delete(session);
    }
    if(!renames.length){baselines.set(session,model);return;}
    const paths=new Set<string>([session.id,...documents.snapshots().map(snapshot=>snapshot.id)]);
    const info=await api.contentReferenceFiles(renames.map(rename=>rename.from));
    for(const path of info.paths)paths.add(path);
    for(const rename of renames){
      const original=await api.resolve('^'+rename.from,session.id);
      if(original.status==='ambiguous'||original.status==='resolved'&&original.path!==session.id)throw new Error(`来源ID重复或不属于当前文档：${rename.from}`);
      const resolved=await api.resolve('^'+rename.to,session.id);
      if(resolved.status==='ambiguous'||resolved.status==='resolved'&&resolved.path!==session.id)throw new Error(`目标ID已存在：${rename.to}`);
    }
    const acquired=await Promise.allSettled([...paths].filter(path=>path!==session.id).map(path=>documents.acquire(path)));
    const leases=acquired.flatMap(result=>result.status==='fulfilled'?[result.value]:[]);
    const failed=acquired.find(result=>result.status==='rejected');
    if(failed?.status==='rejected'){for(const lease of leases)lease.release();throw failed.reason;}
    try{
      if(session.analysis!==model)throw new Error('改型准备期间源文档已变化，稍后重试');
      await applyCalloutReferenceRenames(session,model,renames,[session,...leases.map(lease=>lease.session)]);
      baselines.set(session,session.analysis);
    }finally{for(const lease of leases)lease.release();}
  }
}
