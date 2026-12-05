import type { MarkdownModel, SourceSpan } from './syntax.js';
import { markdownComments } from './syntax.js';

export interface MathRegion extends SourceSpan {
  bodyFrom: number;
  bodyTo: number;
  display: boolean;
  closed: boolean;
  kind: 'dollar' | 'code' | 'html';
  block: boolean;
  /** Start of the opening delimiter (`$`, `$$`, `\(`, `\[`); `from` for code/html. */
  openFrom: number;
  /** TeX-style `\( \)` / `\[ \]` delimiters; otherwise `$`/`$$` (kind 'dollar'). */
  delimiter?: 'paren' | 'bracket';
  tex: string;
  /** Source segments exclude quote prefixes without losing source coordinates. */
  segments: SourceSpan[];
}
const cache = new WeakMap<MarkdownModel, Map<string, MathRegion[]>>();
export function isEscaped(text: string, at: number): boolean {
  let n = 0;
  while (at > 0 && text[--at] === '\\') n++;
  return n % 2 === 1;
}

/** Formula boundaries belong to the source model, never to visible DOM. */
export function mathRegions(model: MarkdownModel, languages: readonly string[] = ['math'], options: { multilineInline?: boolean } = {}): MathRegion[] {
  const key = languages.join('\0') + (options.multilineInline ? '\0multiline-inline' : '');
  let configurations = cache.get(model);
  if (!configurations) {
    configurations = new Map();
    cache.set(model, configurations);
  }
  const existing = configurations.get(key);
  if (existing) return existing;
  const { text } = model;
  const result: MathRegion[] = [];
  const excluded = [
    ...model.literal,
    ...model.htmlBlocks,
    ...markdownComments(model),
    ...(model.frontmatter ? [model.frontmatter] : []),
  ].sort((a, b) => a.from - b.from);
  const add = (
    from: number,
    to: number,
    bodyFrom: number,
    bodyTo: number,
    display: boolean,
    closed: boolean,
    kind: MathRegion['kind'],
    block = false,
    openFrom = from,
    delimiter?: MathRegion['delimiter'],
  ) => {
    bodyTo = Math.max(bodyFrom, bodyTo);
    const segments: SourceSpan[] = [];
    let start = bodyFrom;
    // Strip only quote prefixes on subsequent lines. Offsets remain absolute.
    const openingPrefix = text.slice(text.lastIndexOf('\n', from - 1) + 1, bodyFrom).match(/^(?: {0,3}> ?)+/)?.[0] ?? '';
    const depth = (openingPrefix.match(/>/g) ?? []).length;
    for (let p = bodyFrom; p <= bodyTo; p++)
      if (p === bodyTo || text[p] === '\n') {
        let a = start;
        if (start !== bodyFrom && depth) {
          for (let d = 0; d < depth; d++) {
            const m = text.slice(a, p).match(/^ {0,3}> ?/);
            if (m) a += m[0].length;
          }
        }
        segments.push({ from: a, to: p });
        start = p + 1;
      }
    result.push({
      from,
      to,
      bodyFrom,
      bodyTo,
      display,
      closed,
      kind,
      block,
      openFrom,
      ...(delimiter ? { delimiter } : {}),
      segments,
      tex: segments.map((s) => text.slice(s.from, s.to)).join('\n'),
    });
  };
  for (const node of model.nodes)
    if (node.name === 'FencedCode') {
      const raw = text.slice(node.from, node.to);
      const open = raw.match(/^(`{3,}|~{3,})\s*([^\s`]*)[^\n]*(?:\n|$)/);
      if (!open || !languages.includes(open[2])) continue;
      const lastLine = raw.lastIndexOf('\n');
      const closed =
        lastLine >= 0 &&
        new RegExp('^(?: {0,3}> ?)*\\s*' + open[1][0] + '{' + open[1].length + ',}\\s*$').test(
          raw.slice(lastLine + 1),
        );
      add(
        node.from,
        node.to,
        node.from + open[0].length,
        closed ? node.from + lastLine : node.to,
        true,
        closed,
        'code',
        true,
      );
    }
  const htmlScopes = [...model.htmlBlocks];
  for (let i = 0; i < model.html.length; i++) {
    const open = model.html[i];
    if (open.closing || !['span', 'div'].includes(open.tag) || !open.raw.includes('class')) continue;
    let depth = 1;
    for (let j = i + 1; j < model.html.length; j++)
      if (model.html[j].tag === open.tag) {
        const close = model.html[j];
        if (!close.closing && !/\/\s*>$/.test(close.raw)) depth++;
        else if (close.closing) depth--;
        if (depth === 0) {
          if (!htmlScopes.some((r) => open.from >= r.from && close.to <= r.to))
            htmlScopes.push({ from: open.from, to: close.to });
          break;
        }
      }
  }
  for (const range of htmlScopes) {
    const html = text.slice(range.from, range.to);
    for (const m of html.matchAll(/<(span|div)\b[^>]*class=["']([^"']*)["'][^>]*>/gi)) {
      const classes = m[2].split(/\s+/);
      if (!classes.some((c) => ['math', 'math-inline', 'math-block'].includes(c))) continue;
      const from = range.from + m.index!,
        bodyFrom = from + m[0].length;
      const tags = new RegExp('<(\\/?)' + m[1] + '\\b[^>]*>', 'gi');
      tags.lastIndex = m.index! + m[0].length;
      let depth = 1,
        close: RegExpExecArray | null = null;
      for (let tag; (tag = tags.exec(html)); ) {
        if (tag[1]) depth--;
        else if (!/\/\s*>$/.test(tag[0])) depth++;
        if (!depth) {
          close = tag;
          break;
        }
      }
      if (!close) continue;
      const bodyTo = range.from + close.index,
        to = bodyTo + close[0].length;
      if (!result.some((r) => r.from === from && r.to === to))
        add(from, to, bodyFrom, bodyTo, !classes.includes('math-inline'), true, 'html');
    }
  }
  excluded.push(...result.filter((r) => r.kind === 'html'));
  excluded.sort((a, b) => a.from - b.from);

  let blocked = 0, closedAt = -1;
  /**
   * `\( … \)` (inline) and `\[ … \]` (display), as pasted from AI output. Only a
   * closed pair is math. Brackets embedded in prose still need TeX-looking
   * content so existing escaped citations continue to display as text.
   */
  // Link destinations escape parentheses (`[a](file\(x\).md)`): never TeX delimiters.
  const urls = model.nodes.filter((node) => node.name === 'URL' || node.name === 'LinkLabel');
  const texDelimited = (from: number): number | undefined => {
    if (urls.some((url) => from >= url.from && from < url.to)) return;
    const display = text[from + 1] === '[', closer = display ? '\\]' : '\\)';
    const bodyFrom = from + 2;
    let end = bodyFrom;
    for (; end < text.length; end++) {
      if (text[end] === '\n') {
        if (!display && !options.multilineInline) return;
        const blankLine = text.slice(end).match(/^\n(?: {0,3}> ?)*[ \t]*\n/);
        // The display snippet has one empty input line before its closing marker.
        if (display && blankLine && (!/^[ \t]*$/.test(text.slice(bodyFrom, end)) ||
          !/^(?: {0,3}> ?)*[ \t]*\\\]/.test(text.slice(end + blankLine[0].length)))) return;
      }
      if (text.startsWith(closer, end) && !isEscaped(text, end)) break;
    }
    if (end >= text.length) return;
    if (options.multilineInline && excluded.some(range => range.from > from && range.from < end)) return;
    const body = text.slice(bodyFrom, end);
    const to = end + 2, lineFrom = text.lastIndexOf('\n', from - 1) + 1;
    const lineEnd = text.indexOf('\n', to);
    const ownLine = display && /^(?: {0,3}> ?)*[ \t]*$/.test(text.slice(lineFrom, from)) &&
      /^[ \t]*(?:\^[\p{L}\p{N}-]+[ \t]*)?$/u.test(text.slice(to, lineEnd < 0 ? text.length : lineEnd));
    const standalone = ownLine && /^[ \t]*\n/.test(body);
    if (display && !ownLine && !/[\n\\^_{}=]/.test(body)) return;
    add(standalone ? lineFrom : from, to, bodyFrom, end, display, true, 'dollar', standalone, from, display ? 'bracket' : 'paren');
    closedAt = to;
    return to;
  };
  for (let p = 0; p < text.length; ) {
    while (blocked < excluded.length && excluded[blocked].to <= p) blocked++;
    if (blocked < excluded.length && excluded[blocked].from <= p) {
      p = excluded[blocked].to;
      continue;
    }
    if (text[p] === '\\' && (text[p + 1] === '(' || text[p + 1] === '[') && !isEscaped(text, p)) {
      const end = texDelimited(p);
      p = end ?? p + 2;
      continue;
    }
    if (text[p] !== '$' || isEscaped(text, p)) {
      p++;
      continue;
    }
    const display = text[p + 1] === '$';
    const width = display ? 2 : 1;
    // A display snippet starts as $$$$: two opening and two closing dollars,
    // with an empty body. Keep it bounded so the editor can work inside it.
    const emptyDisplay = display && text[p + 2] === '$' && text[p + 3] === '$' && text[p + 4] !== '$';
    // A dollar that just closed the previous formula does not glue onto this
    // opener: `$$a$$$$b$$` is two display formulas, as in Shale.
    if ((text[p - 1] === '$' && p !== closedAt) || (text[p + width] === '$' && !emptyDisplay)) {
      p += width;
      continue;
    }
    if (!display && /\s/.test(text[p + 1] ?? '')) {
      p++;
      continue;
    }
    const from = p,
      bodyFrom = p + width;
    let end = bodyFrom,
      closed = false,
      depth = 0,
      // Like MathJax's own delimiter search, a closer inside TeX braces belongs
      // to an argument (mhchem `\ce{A <=>[$k_1$] B}`). Unbalanced braces fall
      // back to the first valid closer so a stray `{` cannot swallow text.
      fallback = -1;
    for (; end < text.length; end++) {
      if (!display && text[end] === '\n' && !options.multilineInline) break;
      if (!display && options.multilineInline && excluded.some(range => range.from === end && range.from > from)) break;
      if ((text[end] === '{' || text[end] === '}') && !isEscaped(text, end)) {
        depth = Math.max(0, depth + (text[end] === '{' ? 1 : -1));
        continue;
      }
      if (display && text[end] === '\n' && /^\n(?: {0,3}> ?)*#{1,7}\s/.test(text.slice(end))) {
        // A heading-shaped TeX line is allowed in a properly delimited block.
        // Do not consume the next section's single-line display as its closer.
        const closing = text.indexOf('$$', end + 1);
        const closingStart = text.lastIndexOf('\n', closing - 1) + 1;
        const closingEnd = text.indexOf('\n', closing);
        if (!/^\s*(?:\n|$)/.test(text.slice(bodyFrom)) || closing < 0 ||
          !/^(?: {0,3}> ?)*[ \t]*$/.test(text.slice(closingStart, closing)) ||
          !/^[ \t]*(?:\^[\p{L}\p{N}-]+[ \t]*)?$/u.test(text.slice(closing + 2, closingEnd < 0 ? text.length : closingEnd))) break;
      }
      if (text[end] !== '$' || isEscaped(text, end)) continue;
      if (
        display
          ? text[end + 1] === '$'
          : text[end + 1] !== '$' && !/\d/.test(text[end + 1] ?? '') && !/\s/.test(text[end - 1] ?? '')
      ) {
        if (depth) {
          if (fallback < 0) fallback = end;
          if (display) end++;
          continue;
        }
        closed = true;
        break;
      }
    }
    if (!closed && fallback >= 0) {
      end = fallback;
      closed = true;
    }
    const to = closed ? end + width : end;
    const lineFrom = text.lastIndexOf('\n', from - 1) + 1;
    const standalone =
      display &&
      /^(?: {0,3}> ?)*\s*$/.test(text.slice(lineFrom, from)) &&
      /^\s*(?:\n|$)/.test(text.slice(bodyFrom)) &&
      text.slice(bodyFrom, end).includes('\n');
    add(standalone ? lineFrom : from, to, bodyFrom, end, display, closed, 'dollar', standalone, from);
    if (closed) closedAt = to;
    p = Math.max(to, bodyFrom);
  }
  result.sort((a, b) => a.from - b.from);
  configurations.set(key, result);
  return result;
}

export function formulaAt(regions: readonly MathRegion[], pos: number): MathRegion | undefined {
  let low = 0,
    high = regions.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (regions[mid].from <= pos) low = mid + 1;
    else high = mid;
  }
  const r = regions[low - 1];
  return r && pos >= r.bodyFrom && pos <= r.bodyTo ? r : undefined;
}
