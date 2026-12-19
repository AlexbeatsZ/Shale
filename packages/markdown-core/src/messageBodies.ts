import type { MarkdownModel, SourceSpan } from './syntax.js';
import { extractMetadata, type Metadata } from './metadata.js';
import { parseYamlSource } from './properties.js';

interface MessageBody extends SourceSpan {
  anchor: Metadata['blockIds'][number];
  label: string;
  options?: string;
}
const cache = new WeakMap<MarkdownModel, MessageBody[]>();

export function messageBodies(model: MarkdownModel): MessageBody[] {
  const cached = cache.get(model);
  if (cached) return cached;
  const result: MessageBody[] = [];
  const { text, nodes } = model;
  const lineStart = (at: number) => text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = (at: number) => { const end = text.indexOf('\n', at); return end < 0 ? text.length : end; };
  // Only metadata-backed, top-level paragraphs can start a message. Code, math,
  // comments, blockquotes and front matter are excluded by the Markdown model.
  if (text.includes('^msg-')) {
    const headers: { at: number; anchor: Metadata['blockIds'][number]; label: string; options?: string }[] = [];
    const paragraphs = new Set(nodes.filter(n => n.name === 'Paragraph' && n.parent === 0).map(n => n.from));
    for (const anchor of extractMetadata(model).blockIds) {
      if (!anchor.id.startsWith('msg-')) continue;
      const at = lineStart(anchor.from);
      const match = /^@([\p{L}\p{M}\p{N} ._+():/@-]{1,250})\{([a-zA-Z0-9%_.=;~-]{0,1500})\}[ \t]+\^msg-([ua])-[a-f0-9]{32}[ \t]*$/u.exec(text.slice(at, lineEnd(at)));
      if (!match || !paragraphs.has(at) || (match[1] === '我') !== (match[3] === 'u') || (match[2] && match[3] === 'u')) continue;
      if (match[2] && !match[2].split(';').every(pair => /^[a-zA-Z]\w*=[a-zA-Z0-9%_.~-]*$/.test(pair))) continue;
      headers.push({ at, anchor, label: match[1], options: match[2] || undefined });
    }
    for (let i = 0; i < headers.length; i++) {
      const { anchor, label } = headers[i];
      let from = Math.min(text.length, lineEnd(anchor.to) + 1), to = headers[i + 1]?.at ?? text.length;
      while (from < to && text[from] === '\n') from++;
      while (to > from && text[to - 1] === '\n') to--;
      result.push({ anchor, label, options: headers[i].options, from, to });
    }
  }
  cache.set(model, result);
  return result;
}

const answers = new WeakMap<MarkdownModel, MessageBody[]>();
function answerBodies(model: MarkdownModel) {
  const cached = answers.get(model);
  if (cached) return cached;
  let result: MessageBody[] = [];
  if (model.frontmatter && model.text.includes('^msg-a-')) {
    const yaml = model.text.slice(4, model.frontmatter.to).replace(/\n---[ \t]*\n?$/, '');
    const doc = parseYamlSource(yaml);
    const pageId = doc.get('agent-id');
    if (!doc.errors.length && doc.get('shale-page') === 'agent' && doc.get('agent-format') === 3 &&
        typeof pageId === 'string' && /^[\da-f-]{36}$/i.test(pageId)) {
      const bodies = messageBodies(model);
      const ids = extractMetadata(model).blockIds.filter(b => b.id.startsWith('msg-'));
      if (ids.length === bodies.length && new Set(ids.map(b => b.id)).size === ids.length &&
          bodies.every(b => model.text.slice(b.from,b.to).trim()))
        result = bodies.filter(b => b.anchor.id.startsWith('msg-a-'));
    }
  }
  answers.set(model, result);
  return result;
}

// The immutable message owns its blocks. Relative positions distinguish repeats,
// and the content fingerprint prevents relinking to a replacement at the same offset.
export function answerBlockId(model: MarkdownModel, block: SourceSpan, namespace: string) {
  const owner = answerBodies(model).find(b => b.from <= block.from && block.to <= b.to);
  if (!owner) return;
  let hash = 2166136261;
  for (let i = block.from; i < block.to; i++) hash = Math.imul(hash ^ model.text.charCodeAt(i), 16777619);
  return `${namespace}-${owner.anchor.id.slice(6)}-${block.from - owner.from}-${(hash >>> 0).toString(36)}`;
}
