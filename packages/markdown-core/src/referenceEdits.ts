import { extractMetadata } from './metadata.js';
import { blockContainers, sourceLinePrefix } from './blocks.js';
import { equations } from './equations.js';
import { contentTargets, validContentTargetId } from './contentTargets.js';
import { parseLinkTarget, wikiLinkParts, TargetIndex } from './links.js';
import { isTableCellRange } from './tables.js';
import { contentTargetName } from './numbering.js';
import type { MarkdownModel, SourceSpan } from './syntax.js';
import type { SourceChange } from './source.js';
import { changesBetween } from './source.js';

export interface ReferenceRename { from: string; to: string; path: string }
/** Only exact grammar-owned links/URL spans are changed; comments and code never join metadata. */
export function rewriteContentLinks(model: MarkdownModel, sourcePath: string, files: readonly string[], renames: readonly ReferenceRename[], canonicalize = false): SourceChange[] {
  const result: SourceChange[] = [], metadata = extractMetadata(model), index = new TargetIndex(files);
  const edit = (span: SourceSpan, raw: string, tableCell = false) => {
    const unwrapped=raw.trim().replace(/^<|>$/g,'');
    let decoded=unwrapped;try{decoded=decodeURIComponent(unwrapped);}catch{}
    const parsed = parseLinkTarget(decoded, tableCell), id = parsed.fragment.startsWith('^') ? parsed.fragment.slice(1) : '';
    if (!id) return;
    const candidates = renames.filter(rename => rename.from === id);
    const match = candidates.filter(rename => !parsed.path ? (raw.trim().startsWith('^') || rename.path === sourcePath) : index.resolve(parsed.path,sourcePath).path === rename.path);
    if (match.length !== 1) return;
    const parts = wikiLinkParts(unwrapped, tableCell), destination = parts.destination.trim();
    const at = raw.indexOf(destination);
    const replacement = canonicalize ? '^'+match[0].to : (destination.includes('^')?destination.slice(0,destination.indexOf('^')+1):destination.slice(0,destination.toLowerCase().indexOf('%5e')+3))+match[0].to;
    result.push({from:span.from+at,to:span.from+at+destination.length,insert:replacement});
  };
  for(const link of metadata.linkOccurrences) if(link.kind==='wiki'){
    const from=link.from+(link.embed?3:2),to=link.to-2;
    edit({from,to},model.text.slice(from,to),isTableCellRange(model,link.from,link.to));
  }
  for(const node of model.nodes) if(node.name==='URL' && metadata.linkOccurrences.some(link=>link.kind!=='wiki'&&link.from<=node.from&&link.to>=node.to))
    edit(node,model.text.slice(node.from,node.to));
  for(const definition of metadata.linkDefinitions){
    const node=model.nodes.find(node=>node.name==='URL'&&node.from>=definition.from&&node.to<=definition.to);
    if(node&&!result.some(change=>change.from===node.from))edit(node,model.text.slice(node.from,node.to));
  }
  return result;
}

/** A last marker bound to a Callout, never an equation's ID or a nested child's ID. */
export function calloutAnchors(model: MarkdownModel){
  const blocks=blockContainers(model), math=new Set(equations(model).flatMap(e=>e.id?.startsWith('eq-')&&e.anchor?[e.anchor.from]:[]));
  const lineStart=(at:number)=>model.text.lastIndexOf('\n',at-1)+1;
  const lineEnd=(at:number)=>{const end=model.text.indexOf('\n',at);return end<0?model.text.length:end;};
  return extractMetadata(model).blockIds.flatMap(anchor=>{
    if(math.has(anchor.from))return[];
    const owners=blocks.filter(block=>block.from<=anchor.from&&block.to>=anchor.to);
    const block=owners.at(-1);
    if(block?.kind==='callout'&&block.to===anchor.to&&anchor.from>=block.bodyFrom)return[{anchor,block}];
    const adjacent=blocks.filter(candidate=>candidate.kind==='callout'&&lineStart(anchor.from)===lineEnd(candidate.to)+1&&
      model.text.slice(lineStart(anchor.from),anchor.from)===sourceLinePrefix(model.text.slice(lineStart(candidate.from),lineEnd(candidate.from))).replace(/>[\t ]?$/,''));
    const owner=adjacent.at(-1);
    return owner?[{anchor,block:owner}]:[];
  });
}
export function retypedCalloutIds(before:MarkdownModel,after:MarkdownModel,path:string):ReferenceRename[]{
  const old=contentTargets(before).targets.filter(target=>target.kind==='callout');
  const current=calloutAnchors(after), result:ReferenceRename[]=[];
  const changes=changesBetween(before.text,after.text);
  const mapped=(at:number)=>{let delta=0;for(const change of changes){if(change.to<=at)delta+=change.insert.length-(change.to-change.from);else if(change.from<at)return null;}return at+delta;};
  for(const target of old){
    const exact=current.filter(item=>item.anchor.id===target.id);
    const sameName=current.filter(item=>contentTargetName(item.anchor.id)===contentTargetName(target.id));
    const sameOwner=current.filter(item=>item.block.from===mapped(target.focus.from));
    const candidates=exact.length?exact:sameOwner.length?sameOwner:sameName;
    if(candidates.length!==1)continue;
    const item=candidates[0];
    if(item.block.type===target.type)continue;
    // Undo can restore both the former type and its exact ID. A hyphenated raw
    // type must not make that restored name grow another prefix on each Undo.
    const next=item.anchor.id!==target.id&&item.anchor.id.startsWith(item.block.type+'-')
      ?item.anchor.id:item.block.type+'-'+contentTargetName(target.id);
    if(!validContentTargetId(next))throw new Error('Callout类型不能形成类型-名称身份，请使用可引用的类型键');
    result.push({from:target.id,to:next,path});
  }
  return result;
}
export function renameDefinition(model:MarkdownModel,renames:readonly ReferenceRename[]):SourceChange[]{
  return extractMetadata(model).blockIds.flatMap(anchor=>{
    const rename=renames.find(rename=>rename.from===anchor.id);
    return rename?[{from:anchor.from+1,to:anchor.to,insert:rename.to}]:[];
  });
}
