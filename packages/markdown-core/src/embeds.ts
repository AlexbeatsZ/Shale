import { blockContainers, sourceLinePrefix } from './blocks.js';
import { fenceKind } from './academicBlocks.js';
import { contentTargets } from './contentTargets.js';
import { renameDefinition, rewriteContentLinks, type ReferenceRename } from './referenceEdits.js';
import { SourceDocument } from './source.js';

import { analyzeMarkdown, type MarkdownModel } from './syntax.js';
import { extractMetadata } from './metadata.js';
import { htmlMediaTargets } from './html.js';

/** Declared transclusions only; ordinary links never confer read permission. */
export function embeddedTargets(source: string | MarkdownModel): string[] {
  const model = typeof source === 'string' ? analyzeMarkdown(source.replace(/^\ufeff/, '').replace(/\r\n|\r/g, '\n')) : source;
  const forbidden = [...model.literal, ...model.html, ...model.htmlBlocks, ...extractMetadata(model).comments, ...(model.frontmatter ? [model.frontmatter] : [])];
  const allowed = (from: number, to: number) => !forbidden.some(r => from < r.to && to > r.from) && !(from > 0 && model.text[from - 1] === '\\');
  const targets = new Set<string>();
  for (const m of model.text.matchAll(/!\[\[([^\]\n]+)\]\]/g)) if (allowed(m.index!, m.index! + m[0].length)) targets.add(m[1]);
  for (const node of model.nodes.filter(n => n.name === 'Image')) {
    if (!allowed(node.from, node.to)) continue;
    const text = model.text.slice(node.from, node.to);
    const url = text.match(/\]\(<?(.*?)>?\s*(?:"[^"]*")?\)$/)?.[1];
    if (url) targets.add(url.trim());
  }
  for (const block of model.htmlBlocks) for (const target of htmlMediaTargets(model.text.slice(block.from, block.to))) targets.add(target);
  for (const tag of model.html) for (const target of htmlMediaTargets(tag.raw)) targets.add(target);
  return [...targets].filter(t => !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(t));
}

/** Offline only. Caller supplies the complete Markdown inventory and reviews the changed files. */
export function migrateDiagramAnchors(files: ReadonlyMap<string, string>) {
  const renames: ReferenceRename[] = [], counts = new Map<string, number>();
  const paths = [...files.keys()];
  for (const [path, raw] of files) {
    if (!/\^(?:code|svg|mermaid)-/.test(raw)) continue;
    const model = analyzeMarkdown(new SourceDocument(raw).text, path);
    const meta = extractMetadata(model);
    const anchors = meta.blockIds.filter(anchor => !meta.linkDefinitions.some(d => anchor.from >= d.from && anchor.to <= d.to));
    for (const { id } of anchors) counts.set(id, 1 + (counts.get(id) ?? 0));
    for (const block of blockContainers(model)) {
      if (block.kind !== 'code' || !block.closed) continue;
      const kind = fenceKind(block.language);
      if (kind !== 'svg' && kind !== 'mermaid') continue;
      const start = model.text.lastIndexOf('\n', block.from - 1) + 1;
      const prefix = sourceLinePrefix(model.text.slice(start, model.text.indexOf('\n', start)));
      const anchor = anchors.find(a => a.id.startsWith('code-') && model.text.slice(block.to, a.from) === '\n' + prefix);
      if (anchor) renames.push({ path, from: anchor.id, to: kind + anchor.id.slice(4) });
    }
  }
  for (const rename of renames) {
    if (counts.get(rename.from) !== 1 || counts.has(rename.to)) throw Error('引用标识冲突 ' + rename.from + ' → ' + rename.to);
    counts.set(rename.to, 1);
  }
  const changes = new Map<string, string>();
  if (renames.length) for (const [path, raw] of files) {
    if (!/(?:\^|%5e)code-/i.test(raw)) continue;
    const doc = new SourceDocument(raw), model = analyzeMarkdown(doc.text, path);
    const own = renames.filter(rename => rename.path === path);
    const edits = [...renameDefinition(model, own), ...rewriteContentLinks(model, path, paths, renames, true)];
    if (!edits.length) continue;
    doc.apply(edits);
    const after = contentTargets(analyzeMarkdown(doc.text, path));
    for (const rename of own) if (!after.targets.some(t => t.id === rename.to && t.kind === rename.to.split('-')[0]))
      throw Error('迁移后无法解析 ' + rename.to);
    changes.set(path, doc.raw);
  }
  return { renames, changes };
}
