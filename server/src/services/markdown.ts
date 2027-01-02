import { boardBodyStart } from '../contracts/board.js';
import matter from 'gray-matter';
import path from 'node:path';
import { analyzeMarkdown, contentTargets, equations, extractMetadata, isGlobalContentTarget, parseLinkTarget, type Equation } from '@shale/markdown-core';
import { normalizeStoredTags } from '@shale/search-core';

export interface ParsedNote {
  title: string;
  frontmatter: Record<string, unknown>;
  body: string;
  tags: string[];
  /** Wikilink targets (without alias / heading). */
  links: string[];
  headings: string[];
  outline?: { text: string; level: number }[];
  contentTargets: ReturnType<typeof contentTargets>;
  unidentifiedEquations: Pick<Equation, 'from' | 'tex' | 'number' | 'tag' | 'heading'>[];
}

// Keep only the frontmatter and Markdown blocks. Never decode strokes or pass
// their payloads through gray-matter, the Markdown parser or the tokenizer.
function boardText(raw: string) {
  if (boardBodyStart(raw) < 0) return;
  const source = raw.replace(/^\ufeff/, '').replace(/\r\n|\r/g, '\n');
  const start = boardBodyStart(source);
  let text = source.slice(0, start);
  const blocks: { at: number; delta: number }[] = [];
  const marker = /^<!-- block ([\da-f-]+) .+ -->\n/gm;
  marker.lastIndex = start;
  for (let match; (match = marker.exec(source));) {
    const from = marker.lastIndex;
    const close = '\n<!-- end ' + match[1] + ' -->';
    const end = source.indexOf(close, from);
    if (end < 0) break;
    text += '\n';
    blocks.push({ at: text.length, delta: from - text.length });
    text += source.slice(from, end) + '\n';
    marker.lastIndex = end + close.length;
  }
  function sourceAt(pos: number) {
    let lo = 0, hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (blocks[mid].at <= pos) lo = mid + 1;
      else hi = mid;
    }
    return pos + (lo ? blocks[lo - 1].delta : 0);
  }
  return { text, sourceAt };
}

export function noteText(input: string) {
  const board = boardText(input);
  const raw = board?.text ?? input;
  let frontmatter: Record<string, unknown> = {};
  let body = raw;
  try {
    // gray-matter 4 caches by full source (including the original Buffer) when
    // options are omitted. Each streamed save is unique, even without YAML.
    const fm = matter(raw, {});
    frontmatter = (fm.data ?? {}) as Record<string, unknown>;
    body = fm.content;
  } catch {
    /* malformed frontmatter — index raw */
  }

  return { raw, body, frontmatter, sourceAt: board?.sourceAt };
}

/** Parse a markdown document into structured fields used for search & links. */
export function parseNote(rel: string, input: string): ParsedNote {
  const { raw, body, frontmatter, sourceAt } = noteText(input);
  const model = analyzeMarkdown(raw.replace(/^\ufeff/, '').replace(/\r\n|\r/g, '\n'));
  const metadata = extractMetadata(model);
  const links = new Set(metadata.links);
  const tags = new Set(metadata.tags);
  for (const [key, value] of Object.entries(frontmatter))
    if (/^tags?$/i.test(key)) for (const tag of normalizeStoredTags(value)) tags.add(tag);

  const headings = metadata.headings.map((heading) => heading.text);

  const fmTitle = typeof frontmatter.title === 'string' ? frontmatter.title : undefined;
  const title = fmTitle || path.basename(rel).replace(/\.(md|markdown|board)$/i, '');

  let targets = contentTargets(model);
  if (sourceAt) {
    // Targets are cached on the Markdown model. Map copies to editor offsets.
    const span = ({ from, to }: { from: number; to: number }) => ({ from: sourceAt(from), to: sourceAt(to) });
    targets = { ...targets, targets: targets.targets.map(target => ({
      ...target, ...span(target), focus: span(target.focus),
      protectedSpans: target.protectedSpans.map(span),
      captionRange: target.captionRange && span(target.captionRange),
      anchor: target.anchor && span(target.anchor),
      startAnchor: target.startAnchor && span(target.startAnchor),
      endAnchor: target.endAnchor && span(target.endAnchor),
    })) };
  }
  return { title, frontmatter, body, tags: [...tags], links: [...links], headings,
    outline: metadata.headings.map(({ text, level }) => ({ text, level })), contentTargets: targets,
    unidentifiedEquations: equations(model).filter(value => !value.id && value.referenceable && !value.ambiguous)
      .map(({ from, tex, number, tag, heading }) => ({ from: sourceAt ? sourceAt(from) : from, tex, number, tag, heading })) };
}

/** Normalize a wikilink target to a comparable key (basename, no ext, lower). */
export function linkKey(target: string): string {
  const parsed = parseLinkTarget(target);
  if (isGlobalContentTarget(target)) return parsed.fragment;
  const base = parsed.path;
  return base.replace(/\.(md|markdown|board)$/i, '').toLowerCase();
}
