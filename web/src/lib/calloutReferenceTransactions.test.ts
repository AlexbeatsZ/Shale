import { beforeEach, expect,it,vi } from 'vitest';
import { DocumentSession, retypedCalloutIds } from '@shale/markdown-core';
vi.mock('./api',()=>({api:{saveDraft:vi.fn(),contentReferenceFiles:vi.fn(),resolve:vi.fn()}}));
const open = new Map<string, DocumentSession>();
const documents = {
  snapshots: () => [...open.values()].map(session => session.snapshot),
  get: (path: string) => open.get(path),
  acquire: vi.fn<(path: string) => Promise<{ session: DocumentSession; release: () => void }>>(),
};
import { applyCalloutReferenceRenames, synchronizeCalloutReferences, trackCalloutReferences } from './calloutReferenceTransactions';
import { api } from './api';
const text='> [!proof] Title\n> body\n>\n> ^proof-energy';

beforeEach(() => {
  open.clear();
  vi.resetAllMocks();
  vi.mocked(api.contentReferenceFiles).mockResolvedValue({ paths: [] });
  vi.mocked(api.resolve).mockResolvedValue({ status: 'missing', path: null } as Awaited<ReturnType<typeof api.resolve>>);
});

it('rewrites Markdown references while leaving literal links in open ordinary text untouched', async () => {
  const source = new DocumentSession('source.markdown', text, 'r1', async () => ({}));
  const raw = '\ufefflabel = "[[^proof-energy]]"\r\n';
  const writeText = vi.fn(async () => ({}));
  const ordinary = new DocumentSession('example.py', raw, 'r1', writeText);
  const writeMarkdown = vi.fn(async () => ({}));
  const ref = new DocumentSession('reference.MARKDOWN', '[[^proof-energy]]', 'r1', writeMarkdown);
  for (const session of [source, ordinary, ref]) open.set(session.id, session);
  trackCalloutReferences(source);
  source.edit(0, [{ from: 4, to: 9, insert: 'tip' }]);
  vi.mocked(api.contentReferenceFiles).mockResolvedValue({ paths: [ordinary.id, ref.id] });
  vi.mocked(documents.acquire).mockResolvedValue({ session: ref, release: vi.fn() });

  await synchronizeCalloutReferences(source, documents);

  expect(source.snapshot.raw).toContain('^tip-energy');
  expect(ordinary.snapshot.raw).toBe(raw);
  expect(writeText).not.toHaveBeenCalled();
  expect(documents.acquire).toHaveBeenCalledExactlyOnceWith(ref.id);
  expect(writeMarkdown).toHaveBeenCalledExactlyOnceWith(ref.id, '[[^tip-energy]]', 'r1');
  expect(api.saveDraft).not.toHaveBeenCalledWith(ordinary.id, expect.any(String));
});

it('ignores unrelated conflict and move locks when saving a retyped Callout', async () => {
  const writeSource = vi.fn(async () => ({}));
  const source = new DocumentSession('source.md', text, 'r1', writeSource);
  const writeOther = vi.fn(async () => ({}));
  const unrelated = new DocumentSession('unrelated.md', 'unrelated', 'r1', writeOther);
  unrelated.setText('keep this local edit');
  unrelated.acceptExternal('new disk text', 'r2');
  const locked = new DocumentSession('moving.md', '\x60[[^proof-energy]]\x60', 'r1', writeOther);
  const release = locked.holdEdits();
  for (const session of [source, unrelated, locked]) open.set(session.id, session);
  trackCalloutReferences(source);
  source.edit(0, [{ from: 4, to: 9, insert: 'tip' }]);

  try {
    await synchronizeCalloutReferences(source, documents);
    await source.save();
    expect(writeSource).toHaveBeenCalledExactlyOnceWith(source.id, text.replace('proof', 'tip').replace('proof-energy', 'tip-energy'), 'r1');
    expect(unrelated.snapshot).toMatchObject({ raw: 'keep this local edit', conflict: true });
    expect(locked.snapshot.locked).toBe(true);
    expect(writeOther).not.toHaveBeenCalled();
    expect(documents.acquire).not.toHaveBeenCalled();
    expect(api.saveDraft).toHaveBeenCalledTimes(1);
  } finally { release(); }
});

