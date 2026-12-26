import { extractMetadata, mathRegions } from '@shale/markdown-core';
import { writingModel } from './analysis';

const quote = /^((?: {0,3}>[ \t]?)+)/;
const marker = /^(?:[-*+]|\d+[.)])\s+/;
const ending = /(?<![.\\])[,.;:，。；：](?=\s*(?:\^[\w-]+)?\s*$)/u;
const sentence = (s: string) => /[,;:!?，。！？；：]|\s/.test(s.trim()) || (s.match(/\p{Script=Han}/gu)?.length ?? 0) >= 6;

// A trailing stop may itself prevent Markdown from recognizing the closing
// delimiter before adjacent prose. Read the masked prose, inside out, so a
// shared tail passes through all closing marks in a single formatting pass.
function moveStylePunctuation(text: string) {
  if (!/[,.;:!?，。；：！？、…](?:\*|_|==)/u.test(text)) return text;
  const stack: { mark: string; start: number }[] = [];
  let out = '', at = 0;
  for (const token of text.matchAll(/\*+|_+|={2,}/g)) {
    const run = token[0], i = token.index, end = i + run.length;
    out += text.slice(at, i);
    at = end;
    if (run.length > 3 || (run[0] === '=' && run.length !== 2) ||
        (run[0] === '_' && /\w/.test(text[i - 1] ?? '') && /\w/.test(text[end] ?? ''))) {
      out += run;
      continue;
    }
    let rest = run;
    while (rest && stack.length && i && !/\s/.test(text[i - 1])) {
      const { mark, start } = stack[stack.length - 1];
      if (!rest.startsWith(mark)) break;
      stack.pop();
      let cut = out.length;
      while (cut > start && /[,.;:!?，。；：！？、…]/u.test(out[cut - 1])) cut--;
      const tail = out.slice(cut);
      const before = tail ? out.slice(0, cut).trimEnd() : out;
      out = before.length > start ? before + mark + tail : out + mark;
      rest = rest.slice(mark.length);
    }
    if (rest && end < text.length && !/\s/.test(text[end])) {
      // Triple delimiters open an outer single and an inner double.
      if (rest.length === 3) {
        out += rest[0];
        stack.push({ mark: rest[0], start: out.length });
        rest = rest.slice(1);
      }
      stack.push({ mark: rest, start: out.length + rest.length });
    }
    out += rest;
  }
  return out + text.slice(at);
}

