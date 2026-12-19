import type { MarkdownModel, SourceSpan } from './syntax.js';
import { extractMetadata } from './metadata.js';
import { blockContainers, sourceLinePrefix } from './blocks.js';
import { tableModels } from './tables.js';
import { chapterAt } from './numbering.js';
import { tableCaptionParts } from './tableCaptionSyntax.js';
export function fenceKind(language: string) {
  const name = language.toLowerCase();
  return name === 'svg' || name === 'mermaid' || name === 'html' ? name : 'code' as const;
}
export const fenceLabels = { svg: 'SVG', mermaid: 'Mermaid', code: 'Code' };
export interface AcademicBlock extends SourceSpan { kind: 'callout' | 'table' | keyof typeof fenceLabels; type: string; number: string; caption?: string; captionRange?: SourceSpan }
const cache = new WeakMap<MarkdownModel, AcademicBlock[]>();
export function academicBlocks(model: MarkdownModel): AcademicBlock[] {
  const hit = cache.get(model); if (hit) return hit;
  const candidates: Omit<AcademicBlock, 'number'>[] = blockContainers(model).filter(block => block.kind === 'callout')
    .map(block => ({ from: block.from, to: block.to, kind: 'callout', type: block.type }));
  for (const block of blockContainers(model)) {
    if (block.kind !== 'code' || !block.closed) continue;
    const kind = fenceKind(block.language);
    if (kind !== 'html') candidates.push({ from: block.from, to: block.to, kind, type: kind });
  }
  for (const table of tableModels(model)) {
    let start = model.text.lastIndexOf('\n', table.from - 2) + 1;
    if (!model.text.slice(start, table.from).trim()) start = model.text.lastIndexOf('\n', start - 2) + 1;
    const end = model.text.indexOf('\n', start), raw = model.text.slice(start, end < 0 ? model.text.length : end);
    const prefix = sourceLinePrefix(raw), parsed = tableCaptionParts(raw.slice(prefix.length));
    const node = parsed && model.nodes.find(node => ['TableCaption', 'BlockEffectMark'].includes(node.name) && node.from === start + prefix.length);
    const tablePrefix = sourceLinePrefix(model.text.slice(table.from, table.rows[0].to));
    candidates.push({ from: table.from, to: table.to, kind: 'table', type: 'table',
      ...(node && prefix === tablePrefix ? { caption: parsed![2], captionRange: { from: start, to: node.to } } : {}) });
  }
  const counters = new Map<string, number>(), headings = extractMetadata(model).headings;
  const result = candidates.sort((a,b) => a.from-b.from).map(block => {
    const section = chapterAt(headings, block.from), chapter = (model.numberingStart?.chapter ?? 0) + section;
    const group = block.kind + ':' + block.type, key = chapter + ':' + group;
    const count = (counters.get(key) ?? (section === 0 ? model.numberingStart?.academic.get(group) : undefined) ?? 0) + 1; counters.set(key, count);
    return { ...block, number: `${chapter}-${count}` };
  });
  cache.set(model, result); return result;
}
