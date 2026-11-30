#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { parse as parseJsonc } from 'jsonc-parser';
import { analyzeMarkdown, SourceDocument, extractMetadata, contentTargets, calloutAnchors, blockContainers, sourceLinePrefix, rewriteContentLinks,
  contentTargetName, validContentTargetId, blockEffectTargets, isScopedContentTarget, parseLinkTarget } from '../packages/markdown-core/dist/index.js';
const args=process.argv.slice(2),value=flag=>{const at=args.indexOf(flag);return at<0?undefined:args[at+1];};
const planFile=value('--apply-plan')??value('--restore-plan');
const fail=message=>{throw new Error(message);};
async function atomic(file,text){const tmp=file+'.shale-migration-tmp',mode=(await fs.stat(file)).mode;await fs.writeFile(tmp,text,{flag:'wx',mode});try{await fs.rename(tmp,file);}finally{await fs.rm(tmp,{force:true});}}
if(planFile){
 const plan=JSON.parse(await fs.readFile(planFile,'utf8'));if(plan.version!==1||!path.isAbsolute(plan.vault))fail('Invalid plan');
 const restore=args.includes('--restore-plan'),base=path.resolve(plan.vault),journal=path.join(path.dirname(planFile),'journal.json');
 const pending=[];
 for(const entry of plan.entries){
  const file=path.resolve(base,entry.path);if(!file.startsWith(base+path.sep))fail('Path escapes Vault');
  if((await fs.lstat(file)).isSymbolicLink()||!(await fs.realpath(file)).startsWith(base+path.sep))fail('Symlink rejected: '+entry.path);
  const current=await fs.readFile(file,'utf8'),expected=restore?entry.next:entry.original,target=restore?entry.original:entry.next;
  if(current===target)continue;if(current!==expected)fail('Later edits preserved; plan no longer matches: '+entry.path);
  pending.push({...entry,file,target});
 }
 if(plan.issues.length)fail('Plan contains unresolved issues; no writes allowed');
 await fs.writeFile(journal,JSON.stringify({mode:restore?'restore':'apply',started:new Date().toISOString(),completed:[]},null,2));
 const completed=[];
 for(const entry of pending){
  const current=await fs.readFile(entry.file,'utf8'),expected=restore?entry.next:entry.original;if(current!==expected)fail('Concurrent edit preserved: '+entry.path);
  await atomic(entry.file,entry.target);completed.push(entry.path);await atomic(journal,JSON.stringify({mode:restore?'restore':'apply',completed},null,2));
 }
 console.log(JSON.stringify({mode:restore?'restored':'applied',files:completed.length,journal}));
}else{
 const input=value('--vault'),out=value('--out');if(!input||!out)fail('Usage: node scripts/migrate-academic-references.mjs --vault /absolute/vault --out /absolute/new-output (dry-run). Later --apply-plan plan.json or --restore-plan plan.json');
 const vault=await fs.realpath(input),output=path.resolve(out);if(output===vault||output.startsWith(vault+path.sep))fail('Output must be outside Vault');
 await fs.mkdir(output,{recursive:false,mode:0o700});
 let definitions=[];
 try {const raw=await fs.readFile(path.join(vault,'.shale/blocks/blocks.jsonc'),'utf8');definitions=parseJsonc(raw)?.definitions??[];}catch(error){if(error.code!=='ENOENT')throw error;}
 const effectNames=new Set(definitions.flatMap(definition=>definition.names??[]));
 const files=[];
 async function walk(dir){for(const entry of await fs.readdir(dir,{withFileTypes:true})){if(entry.name.startsWith('.'))continue;const file=path.join(dir,entry.name);if(entry.isSymbolicLink())fail('Symlink rejected: '+file);if(entry.isDirectory())await walk(file);else if(/\.(md|markdown)$/i.test(entry.name))files.push(path.relative(vault,file).split(path.sep).join('/'));}}
 await walk(vault);
 const sources=new Map(),renames=[],issues=[],ids=new Map(),anchorRepairs=[];
 for(const file of files){const raw=await fs.readFile(path.join(vault,file),'utf8'),source=new SourceDocument(raw),model=analyzeMarkdown(source.text,file);sources.set(file,{raw,model,source});for(const anchor of extractMetadata(model).blockIds){const paths=ids.get(anchor.id)??[];paths.push(file);ids.set(anchor.id,paths);}}
 for(const [file,{model}]of sources){
  const bound=calloutAnchors(model),blocks=blockContainers(model);
  for(const anchor of extractMetadata(model).blockIds.filter(anchor=>anchor.id.startsWith('callout-'))){
   const exact=bound.find(item=>item.anchor.from===anchor.from);
   const block=exact?.block??blocks.filter(block=>block.kind==='callout'&&block.from<=anchor.from&&block.to>=anchor.to).at(-1);
   if(!block)continue;
   const to=block.type+'-'+contentTargetName(anchor.id);if(!validContentTargetId(to))issues.push(`${file}: invalid destination ${to}`);
   if(!exact){
    const owners=extractMetadata(model).blockIds.filter(other=>other.id.startsWith('callout-')&&
     blocks.filter(candidate=>candidate.kind==='callout'&&candidate.from<=other.from&&candidate.to>=other.to).at(-1)===block);
    if(owners.length!==1){issues.push(`${file}: several legacy IDs in one Callout; review required`);continue;}
    anchorRepairs.push({path:file,id:anchor.id,to,anchor,block});
   }
   if(to!==anchor.id)renames.push({from:anchor.id,to,path:file});
  }
 }
 const nextIds=new Map();for(const rename of renames){if((ids.get(rename.from)?.length??0)!==1)issues.push('Duplicate source ID: '+rename.from);if(ids.has(rename.to))issues.push('Destination exists: '+rename.to);const paths=nextIds.get(rename.to)??[];paths.push(rename.path);nextIds.set(rename.to,paths);}
 for(const [id,paths]of nextIds)if(paths.length>1)issues.push('Destination collision: '+id);
 const occurrences=new Map();
 for(const {model}of sources.values()){const result=contentTargets(model);for(const item of [...result.targets,...result.issues])occurrences.set(item.id,(occurrences.get(item.id)??0)+1);}
 const stable=[];for(const [file,{model}]of sources)for(const target of contentTargets(model).targets)if(occurrences.get(target.id)===1)stable.push({from:target.id,to:target.id,path:file});
 const stableIds=new Set(stable.map(item=>item.to));
 const entries=[];
 for(const [file,{raw,model,source}]of sources){
  const changes=rewriteContentLinks(model,file,files,[...renames,...stable],true);
  for(const anchor of extractMetadata(model).blockIds){
   const repair=anchorRepairs.find(repair=>repair.path===file&&repair.id===anchor.id);
   if(repair){
    const from=anchor.from-(model.text[anchor.from-1]===' '?1:0),prefix=sourceLinePrefix(model.text.slice(repair.block.from));
    const insert='\n'+prefix.trimEnd()+'\n'+prefix+'^'+repair.to;
    changes.push({from,to:anchor.to,insert:anchor.to===repair.block.to?insert:''});
    if(anchor.to!==repair.block.to)changes.push({from:repair.block.to,to:repair.block.to,insert});
   }else{const rename=renames.find(rename=>rename.path===file&&rename.from===anchor.id);if(rename)changes.push({from:anchor.from+1,to:anchor.to,insert:rename.to});}
  }
  // Legacy pipe-composed effects are rewritten only on their actual grammar-owned marker.
  const boundMarkers=new Set(blockEffectTargets(model).map(target=>target.marker.to));
  for(const node of model.nodes)if(node.name==='BlockEffectMark'&&boundMarkers.has(node.to)){
   const text=model.text.slice(node.from,node.to),match=/^\[([^\[\]\n]+)\][\t ]*$/.exec(text);
   if(match?.[1].includes(','))continue;
   if(match?.[1].includes('|')&&match[1].split('|').every(name=>effectNames.has(name.trim())))changes.push({from:node.from,to:node.to,insert:'['+match[1].split('|').map(x=>x.trim()).join(',')+']'});
   else if(match?.[1].includes('|'))issues.push(`${file}: ambiguous pipe marker ${match[0]} (unknown effect or existing caption; review required)`);
  }
  const unique=[...new Map(changes.map(change=>[change.from+':'+change.to,change])).values()].filter(change=>model.text.slice(change.from,change.to)!==change.insert).sort((a,b)=>a.from-b.from);
  if(unique.some((change,i)=>i>0&&change.from<unique[i-1].to))issues.push(file+': overlapping semantic patches');
  if(unique.length)source.apply(unique);
  const next=analyzeMarkdown(source.text,file),metadata=extractMetadata(next),nextTargets=contentTargets(next).targets;
  for(const rename of renames.filter(rename=>rename.path===file))if(!nextTargets.some(target=>target.id===rename.to&&target.kind==='callout'))issues.push(`${file}: migrated Callout is not referenceable: ${rename.to}`);
  for(const link of metadata.linkOccurrences){const id=parseLinkTarget(link.target).fragment.slice(1);if(isScopedContentTarget(link.target)||id.startsWith('callout-')&&!stableIds.has(id))issues.push(`${file}: unresolved legacy reference ${link.target}`);}
  for(const anchor of metadata.blockIds)if(anchor.id.startsWith('callout-')&&!nextTargets.some(target=>target.id===anchor.id&&target.kind==='callout'&&target.type==='callout'))issues.push(`${file}: unbound legacy definition ${anchor.id}`);
  if(unique.length)entries.push({path:file,original:raw,next:source.raw,changes:unique});
 }
 const plan={version:1,vault,created:new Date().toISOString(),mode:'dry-run',renames,anchorRepairs,issues:[...new Set(issues)],entries};
 const file=path.join(output,'plan.json');await fs.writeFile(file,JSON.stringify(plan,null,2),{mode:0o600});
 console.log(JSON.stringify({mode:'dry-run',files:files.length,changed:entries.length,renames:renames.length,issues:plan.issues,plan:file}));
}