function prose(text: string) {
  return moveStylePunctuation(text.replace(/…+|。{3}/g, '...').replace(/—+/g, '--'))
    .replace(/([\p{L}\p{N})])(\()/gu, '$1 $2').replace(/\)(?=[\p{L}\p{N}(])/gu, ') ')
    .replace(/(?<![\w'])'([^'\n]+)'(?!\w)|"([^"\n]+)"/g, (value, _a, _b, i, line) =>
      (i && /[\p{L}\p{N})]/u.test(line[i - 1]) ? ' ' : '') + value +
      (i + value.length < line.length && /[\p{L}\p{N}(]/u.test(line[i + value.length]) ? ' ' : ''))
    .replace(/[,;:!?]|(?<!\.)\.(?!\.)/g, (p, i, line) => {
      const next = line[i + 1], prev = line[i - 1];
      if (!next || (p === '!' && prev === '[') || /[\s.,;:!?)\]}|]/.test(next) || /^(?:\*+|==|_+|["'])(?:$|[\s.,;:!?])/.test(line.slice(i + 1))) return p;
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
    lines[i] = lines[i].replace(/(?<![.\\])(?<!\\(?:left|right|middle|[bB]ig{1,2}[lr]?))[,.;:，。；：](?=\s*(?:\\end\{[a-z]+\*?\}\s*)*$)/iu, '');
    break;
  }
  return lines.join('\n');
}

// Work on the host's parsed ranges. A fenced block or display formula takes
// one logical line here, so inner markers and blank lines are never prose.
export function noteTypography(text: string) {
  const model = writingModel(text);
  const offset = model.frontmatter?.to ?? 0;
  const spans: {from: number; to: number; block?: boolean; explicit?: boolean; image?: boolean; value?: string}[] = [
    ...extractMetadata(model).linkOccurrences.map(link => ({
      from: link.from, to: link.to, explicit: link.embed && link.kind === 'wiki', image: link.embed,
    })),
    ...model.nodes.filter(n => /^(FencedCode|CodeBlock|InlineCode|Link|Image|Autolink|HTMLTag|LinkReference)$/.test(n.name))
      .map(n => ({ from: n.from, to: n.to, block: n.name === 'FencedCode' || n.name === 'CodeBlock' })),
    ...model.htmlBlocks.map(n => ({ ...n, block: true })),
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
  // Track newlines inside actual list items before masking multi-line
  // formulas and fences. Their internal newlines don't create output rows.
  const items = model.nodes.filter(n => n.name === 'ListItem');
  const continuations = new Set<number>();
  let item = 0, row = 0;
  const appendPlain = (end: number) => {
    const plain = text.slice(at, end);
    for (const match of plain.matchAll(/\n/g)) {
      const pos = at + match.index;
      while (item < items.length && items[item].to <= pos) item++;
      row++;
      if (item < items.length && items[item].from <= pos) continuations.add(row);
    }
    source += plain;
  };
  for (const span of spans.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (span.from < at) continue;
    const token = key + (span.block ? 'B' : span.explicit ? 'E' : span.image ? 'M' : 'I') + values.size + '\uE001';
    const prefix = span.block ? text.slice(text.lastIndexOf('\n', span.from - 1) + 1, span.from) : '';
    const depth = prefix.match(quote)?.[0].match(/>/g)?.length ?? 0;
    let value = span.value ?? text.slice(span.from, span.to);
    if (span.block && depth) {
      const continuation = new RegExp('\\n(?: {0,3}>[ \\t]?){' + depth + '}', 'g');
      value = value.replace(continuation, '\n' + '> '.repeat(depth));
    }
    values.set(token, value);
    appendPlain(span.from);
    source += token;
    at = span.to;
  }
  appendPlain(text.length);
  const output: string[] = [];
  const rows = source.split('\n');
  const tableRows = new Set<number>();
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i].replace(quote, '').trim();
    if (!row.includes('|') || !/^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?$/.test(row)) continue;
    tableRows.add(i - 1);
    while (i < rows.length && rows[i].includes('|')) tableRows.add(i++);
  }
  // Adjacent transclusions stay on the same line, including image rows.
  // Keep a trailing anchor attached. Never split table cells or list syntax.
  const explicit = new RegExp(key + '[EM]\\d+\uE001(?:[ \\t]*' + key + '[EM]\\d+\uE001)*(?:[ \\t]+\\^[\\p{L}\\p{N}_-]+(?=[ \\t]*$))?', 'gu');
  const anchor = /^\^[\p{L}\p{N}_-]+$/u;
  const lines = rows.flatMap((line, index) => {
    const prefix = line.match(quote)?.[0] ?? '', body = line.slice(prefix.length);
    const table = tableRows.has(index) || /^\|.*\|$/.test(body.trim());
    const continuation = continuations.has(index);
    if (continuation || table || !body.includes(key + 'E') || marker.test(body.trim()) || /^#{1,7}\s/.test(body.trim()))
      return [{ line, table, group: false, continuation }];
    const parts: string[] = [];
    let start = 0;
    for (const match of body.matchAll(explicit)) {
      if (!match[0].includes(key + 'E')) continue;
      const before = body.slice(start, match.index).trimEnd();
      if (before.trim()) parts.push(before);
      parts.push(match[0]);
      start = match.index + match[0].length;
    }
    if (body.slice(start).trim()) parts.push(body.slice(start).trimStart());
    return parts.map(part => ({ line: prefix + part, table: false, continuation, group: part.includes(key + 'E') }));
  });
  let prior = '', level = 0;
  for (const { line, table, group, continuation } of lines) {
    const prefix = line.match(quote)?.[0] ?? '';
    const depth = prefix.match(/>/g)?.length ?? 0;
    let body = line.slice(prefix.length);
    const trimmed = body.trim();
    const kind = !trimmed ? '' : group || trimmed.startsWith(key + 'B') ? 'block' : /^#{1,7}\s/.test(trimmed) ? 'heading'
      : marker.test(trimmed) ? 'list' : table ? 'table' : 'text';
    if (prior && kind && !continuation && !anchor.test(trimmed) &&
        (depth !== level || kind !== prior || kind === 'block' || kind === 'heading'))
      output.push('> '.repeat(Math.min(level, depth)));
    if (kind === 'table') body = body.split(/(?<!\\)\|/).map(cell =>
      /^\s*:?-+:?\s*$/.test(cell) ? cell : prose(cell).replace(ending, '')).join('|');
    else if (kind === 'block' || kind === 'list') body = prose(body).replace(ending, '');
    else if (kind) body = prose(body);
    output.push((continuation ? prefix : '> '.repeat(depth)) + body);
    if (!anchor.test(trimmed)) prior = continuation && kind ? 'list' : kind;
    level = depth;
  }
  return text.slice(0, offset) + output.join('\n').replace(new RegExp(key + '[BEMI]\\d+\uE001', 'g'), token => values.get(token)!);
}
