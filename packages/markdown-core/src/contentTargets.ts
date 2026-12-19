import { answerBlockId, messageBodies } from './messageBodies.js';
import { analyzeMarkdown, markdownComments, type MarkdownModel, type SourceSpan, type SyntaxRange } from './syntax.js';
import type { SourceChange } from './source.js';
import { extractMetadata } from './metadata.js';
import { blockContainers, sourceLinePrefix, type BlockContainer } from './blocks.js';
import { academicBlocks, fenceKind, fenceLabels } from './academicBlocks.js';
import { imageEmbeds } from './images.js';
import { htmlContents } from './htmlContent.js';
import { contentTargetName } from './numbering.js';
import { calloutTypeDefinition, emptyCalloutConfiguration, type CalloutConfiguration } from './calloutConfiguration.js';
import { equations } from './equations.js';
import { mathRegions } from './math.js';
import { tableModels } from './tables.js';
import { contentTargetPrefix } from './links.js';

export interface ContentTarget extends SourceSpan {
  id: string;
  kind: 'figure' | 'heading' | 'equation' | 'code' | 'svg' | 'mermaid' | 'callout' | 'table' | 'html' | 'range' | 'message';
  focus: SourceSpan;
  label: string;
  messageNumber?: string;
  messageAuthor?: string;
  messageOptions?: string;
  number?: string | null;
  type?: string;
  caption?: string;
  captionRange?: SourceSpan;
  /** Searchable source summary when the label does not contain it, e.g. a numbered equation's TeX. */
  detail?: string;
  anchor?: SourceSpan;
  startAnchor?: SourceSpan;
  endAnchor?: SourceSpan;
  protectedSpans: SourceSpan[];
}
export interface ContentTargets {
  targets: ContentTarget[];
  issues: { id: string; message: string }[];
}
const cache = new WeakMap<MarkdownModel, ContentTargets>();
// Before global uniqueness filtering, a repeated name still has a structural
// owner. Only the answer preview and finalizer may use these candidates.
const definitions = new WeakMap<MarkdownModel, ContentTarget[]>();
export function answerDefinitions(model: MarkdownModel): readonly ContentTarget[] {
  contentTargets(model);
  return definitions.get(model)!;
}
export const validContentTargetId = (id: string) => contentTargetPrefix.test(id) && /^[\p{L}\p{N}_]+-[\p{L}\p{N}-]+$/u.test(id);

interface SeparatedBlock extends SourceSpan { kind: 'table' | 'html'; label: string }
/** Tables and HTML blocks run until a blank line, so their ID line follows one blank line. */
function separatedBlocks(model: MarkdownModel): SeparatedBlock[] {
  const lineStart = (at: number) => model.text.lastIndexOf('\n', at - 1) + 1;
  return [
    ...tableModels(model).map(table => ({ kind: 'table' as const, from: table.from, to: table.to, label: 'Table' })),
    ...model.htmlBlocks.filter(block => !(model.frontmatter && block.from < model.frontmatter.to))
      .map(block => ({ kind: 'html' as const, from: lineStart(block.from), to: block.to, label: 'HTML' })),
  ];
}