it('refreshes an indexed clean session before testing whether its Markdown links need edits', async () => {
  const source = new DocumentSession('source.md', text, 'r1', async () => ({}));
  const write = vi.fn(async () => ({}));
  const ref = new DocumentSession('ref.markdown', 'previously unrelated', 'r1', write);
  for (const session of [source, ref]) open.set(session.id, session);
  vi.mocked(api.contentReferenceFiles).mockResolvedValue({ paths: [ref.id] });
  vi.mocked(documents.acquire).mockImplementationOnce(async () => {
    ref.acceptExternal('now links to ![[^proof-energy]]', 'r2');
    return { session: ref, release: vi.fn() };
  });
  trackCalloutReferences(source);
  source.edit(0, [{ from: 4, to: 9, insert: 'tip' }]);

  await synchronizeCalloutReferences(source, documents);

  expect(write).toHaveBeenCalledExactlyOnceWith(ref.id, 'now links to ![[^tip-energy]]', 'r2');
});

it('still rejects unedited Markdown defining a duplicate ID and locked Markdown with a real reference', async () => {
  const source = new DocumentSession('source.md', text, 'r1', async () => ({}));
  const duplicate = new DocumentSession('duplicate.md', text, 'r1', async () => ({}));
  const ref = new DocumentSession('reference.md', '[[^proof-energy]]', 'r1', async () => ({}));
  const release = ref.holdEdits();
  open.set(duplicate.id, duplicate);
  open.set(ref.id, ref);
  trackCalloutReferences(source);
  source.edit(0, [{ from: 4, to: 9, insert: 'tip' }]);

  try {
    await expect(synchronizeCalloutReferences(source, documents)).rejects.toThrow('来源ID重复');
    open.delete(duplicate.id);
    await expect(synchronizeCalloutReferences(source, documents)).rejects.toThrow('正被移动');
    expect(source.snapshot.raw).toContain('^proof-energy');
    expect(ref.snapshot.raw).toBe('[[^proof-energy]]');
    expect(api.saveDraft).not.toHaveBeenCalled();
  } finally { release(); }
});

it('allows only the source conflict being reviewed and stops reference writes if the disk candidate changes', async () => {
  const source = new DocumentSession('source.md', text, 'r1', async () => ({}));
  const write = vi.fn(async () => ({}));
  const ref = new DocumentSession('reference.md', '[[^proof-energy]]', 'r1', write);
  open.set(ref.id, ref);
  trackCalloutReferences(source);
  source.edit(0, [{ from: 4, to: 9, insert: 'tip' }]);
  source.acceptExternal('disk changed', 'r2');

  await expect(synchronizeCalloutReferences(source, documents)).rejects.toThrow('存在冲突');
  expect(ref.snapshot.raw).toBe('[[^proof-energy]]');
  expect(api.saveDraft).not.toHaveBeenCalled();

  let reviewCurrent = true;
  const canResolve = () => reviewCurrent && source.snapshot.conflict;
  vi.mocked(api.saveDraft).mockImplementationOnce(async () => {
    reviewCurrent = false;
    return { ok: true };
  });
  await expect(synchronizeCalloutReferences(source, documents, canResolve)).rejects.toThrow('磁盘审阅版本已改变');
  expect(source.snapshot).toMatchObject({ conflict: true, locked: false });
  expect(ref.snapshot.raw).toBe('[[^tip-energy]]');
  expect(write).not.toHaveBeenCalled();
  await expect(synchronizeCalloutReferences(source, documents, canResolve)).rejects.toThrow('磁盘审阅版本已改变');

  reviewCurrent = true;
  await synchronizeCalloutReferences(source, documents, canResolve);
  expect(write).toHaveBeenCalledExactlyOnceWith(ref.id, '[[^tip-energy]]', 'r1');
  expect(source.snapshot.conflict).toBe(true);
});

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
 await expect(synchronizeCalloutReferences(source, documents)).rejects.toThrow('Cannot open');
 expect(release).toHaveBeenCalledOnce();expect(source.snapshot.raw).toContain('^proof-energy');
});

it('rejects a globally duplicated source ID before attributing its references to one Callout',async()=>{
 const source=new DocumentSession('source.md',text,undefined,async()=>({}));trackCalloutReferences(source);
 source.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 vi.mocked(api.contentReferenceFiles).mockResolvedValue({paths:[]});
 vi.mocked(api.resolve).mockResolvedValue({status:'ambiguous',path:null,candidates:['source.md','duplicate.md']} as Awaited<ReturnType<typeof api.resolve>>);
 vi.mocked(documents.acquire).mockClear();
 await expect(synchronizeCalloutReferences(source, documents)).rejects.toThrow('来源ID重复');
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
