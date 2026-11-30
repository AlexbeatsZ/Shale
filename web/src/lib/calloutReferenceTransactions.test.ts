import { expect,it,vi } from 'vitest';
import { DocumentSession, retypedCalloutIds } from '@shale/markdown-core';
vi.mock('./api',()=>({api:{saveDraft:vi.fn(),contentReferenceFiles:vi.fn(),resolve:vi.fn()}}));
vi.mock('./documents',()=>({documents:{snapshots:()=>[],acquire:vi.fn()}}));vi.mock('./search',()=>({searchEntries:()=>[]}));
import { applyCalloutReferenceRenames, synchronizeCalloutReferences, trackCalloutReferences } from './calloutReferenceTransactions';
import { api } from './api';
import { documents } from './documents';
const text='> [!proof] Title\n> body\n>\n> ^proof-energy';
it('commits exact patches to latest dirty sessions, preserves unrelated edits and joins source Undo',async()=>{
 const writes:string[]=[],source=new DocumentSession('source.md',text,undefined,async()=>({}));
 const references=new DocumentSession('refs.md','[[^proof-energy|Alias]]',undefined,async(_id,raw)=>{writes.push(raw);return{};});
 references.setText('Unsaved user text\n[[^proof-energy|Alias]]');const before=source.analysis;
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 await applyCalloutReferenceRenames(source,source.analysis,retypedCalloutIds(before,source.analysis,'source.md'),[source,references],async()=>{});
 expect(source.snapshot.raw).toContain('^tip-energy');expect(references.snapshot.raw).toBe('Unsaved user text\n[[^tip-energy|Alias]]');
 expect(writes).toEqual(['Unsaved user text\n[[^tip-energy|Alias]]']);
 source.undo();expect(source.snapshot.raw).toBe(text);
});

it('releases successful leases when a different reference document fails to open',async()=>{
 const source=new DocumentSession('source.md',text,undefined,async()=>({}));trackCalloutReferences(source);
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 const release=vi.fn();
 vi.mocked(api.contentReferenceFiles).mockResolvedValue({paths:['good.md','failed.md']});
 vi.mocked(api.resolve).mockResolvedValue({status:'missing',path:null} as Awaited<ReturnType<typeof api.resolve>>);
 vi.mocked(documents.acquire).mockImplementation(async path=>{
  if(path==='failed.md')throw new Error('Cannot open');
  return {session:new DocumentSession(path,'[[^proof-energy]]',undefined,async()=>({})),release};
 });
 await expect(synchronizeCalloutReferences(source)).rejects.toThrow('Cannot open');
 expect(release).toHaveBeenCalledOnce();expect(source.snapshot.raw).toContain('^proof-energy');
});

it('rejects a globally duplicated source ID before attributing its references to one Callout',async()=>{
 const source=new DocumentSession('source.md',text,undefined,async()=>({}));trackCalloutReferences(source);
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 vi.mocked(api.contentReferenceFiles).mockResolvedValue({paths:[]});
 vi.mocked(api.resolve).mockResolvedValue({status:'ambiguous',path:null,candidates:['source.md','duplicate.md']} as Awaited<ReturnType<typeof api.resolve>>);
 vi.mocked(documents.acquire).mockClear();
 await expect(synchronizeCalloutReferences(source)).rejects.toThrow('来源ID重复');
 expect(documents.acquire).not.toHaveBeenCalled();expect(source.snapshot.raw).toContain('^proof-energy');
});
it('fails before changes on conflicting sessions and ID collisions',async()=>{
 const source=new DocumentSession('source.md',text,undefined,async()=>({})),before=source.analysis;
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 const other=new DocumentSession('other.md','> [!tip] Occupied\n> body ^tip-energy',undefined,async()=>({}));
 await expect(applyCalloutReferenceRenames(source,source.analysis,retypedCalloutIds(before,source.analysis,'source.md'),[source,other],async()=>{})).rejects.toThrow('目标ID冲突');
 expect(source.snapshot.raw).toContain('^proof-energy');
});
it('preserves both dirty sources when a referencing session has an unresolved disk conflict',async()=>{
 const source=new DocumentSession('source.md',text,undefined,async()=>({})),before=source.analysis;
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 const ref=new DocumentSession('refs.md','[[^proof-energy]]','r0',async()=>({}));
 ref.setText('unsaved\n[[^proof-energy]]');ref.acceptExternal('disk change','r1');
 await expect(applyCalloutReferenceRenames(source,source.analysis,retypedCalloutIds(before,source.analysis,'source.md'),[source,ref],async()=>{})).rejects.toThrow('存在冲突');
 expect(source.snapshot.raw).toContain('^proof-energy');expect(ref.snapshot.raw).toBe('unsaved\n[[^proof-energy]]');expect(ref.snapshot.conflict).toBe(true);
});
it('backs up all drafts before writes and retains failed reference drafts for recovery',async()=>{
 const events:string[]=[],source=new DocumentSession('source.md',text,undefined,async()=>({})),before=source.analysis;
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 const ref=new DocumentSession('refs.md','[[^proof-energy]]',undefined,async()=>{events.push('write');throw new Error('offline');});
 await expect(applyCalloutReferenceRenames(source,source.analysis,retypedCalloutIds(before,source.analysis,'source.md'),[source,ref],async s=>{events.push('backup:'+s.id);})).rejects.toThrow('offline');
 expect(events.slice(0,2)).toEqual(['backup:source.md','backup:refs.md']);expect(ref.snapshot.raw).toBe('[[^tip-energy]]');expect(ref.snapshot.dirty).toBe(true);expect(source.snapshot.locked).toBe(false);
});


it('rejects a destination already defined by another Callout in the same source',async()=>{
 const raw=text+'\n\noutside\n\n> [!tip] Existing\n> body ^tip-energy';
 const source=new DocumentSession('source.md',raw,undefined,async()=>({})),before=source.analysis;
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 await expect(applyCalloutReferenceRenames(source,source.analysis,retypedCalloutIds(before,source.analysis,'source.md'),[source],async()=>{})).rejects.toThrow('目标ID冲突');
 expect(source.snapshot.raw).toContain('^proof-energy');expect(source.snapshot.raw).toContain('^tip-energy');
});
