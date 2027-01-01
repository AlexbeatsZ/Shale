import { expect,it } from 'vitest';
import { analyzeMarkdown, calloutAnchors, retypedCalloutIds, rewriteContentLinks, renameDefinition, DocumentSession, contentTargets } from './index.js';

it('plans only stable structural Callout changes and retains the complete name after its first hyphen',()=>{
 const before=analyzeMarkdown('> [!proof] Title\n> body\n>\n> ^proof-energy-balance');
 const after=analyzeMarkdown(before.text.replace('[!proof]','[!tip]'));
 expect(retypedCalloutIds(before,after,'source.md')).toEqual([{from:'proof-energy-balance',to:'tip-energy-balance',path:'source.md'}]);
 expect(retypedCalloutIds(before,analyzeMarkdown(before.text.replace('Title','Other')),'source.md')).toEqual([]);
});
it('reverses exact restored identities when a custom raw Callout type contains hyphens',()=>{
 const before=analyzeMarkdown('> [!proof] Title\n> body ^proof-energy');
 const changed=analyzeMarkdown('> [!custom-proof] Title\n> body ^custom-proof-energy');
 expect(retypedCalloutIds(changed,before,'source.md')).toEqual([{from:'custom-proof-energy',to:'proof-energy',path:'source.md'}]);
});
it('publishes a multi-session reference batch only after every source is updated',()=>{
 const source=new DocumentSession('source.md','old',undefined,async()=>({})),ref=new DocumentSession('ref.md','old',undefined,async()=>({}));
 const observed:string[]=[];source.subscribe(()=>observed.push(ref.snapshot.raw));
 DocumentSession.editTogether([source,ref].map(session=>({session,version:0,changes:[{from:0,to:3,insert:'new'}],origin:'references.retype'})));
 expect(observed).toEqual(['new']);
 expect(()=>DocumentSession.editTogether([{session:source,version:0,changes:[{from:0,to:3,insert:'bad'}],origin:'references.retype'}])).toThrow();
 expect(source.snapshot.raw).toBe('new');
});
it('binds adjacent historical Callout markers without capturing a nested equation or child',()=>{
 const model=analyzeMarkdown('> [!proof] Title\n> body\n^callout-energy\n\n> [!tip] Nested\n> $$x$$ ^eq-x');
 expect(calloutAnchors(model).map(item=>[item.anchor.id,item.block.type])).toEqual([['callout-energy','proof']]);
});
it('keeps a Callout ID after its final formula owned by the Callout',()=>{
 const before=analyzeMarkdown('> [!proof] Title\n> $$x$$ ^proof-energy');
 const after=analyzeMarkdown(before.text.replace('[!proof]','[!tip]'));
 expect(calloutAnchors(before).map(item=>item.anchor.id)).toEqual(['proof-energy']);
 expect(retypedCalloutIds(before,after,'source.md')).toEqual([{from:'proof-energy',to:'tip-energy',path:'source.md'}]);
});
it('rewrites semantic wiki/embeds/Markdown URLs and preserves aliases, literals and unrelated file scopes',()=>{
 const text='[[^proof-energy|Alias]] ![[^proof-energy]] [[source.md#^proof-energy|~]] [x](source.md#^proof-energy) [encoded](source.md%23%5Eproof-energy) [[other.md#^proof-energy]]\n\n`[[^proof-energy]]`\n\n%% [[^proof-energy]] %%';
 const model=analyzeMarkdown(text),changes=rewriteContentLinks(model,'references.md',['source.md','other.md','references.md'],[{from:'proof-energy',to:'tip-energy',path:'source.md'}]);
 let next=text;for(const c of [...changes].sort((a,b)=>b.from-a.from))next=next.slice(0,c.from)+c.insert+next.slice(c.to);
 expect(next).toContain('[[^tip-energy|Alias]] ![[^tip-energy]] [[source.md#^tip-energy|~]] [x](source.md#^tip-energy)');
 expect(next).toContain('[encoded](source.md%23%5Etip-energy)');
 expect(next).toContain('[[other.md#^proof-energy]]');expect(next).toContain('`[[^proof-energy]]`');expect(next).toContain('%% [[^proof-energy]] %%');
});
it('joins an ID repair with the type input for one Undo and preserves source identity on Redo',()=>{
 const source='> [!proof] Title\n> body\n>\n> ^proof-energy';
 const session=new DocumentSession('source.md',source,undefined,async()=>({}));const before=session.analysis;
 session.edit(0,[{from:4,to:9,insert:'tip'}],'input.type:callout');
 const renames=retypedCalloutIds(before,session.analysis,'source.md');
 session.edit(1,renameDefinition(session.analysis,renames),'references.retype',undefined,{ joinPrevious: true });
 expect(contentTargets(session.analysis).targets[0].id).toBe('tip-energy');
 session.undo();expect(session.snapshot.raw).toBe(source);session.redo();expect(session.snapshot.raw).toContain('^tip-energy');
});
