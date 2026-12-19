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
  const models = new Map<string, MarkdownModel>();
  const mentioned = new Set<string>();
  const generated = /(?:\^|%5e)([\p{L}\p{N}_-]+-[a-f0-9]{32}-\d+-[a-z0-9]+)/giu;
  for (const [path, raw] of files) {
    // A diagram with no written ID can be referenced exclusively from another file.
    const matches = [...raw.matchAll(generated)];
    if (!matches.length && !/(?:\^|%5e)(?:code|svg|mermaid|msg-a)-/i.test(raw)) continue;
    for (const match of matches) mentioned.add(match[1]);
    const model = analyzeMarkdown(new SourceDocument(raw).text, path);
    models.set(path, model);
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
  // Generated IDs belong to answer blocks, never to anchor text. Resolve only
  // referenced IDs, including the former code namespace for diagram fences.
  const tracked = [...models].flatMap(([path, model]) => {
    if (!mentioned.size || !model.text.includes('^msg-a-')) return [];
    return contentTargets(model).targets.flatMap(target => {
      if (target.anchor || !/-[a-f0-9]{32}-\d+-[a-z0-9]+$/.test(target.id)) return [];
      const ids = [target.id];
      if (target.kind === 'mermaid' || target.kind === 'svg') ids.push(target.id.replace(/^[^-]+-/, 'code-'));
      return ids.filter(id => mentioned.has(id)).map(from => ({ path, from, target }));
    });
  });
  const seen = new Set<string>();
  for (const { from } of tracked) {
    if (seen.has(from) || counts.has(from)) throw Error('引用标识冲突 ' + from);
    seen.add(from);
  }

  // An edited reference inside an answer can shift the next referenced block.
  // Replan from original offsets until the complete set of edits is stable.
  let derived: ReferenceRename[] = [];
  for (let pass = 0; pass <= tracked.length + 1; pass++) {
    const changes = new Map<string, string>();
    const links = [...renames, ...derived], next: ReferenceRename[] = [];
    for (const [path, model] of models) {
      const own = renames.filter(rename => rename.path === path);
      const edits = [...renameDefinition(model, own), ...rewriteContentLinks(model, path, paths, links, true)];
      let updated = model;
      if (edits.length) {
        const doc = new SourceDocument(files.get(path)!);
        doc.apply(edits);
        updated = analyzeMarkdown(doc.text, path);
        changes.set(path, doc.raw);
      }
      const local = tracked.filter(item => item.path === path);
      if (!local.length && !own.length) continue;
      const after = contentTargets(updated);
      for (const rename of own) if (!after.targets.some(t => t.id === rename.to && t.kind === rename.to.split('-')[0]))
        throw Error('迁移后无法解析 ' + rename.to);
      for (const { from, target } of local) {
        const offset = edits.reduce((at, e) => e.to <= target.focus.from ? at + e.insert.length - (e.to - e.from) : at, target.focus.from);
        const matches = after.targets.filter(t => t.kind === target.kind && t.focus.from === offset);
        if (matches.length !== 1) throw Error('迁移后无法定位回答块 ' + from);
        const to = matches[0].id;
        if (from === to) continue;
        if (counts.has(to) && !own.some(r => r.to === to)) throw Error('引用标识冲突 ' + to);
        next.push({ path, from, to });
      }
    }
    if (next.length === derived.length && next.every((r,i) => r.from === derived[i].from && r.to === derived[i].to))
      return { renames: links, changes };
    derived = next;
  }
  throw Error('回答中的引用互相影响，无法安全迁移');
}
