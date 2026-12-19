import { extractMetadata, mathRegions } from '@shale/markdown-core';
import { writingModel } from './analysis';

const quote = /^((?: {0,3}>[ \t]?)+)/;
const marker = /^(?:[-*+]|\d+[.)])\s+/;
const ending = /(?<![.\\])[,.;:，。；：](?=\s*(?:\^[\w-]+)?\s*$)/u;
const sentence = (s: string) => /[,;:!?，。！？；：]|\s/.test(s.trim()) || (s.match(/\p{Script=Han}/gu)?.length ?? 0) >= 6;

function prose(text: string) {
  return text.replace(/…+|。{3}/g, '...').replace(/—+/g, '--')
    .replace(/(\*\*|==|__|(?<!\*)\*(?!\*))([^*\n]+?)\1([.!?]?)/g,
      (whole, mark, body, after) => {
        if (/^\s|\s$/.test(body)) return whole;
        if (/[,;:]$/.test(body)) return mark + body.slice(0, -1) + mark + body.slice(-1) + after;
        return after && sentence(body) ? mark + body + after + mark : whole;
      })
    .replace(/([\p{L}\p{N})])(\()/gu, '$1 $2').replace(/\)(?=[\p{L}\p{N}(])/gu, ') ')
    .replace(/(?<![\w'])'([^'\n]+)'(?!\w)|"([^"\n]+)"/g, (value, _a, _b, i, line) =>
      (i && /[\p{L}\p{N})]/u.test(line[i - 1]) ? ' ' : '') + value +
      (i + value.length < line.length && /[\p{L}\p{N}(]/u.test(line[i + value.length]) ? ' ' : ''))
    .replace(/[,;:!?]|(?<!\.)\.(?!\.)/g, (p, i, line) => {
      const next = line[i + 1], prev = line[i - 1];
      if (!next || (p === '!' && prev === '[') || /[\s.,;:!?)\]}|]/.test(next) || /^(?:\*+|==|__|["'])(?:$|[\s.,;:!?])/.test(line.slice(i + 1))) return p;
      if (prev === '\\' || (p === '!' && next === '[') || (p === ':' && /[:/]/.test(next)) ||
          (/\d/.test(prev) && /\d/.test(next) && /[.,:]/.test(p)) ||
          (p === '.' && /[\w-]/.test(prev) && /[\w-]/.test(next))) return p;
      return p + ' ';
    });
}

function cleanTex(body: string) {
  if (/(?<!\\)%|\\[vV]erb\b/.test(body)) return body;
  const lines = body.replace(/\\boxed\{([^{}\n]+)([,;:，；：])\}/g, '\\boxed{$1}$2')
    .replace(/\\boxed\{([^{}\n]+)\}([.!?。！？])/g, (whole, value, p) => sentence(value) ? '\\boxed{' + value + p + '}' : whole)
    .split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*(?:>\s*)*(?:\\end\{[a-z]+\*?\}\s*)*$/i.test(lines[i])) continue;
    lines[i] = lines[i].replace(/(?<![.\\])[,.;:，。；：](?=\s*(?:\\end\{[a-z]+\*?\}\s*)*$)/iu, '');
    break;
  }
  return lines.join('\n');
}

// Work on the host's parsed ranges. A fenced block or display formula takes
// one logical line here, so inner markers and blank lines are never prose.
export function noteTypography(text: string) {
  const model = writingModel(text);
  const offset = model.frontmatter?.to ?? 0;
  const spans: {from: number; to: number; block?: boolean; value?: string}[] = [
    ...model.nodes.filter(n => /^(FencedCode|CodeBlock|InlineCode|Link|Image|Autolink|HTMLTag|LinkReference)$/.test(n.name))
      .map(n => ({ from: n.from, to: n.to, block: n.name === 'FencedCode' || n.name === 'CodeBlock' })),
    ...model.htmlBlocks.map(n => ({ ...n, block: true })),
    ...extractMetadata(model).linkOccurrences,
  ];
  for (const r of mathRegions(model)) {
    if (r.kind !== 'dollar') continue;
    const display = r.display && r.closed;
    const body = text.slice(r.bodyFrom, r.bodyTo);
    spans.push({ from: r.openFrom, to: r.to, block: display,
      value: display ? text.slice(r.openFrom, r.bodyFrom) + cleanTex(body) + text.slice(r.bodyTo, r.to) : undefined });
  }
  for (const match of text.matchAll(/(?:https?:\/\/|mailto:)[^\s<>，。]+|\\[\p{P}\p{S}]|\[![^\]\n]+\][+-]?|\[\^[^\]\n]+\]|\b\d{1,2}:\d{2}(?::\d{2})?/gmu))
    spans.push({ from: match.index, to: match.index + match[0].length });
  let key = '\uE000';
  while (text.includes(key)) key += '\uE000';
  const values = new Map<string, string>();
  let at = offset, source = '';
  for (const span of spans.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (span.from < at) continue;
    const token = key + (span.block ? 'B' : 'I') + values.size + '\uE001';
    const prefix = span.block ? text.slice(text.lastIndexOf('\n', span.from - 1) + 1, span.from) : '';
    const depth = prefix.match(quote)?.[0].match(/>/g)?.length ?? 0;
    let value = span.value ?? text.slice(span.from, span.to);
    if (span.block && depth) {
      const continuation = new RegExp('\\n(?: {0,3}>[ \\t]?){' + depth + '}', 'g');
      value = value.replace(continuation, '\n' + '> '.repeat(depth));
    }
    values.set(token, value);
    source += text.slice(at, span.from) + token;
    at = span.to;
  }
  source += text.slice(at);
  const output: string[] = [];
  const rows = source.split('\n');
  const tableRows = new Set<number>();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i].replace(quote, '').trim();
    if (!row.includes('|') || !/^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?$/.test(row)) continue;
    tableRows.add(i - 1);
    while (i < rows.length && rows[i].includes('|')) tableRows.add(i++);
  }
  let prior = '', level = 0;
  for (const [index, line] of rows.entries()) {
    const prefix = line.match(quote)?.[0] ?? '';
    const depth = prefix.match(/>/g)?.length ?? 0;
    let body = line.slice(prefix.length);
    const trimmed = body.trim();
    const kind = !trimmed ? '' : trimmed.startsWith(key + 'B') ? 'block' : /^#{1,7}\s/.test(trimmed) ? 'heading'
      : marker.test(trimmed) ? 'list' : tableRows.has(index) || /^\|.*\|$/.test(trimmed) ? 'table' : 'text';
    const continuation = prior === 'list' && /^\s+/.test(body) && kind === 'text';
    if (prior && kind && !continuation && !/^\^[\w-]+$/.test(trimmed) &&
        (depth !== level || kind !== prior || kind === 'block' || kind === 'heading'))
      output.push('> '.repeat(Math.min(level, depth)));
    if (kind === 'table') body = body.split(/(?<!\\)\|/).map(cell =>
      /^\s*:?-+:?\s*$/.test(cell) ? cell : prose(cell).replace(ending, '')).join('|');
    else if (kind === 'block' || kind === 'list') body = prose(body).replace(ending, '');
    else if (kind) body = prose(body);
    output.push('> '.repeat(depth) + body);
    if (!/^\^[\w-]+$/.test(trimmed)) prior = continuation ? 'list' : kind;
    level = depth;
  }
  return text.slice(0, offset) + output.join('\n').replace(new RegExp(key + '[BI]\\d+\uE001', 'g'), token => values.get(token)!);
}