export function contentTargets(model: MarkdownModel): ContentTargets {
  const cached = cache.get(model); if (cached) return cached;
  const { text, nodes } = model, meta = extractMetadata(model);
  const targets: ContentTarget[] = [], issues: ContentTargets['issues'] = [];
  const issue = (id: string, message: string) => { issues.push({ id, message }); };
  const lineStart = (at: number) => text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = (at: number) => { const end = text.indexOf('\n', at); return end < 0 ? text.length : end; };
  const prefix = (at: number) => sourceLinePrefix(text.slice(lineStart(at), lineEnd(at)));
  const counts = new Map<string, number>();
  for (const anchor of meta.blockIds) counts.set(anchor.id, (counts.get(anchor.id) ?? 0) + 1);
  const typed = meta.blockIds.filter(anchor => contentTargetPrefix.test(anchor.id));
  const used = new Set<number>();
  const derived = new Set<string>();
  const add = (target: Omit<ContentTarget, 'protectedSpans'>) => {
    if (!target.anchor && !target.startAnchor) {
      if (counts.has(target.id) || derived.has(target.id)) issue(target.id, 'Duplicate answer block ID');
      derived.add(target.id);
    }
    targets.push({ ...target, protectedSpans: [target.anchor, target.startAnchor, target.endAnchor].filter((span): span is SourceSpan => !!span) });
    if (target.anchor) used.add(target.anchor.from);
  };
  for (const heading of meta.headings) {
    const anchor = typed.find(candidate => candidate.id.startsWith('heading-') && candidate.from >= heading.from && candidate.to <= heading.to);
    if (!anchor || !validContentTargetId(anchor.id) || !/^(?:[\t ]*(?:#+[\t ]*)?|[\t ]*\n[\t ]*[=-]+[\t ]*)$/.test(text.slice(anchor.to, heading.to))) continue;
    const owner = nodes.find(node => node.from === heading.from && node.to === heading.to && /^(?:ATXHeading[1-6]|BodyHeading)$/.test(node.name));
    const containerEnd = owner?.parent === null || owner?.parent === undefined ? text.length : nodes[owner.parent].to;
    const next = meta.headings.find(candidate => candidate.from > heading.from && candidate.level <= heading.level &&
      nodes.some(node => node.from === candidate.from && node.to === candidate.to && node.parent === owner?.parent));
    add({ id: anchor.id, kind: 'heading', from: heading.from, to: Math.min(next?.from ?? containerEnd, containerEnd),
      focus: { from: heading.from, to: heading.to }, label: heading.text, anchor });
  }
  for (const image of imageEmbeds(model)) {
    if (!image.id || !image.anchor || !validContentTargetId(image.id)) continue;
    add({ id: image.id, kind: 'figure', from: image.from, to: image.anchor.to, focus: { from: image.from, to: image.to },
      label: `Fig. ${image.number}`, number: image.number, caption: image.alias ?? '', anchor: image.anchor });
  }
  for (const content of htmlContents(model)) {
    const embed = content.attachment;
    if (!embed?.id || !embed.anchor || !validContentTargetId(embed.id)) continue;
    add({ id: embed.id, kind: 'html', from: embed.from, to: embed.anchor.to, focus: { from: embed.from, to: embed.to },
      label: `HTML ${content.number}`, number: content.number, caption: embed.alias ?? '', anchor: embed.anchor });
  }
  for (const equation of equations(model)) {
    if (!equation.id?.startsWith('eq-') || !validContentTargetId(equation.id)) continue;
    if (!equation.referenceable || equation.ambiguous) {
      issue(equation.id, 'Equation is not a unique referenceable target');
      if (!equation.referenceable || !equation.anchor) continue;
    }
    const start = lineStart(equation.from);
    add({ id: equation.id, kind: 'equation', from: /^(?:[\t ]*> ?)*[\t ]*$/.test(text.slice(start, equation.from)) ? start : equation.from, to: equation.anchor?.to ?? equation.to,
      focus: { from: equation.from, to: equation.to }, label: equation.number ? `Eq. (${equation.number})` : equation.tex.trim(), number: equation.number,
      ...(equation.number ? { detail: equation.tex.trim().slice(0, 240) } : {}), anchor: equation.anchor });
  }
  for (const block of blockContainers(model)) {
    if (block.kind === 'quote' || (block.kind === 'code' && !block.closed)) continue;
    const html = block.kind === 'code' && block.language.toLowerCase() === 'html' ? htmlContents(model).find(entry => entry.from === block.from) : undefined;
    const kind = block.kind === 'code' ? fenceKind(block.language) : block.kind;
    const namespace = block.kind === 'callout' ? block.type : kind;
    const anchor = typed.find(candidate => {
      if (!candidate.id.startsWith(namespace + '-') || !validContentTargetId(candidate.id)) return false;
      if (block.kind === 'callout' && candidate.from >= block.bodyFrom && candidate.to === block.to) {
        const containing = blockContainers(model).filter(container => container.from <= candidate.from && container.to >= candidate.to);
        return containing.at(-1) === block;
      }
      if (candidate.from < block.to || lineStart(candidate.from) !== lineEnd(block.to) + 1) return false;
      const rawPrefix = text.slice(lineStart(candidate.from), candidate.from);
      const ownerPrefix = block.kind === 'callout' ? prefix(block.from).replace(/>[\t ]?$/, '') : prefix(block.from);
      return rawPrefix === prefix(candidate.from) && prefix(candidate.from) === ownerPrefix;
    });
    const id = anchor?.id ?? answerBlockId(model, block, namespace);
    if (!id || !validContentTargetId(id)) continue;
    const academic = academicBlocks(model).find(item => item.kind === kind && item.from === block.from);
    add({ id, kind, from: block.from, to: Math.max(block.to, anchor?.to ?? 0),
      focus: { from: block.from, to: block.to }, label: block.kind === 'code' ? block.language || 'Code' : block.title || block.type,
      ...(html ? { number: html.number, label: `HTML ${html.number}` } : {}),
      ...(academic && kind !== 'html' ? { number: academic.number, ...(kind === 'callout' ? { type: block.type }
        : { label: `${fenceLabels[kind]} ${academic.number}`, detail: block.language }) } : {}), anchor });
  }
  for (const block of separatedBlocks(model)) {
    const blank = lineEnd(block.to) + 1;
    const separated = blank <= text.length && text.slice(blank, lineEnd(blank)).trimEnd() === prefix(block.from).trimEnd();
    const anchor = separated ? typed.find(candidate => candidate.id.startsWith(block.kind + '-') && validContentTargetId(candidate.id) &&
      lineStart(candidate.from) === lineEnd(blank) + 1 && text.slice(lineStart(candidate.from), candidate.from) === prefix(block.from)) : undefined;
    const id = anchor?.id ?? (block.kind === 'table' ? answerBlockId(model, block, 'table') : undefined);
    if (id) {
      const academic = block.kind === 'table' ? academicBlocks(model).find(item => item.kind === 'table' && item.from === block.from) : undefined;
      const html = block.kind === 'html' ? htmlContents(model).find(entry => entry.from === block.from && entry.representation === 'block') : undefined;
      add({ id, kind: block.kind, from: academic?.captionRange?.from ?? block.from, to: anchor?.to ?? block.to,
        focus: { from: block.from, to: block.to }, label: academic ? `Table ${academic.number}` : block.label,
        ...(academic ? { number: academic.number, caption: academic.caption, captionRange: academic.captionRange } : {}),
        ...(html ? { number: html.number, label: `HTML ${html.number}` } : {}), anchor });
    }
  }
  const forbidden = [...model.literal, ...model.html, ...model.htmlBlocks, ...markdownComments(model), ...mathRegions(model), ...(model.frontmatter ? [model.frontmatter] : [])];
  let question = 0;
  for (const { anchor, label, options, from, to } of messageBodies(model)) {
    if (anchor.id.startsWith('msg-u-')) question++;
    if (!text.slice(from, to).trim()) { issue(anchor.id, 'Empty message'); continue; }
    add({ id: anchor.id, kind: 'message', messageNumber: Math.max(1, question) + '-1', messageAuthor: label, messageOptions: options, from, to, focus: { from, to }, anchor,
      label: label + ' · ' + text.slice(from, Math.min(from + 48, to)).replace(/\s+/g, ' ') });
  }
  const markers: { id: string; edge: string; from: number; to: number; node?: SyntaxRange; inline?: boolean }[] = [];
  for (const match of text.matchAll(/^(?:[\t ]*>[\t ]?)*[\t ]*(\^range-[^\s:]+):([^\s]+)[\t ]*$/gm)) {
    const from = match.index! + match[0].indexOf(match[1]), to = from + match[1].length + match[2].length + 1;
    if (forbidden.some(span => from < span.to && to > span.from)) continue;
    const id = match[1].slice(1);
    if (!['start', 'end'].includes(match[2])) { issue(id, 'Invalid range boundary syntax'); continue; }
    const node = nodes.find(candidate => candidate.name === 'Paragraph' && candidate.from === from && candidate.to >= to && !text.slice(to, candidate.to).trim());
    markers.push({ id, edge: match[2], from, to, node });
  }
  for (const comment of markdownComments(model)) {
    const raw = text.slice(comment.from, comment.to);
    const parsed = /^%%\^(range-[\p{L}\p{N}_-]+):(start|end)%%$/u.exec(raw);
    if (parsed) markers.push({ id: parsed[1], edge: parsed[2], ...comment, inline: true });
  }
  markers.sort((a,b) => a.from-b.from);
  const groups = new Map<string, typeof markers>();
  for (const marker of markers) { const group = groups.get(marker.id) ?? []; group.push(marker); groups.set(marker.id, group); }
  for (const [id, group] of groups) {
    const [start, end] = group;
    if (!validContentTargetId(id) || group.length !== 2 || start.edge !== 'start' || end.edge !== 'end' || counts.has(id)) {
      issue(id, 'Range requires one unique start and end'); continue;
    }
    if (!(start.inline && end.inline) && (!start.node || !end.node || start.node.parent !== end.node.parent || prefix(start.from) !== prefix(end.from))) {
      issue(id, 'Range boundaries must be complete blocks in the same container'); continue;
    }
    if (markers.some(marker => marker.id !== id && ((marker.from > start.from && marker.from < end.from) !==
      (groups.get(marker.id)?.every(other => other.from > start.from && other.from < end.from) ?? false)))) {
      issue(id, 'Crossing range boundaries'); continue;
    }
    const from = start.inline ? start.to : Math.min(text.length, lineEnd(start.to) + 1), to = end.inline ? end.from : lineStart(end.from);
    const children = nodes.filter(node => node.parent === start.node?.parent && node.from >= from && node.to <= to);
    if (from >= to || (!start.inline && !children.some(node => !markers.some(marker => marker.node === node)))) { issue(id, 'Range has no complete content blocks'); continue; }
    add({ id, kind: 'range', from, to, focus: { from, to }, label: id.slice(6),
      startAnchor: { from: start.from, to: start.to }, endAnchor: { from: end.from, to: end.to } });
  }
  for (const anchor of typed) {
    if (!used.has(anchor.from)) issue(anchor.id, 'Typed anchor does not match a structural target');
  }
  for (const [id, count] of counts) if (count > 1 && contentTargetPrefix.test(id)) issue(id, 'Duplicate content target ID');
  definitions.set(model, targets.filter(t => t.anchor && ['equation', 'code', 'svg', 'mermaid', 'table', 'html', 'callout'].includes(t.kind))
    .sort((a, b) => a.anchor!.to - b.anchor!.to));
  const result = { targets: targets.filter(target => (counts.get(target.id) ?? 0) <= 1 && !issues.some(item => item.id === target.id)).sort((a, b) => a.from - b.from), issues };
  cache.set(model, result); return result;
}

export function createContentTarget(model: MarkdownModel, selection: SourceSpan, kind?: ContentTarget['kind'], id?: string): { id: string; changes: SourceChange[] } {
  const { text } = model;
  if (!Number.isInteger(selection.from) || !Number.isInteger(selection.to) || selection.from < 0 || selection.to < selection.from || selection.to > text.length)
    throw new Error('Invalid content selection');
  if (kind === 'message') {
    const message = contentTargets(model).targets.find(t => t.kind === 'message' && t.from === selection.from && t.to === selection.to);
    if (!message) throw Error('消息标识由对话页创建。');
    return { id: message.id, changes: [] };
  }
  const requested = selection;
  if (selection.to > selection.from && text[selection.to - 1] === '\n') selection = { ...selection, to: selection.to - 1 };
  const contains = (span: SourceSpan) => selection.from >= span.from && selection.to <= span.to;
  const meta = extractMetadata(model);
  const heading = meta.headings.find(contains);
  const equation = equations(model).find(contains);
  const image = imageEmbeds(model).find(contains);
  const html = htmlContents(model).find(contains);
  const smallest = <T extends SourceSpan>(spans: readonly T[]) => spans.filter(contains)
    .sort((left, right) => left.to - left.from - (right.to - right.from))[0] as T | undefined;
  const block = smallest(blockContainers(model).filter((candidate): candidate is BlockContainer & { kind: 'code' | 'callout' } => candidate.kind !== 'quote'));
  const separated = smallest(separatedBlocks(model));
  const structure = smallest([...(block ? [block] : []), ...(separated ? [separated] : [])]);
  const structuralKind = structure?.kind === 'code' ? fenceKind(structure.language) : structure?.kind;
  const inferred = kind ?? (heading ? 'heading' : equation ? 'equation' : image ? 'figure' : html ? 'html' : structuralKind ?? 'range');
  // Resolve the selected structural owner before looking for its identity. An anchored
  // parent must not hide an unanchored (or invalid) formula, heading or nested block.
  const selectedOwner = inferred === 'heading' ? heading : inferred === 'equation' ? equation : inferred === 'figure' ? image
    : inferred === 'html' ? html : inferred === 'code' || inferred === 'svg' || inferred === 'mermaid' || inferred === 'callout' ? block : inferred === 'table' ? separated : undefined;
  const existing = contentTargets(model).targets.find(target => target.kind === inferred &&
    (inferred === 'range' ? requested.from === target.from && requested.to === target.to
      : selectedOwner && target.focus.from === selectedOwner.from && target.focus.to === selectedOwner.to));
  if (existing) return { id: existing.id, changes: [] };
  const namespace = inferred === 'equation' ? 'eq' : inferred === 'figure' ? 'fig' : inferred === 'callout' ? block?.type : inferred;
  const name = id ?? `${namespace}-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  if (!name.startsWith(namespace + '-') || !validContentTargetId(name)) throw new Error('Invalid typed content target ID');
  if (meta.blockIds.some(anchor => anchor.id === name) || contentTargets(model).issues.some(issue => issue.id === name) || contentTargets(model).targets.some(target => target.id === name))
    throw new Error('Content target ID already exists');
  const changes: SourceChange[] = [];
  let owner: SourceSpan | undefined;
  let extendOwner = false;
  const append = (at: number, insert: string) => changes.push({ from: at, to: at, insert });
  if (inferred === 'heading') {
    if (!heading) throw new Error('Select a heading');
    owner = heading; extendOwner = true;
    if (meta.blockIds.some(anchor => anchor.from >= heading.from && anchor.to <= heading.to)) throw new Error('Heading already has an anchor');
    const raw = text.slice(heading.from, heading.to);
    const suffix = raw.match(/\n[\t ]*[=-]+[\t ]*$/);
    append(heading.to - (suffix?.[0].length ?? 0), ` ^${name}`);
  } else if (inferred === 'figure' || inferred === 'html' && html?.attachment) {
    const media = inferred === 'figure' ? image : html?.attachment;
    if (!media || media.id) throw new Error('Select an unanchored attachment');
    const end = text.indexOf('\n', media.to);
    if (text.slice(media.to, end < 0 ? text.length : end).trim()) throw new Error('Put the attachment on its own line before creating an ID');
    owner = media;
    append(media.to, ` ^${name}`);
  } else if (inferred === 'html' && html?.representation === 'code') {
    owner = html;
    const end = text.indexOf('\n', html.from);
    append(html.to, `\n${sourceLinePrefix(text.slice(html.from, end < 0 ? text.length : end))}^${name}`);
  } else if (inferred === 'equation') {
    if (!equation?.referenceable || equation.id) throw new Error('Select an unanchored referenceable display equation');
    owner = equation;
    append(equation.to, ` ^${name}`);
  } else if (inferred === 'code' || inferred === 'svg' || inferred === 'mermaid' || inferred === 'callout') {
    if (!block || (block.kind === 'code' ? !block.closed || fenceKind(block.language) !== inferred : inferred !== 'callout')) throw new Error('Select a complete typed block');
    owner = block; extendOwner = inferred === 'callout';
    if (inferred === 'callout') {
      const end = text.indexOf('\n', block.from);
      const prefix = sourceLinePrefix(text.slice(block.from, end < 0 ? text.length : end));
      append(block.to, `\n${prefix.trimEnd()}\n${prefix}^${name}`);
    }
    else {
      const start = text.lastIndexOf('\n', block.from - 1) + 1;
      const prefix = sourceLinePrefix(text.slice(start, block.from) + text.slice(block.from, text.indexOf('\n', block.from) < 0 ? text.length : text.indexOf('\n', block.from)));
      append(block.to, `\n${prefix}^${name}`);
    }
  } else if (inferred === 'table' || inferred === 'html') {
    if (!separated || separated.kind !== inferred) throw new Error('Select a complete typed block');
    owner = separated;
    const end = text.indexOf('\n', separated.from);
    const prefix = sourceLinePrefix(text.slice(separated.from, end < 0 ? text.length : end));
    append(separated.to, `\n${prefix.trimEnd()}\n${prefix}^${name}`);
  } else {
    const lineFrom = text.lastIndexOf('\n', selection.from - 1) + 1;
    const completeLines = selection.from === lineFrom && (selection.to === text.length || text[selection.to] === '\n');
    if (!completeLines && selection.from !== selection.to) {
      const protectedRanges = [...model.literal, ...model.html, ...model.htmlBlocks, ...markdownComments(model), ...mathRegions(model),
        ...(model.frontmatter ? [model.frontmatter] : []), ...contentTargets(model).targets.flatMap(target => target.protectedSpans)];
      if (protectedRanges.some(span => selection.from > span.from && selection.from < span.to || selection.to > span.from && selection.to < span.to))
        throw new Error('选区切断了代码、公式或引用身份，请在语法边界重新选择文字');
      append(selection.from, `%%^${name}:start%%`);
      append(selection.to, `%%^${name}:end%%`);
      let next = text;
      for (const change of [...changes].reverse()) next = next.slice(0, change.from) + change.insert + next.slice(change.to);
      const updated = analyzeMarkdown(next);
      const structure = (model: MarkdownModel) => model.nodes.filter(node => /^(?:ATXHeading[1-6]|BodyHeading|FencedCode|Table|Blockquote|ListItem)$/.test(node.name)).map(node => node.name).join(',');
      if (structure(updated) !== structure(model)) throw new Error('选区边界会改变标题、列表或代码结构，请只选择正文文字');
      if (!contentTargets(updated).targets.some(target => target.id === name)) throw new Error('此选区不能安全建立范围引用');
      return { id: name, changes };
    }

    if (selection.from === selection.to || selection.from !== lineFrom || (selection.to !== text.length && text[selection.to] !== '\n'))
      throw new Error('Select complete blocks for a range');
    const sourcePrefix = sourceLinePrefix(text.slice(lineFrom, text.indexOf('\n', lineFrom) < 0 ? text.length : text.indexOf('\n', lineFrom)));
    const candidates = model.nodes.filter(node => (node.from === selection.from || node.from === selection.from + sourcePrefix.length) &&
      /^(?:Paragraph|ATXHeading\d|FencedCode|Blockquote|BulletList|OrderedList|Table|HorizontalRule|BodyHeading)$/.test(node.name));
    const first = candidates.find(node => model.nodes.some(last => last.to === selection.to && last.parent === node.parent));
    if (!first) throw new Error('Range must start and end on complete blocks in the same container');
    const prefix = text.slice(lineFrom, first.from);
    append(selection.from, `${prefix}^${name}:start\n${prefix.trimEnd()}\n`);
    append(selection.to, `\n${prefix.trimEnd()}\n${prefix}^${name}:end`);
  }
  let next = text;
  for (const change of [...changes].sort((left, right) => right.from - left.from)) next = next.slice(0, change.from) + change.insert + next.slice(change.to);
  const created = contentTargets(analyzeMarkdown(next)).targets.find(target => target.id === name);
  if (!created || created.kind !== inferred) throw new Error('Anchor cannot be attached to this structural selection');
  if (owner) {
    const to = owner.to + changes.filter(change => change.from < owner!.to || (extendOwner && change.from === owner!.to))
      .reduce((length, change) => length + change.insert.length - (change.to - change.from), 0);
    const ownerFocusFrom = 'openFrom' in owner && typeof owner.openFrom === 'number' ? owner.openFrom : owner.from;
    if (created.focus.from !== ownerFocusFrom || created.focus.to !== to) throw new Error('Anchor attached to a different structural target');
  }
  return { id: name, changes };
}

/** Shared display contract for links, suggestions, MCP and captions. No source writes. */
export function contentReferenceLabel(target: ContentTarget, alias: string | null, configuration: CalloutConfiguration = emptyCalloutConfiguration()): string {
  if (alias !== null) return !alias.trim() || alias.trim() === '~' ? contentTargetName(target.id) : alias;
  if (target.kind === 'message' && target.messageNumber)
    return `Msg. (${target.id.startsWith('msg-u-') ? 'Q' : 'A'}-${target.messageNumber})`;
  if (target.kind === 'figure') return `Fig. ${target.number}`;
  if (target.kind === 'svg' || target.kind === 'mermaid' || target.kind === 'code') return `${fenceLabels[target.kind]} ${target.number}`;
  if (target.kind === 'html') return `HTML ${target.number}`;
  if (target.kind === 'equation') return target.number === null ? contentTargetName(target.id) : `Eq. (${target.number})`;
  if (target.kind === 'table') return `Table ${target.number}`;
  if (target.kind === 'callout') return `${calloutTypeDefinition(configuration, target.type ?? target.id.split('-')[0]).label} ${target.number}`;
  return target.label || contentTargetName(target.id);
}
export function contentCaption(target: ContentTarget): string {
  const raw = target.caption?.trim() ?? '';
  const title = raw === '~' ? contentTargetName(target.id) : raw;
  return contentReferenceLabel(target, null) + (title ? ' ' + title : '');
}
