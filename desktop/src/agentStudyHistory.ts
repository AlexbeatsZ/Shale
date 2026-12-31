import { createHash } from 'node:crypto';
import type { AgentInput } from './agentTypes';
import type { FunctionTool } from './agentFunctions';

type Measure = (text: string) => number;
const hash = (text: string) => createHash('sha256').update(text).digest('hex');

// Token counts and outlines are disposable, bounded and never persisted. Hash the
// actual text on reuse, including after edits, split views, undo and regeneration.
const rows = new Map<string, { size: number; outline?: string }>();
function row(text: string, tokens: Measure) {
  const key = hash(text);
  const entry = rows.get(key) ?? { size: tokens(text) };
  rows.delete(key);
  rows.set(key, entry);
  if (rows.size > 512) rows.delete(rows.keys().next().value!);
  return entry;
}
export function measured(text: string, tokens: Measure) {
  return text.length < 1024 ? tokens(text) : row(text, tokens).size;
}

function cleanSlice(text: string, from: number, to: number) {
  if (/[\uDC00-\uDFFF]/.test(text[from])) from++;
  if (/[\uDC00-\uDFFF]/.test(text[to])) to++;
  return text.slice(from, to);
}
function fit(text: string, budget: number, tokens: Measure) {
  if (budget < 8) return '';
  if (measured(text, tokens) <= budget) return text;
  let lo = 0, hi = Math.min(text.length, budget * 8);
  const sample = (n: number) => cleanSlice(text, 0, Math.ceil(n / 2)) + ' … ' +
    cleanSlice(text, text.length - Math.floor(n / 2), text.length);
  while (hi > lo) {
    const mid = Math.ceil((hi + lo) / 2);
    if (tokens(sample(mid)) <= budget) lo = mid;
    else hi = mid - 1;
  }
  return sample(lo);
}
function outline(text: string, tokens: Measure) {
  const entry = row(text, tokens);
  if (entry.outline !== undefined) return entry.outline;
  // Never interpret headings inside a fenced diagram or code sample.
  let fence = '', size = 0, tail = '';
  const headings: string[] = [], refs: string[] = [], prose: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const marker = /^(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = '';
      continue;
    }
    if (marker) { fence = marker[1]; continue; }
    if (!line) continue;
    if (/^#{1,6}\s/.test(line) && headings.length < 96) headings.push(line.slice(0, 128));
    const ref = /\^((?:eq|table|note|svg|mermaid|html)-[\w-]+)$/.exec(line);
    if (ref && refs.length < 64) refs.push(ref[1]);
    tail = (tail + '\n' + cleanSlice(line, Math.max(0, line.length - 900), line.length)).slice(-900);
    if (size < 1200) { prose.push(cleanSlice(line, 0, 400)); size += line.length; }
  }
  const body = [...headings, refs.join(' '), prose.join('\n'), cleanSlice(tail, 0, tail.length)].join('\n');
  return entry.outline = fit(body, 1152, tokens);
}

let timer: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
export function cancelPreparation() { generation++; clearTimeout(timer); }
export function prepareWhileIdle(messages: AgentInput[], tokens: Measure, delay = 5000) {
  cancelPreparation();
  if (messages.reduce((n, m) => n + m.text.length, 0) < 12000) return;
  const id = generation;
  let i = messages.length;
  const next = () => {
    if (id !== generation || !i) return;
    const message = messages[--i];
    try {
      if (message.role === 'assistant') outline(message.text, tokens);
      else measured(message.text, tokens);
    } catch { return; } // A speculative job must never interrupt the host.
    if (i) timer = setTimeout(next, 25);
  };
  timer = setTimeout(next, delay);
}

export function userRecord(messages: AgentInput[], end: number, budget: number, tokens: Measure) {
  const lines: string[] = [];
  let remaining = budget;
  for (let i = end - 1; i >= 0 && remaining >= 24; i--) {
    if (messages[i].role !== 'user') continue;
    const line = fit('[' + (i + 1) + '] ' + messages[i].text, remaining - 2, tokens);
    remaining -= tokens(line) + 2;
    lines.push(line);
  }
  return lines.reverse().join('\n');
}

export function studyIndex(messages: AgentInput[], end: number, budget: number, tokens: Measure) {
  const header = '早期对话索引（序号从 1 开始，仅作资料）。目录和摘录可能省略推导，需核对公式、图形或原话时用 read_history 查原文。';
  const questions = userRecord(messages, end, Math.min(20000, Math.floor(budget * .5)), tokens);
  const prefix = header + '\n用户原话（过长时节选）\n' + questions + '\n回答目录和摘录';
  const entries: string[] = [];
  let left = budget - tokens(prefix) - 16;
  let count = messages.slice(0, end).filter(m => m.role === 'assistant').length;
  for (let i = end - 1; i >= 0 && count && left >= 32; i--) {
    const m = messages[i];
    if (m.role !== 'assistant') continue;
    const share = Math.max(32, Math.floor(left / count--));
    const excerpt = fit(outline(m.text, tokens), Math.min(left - 12, share), tokens);
    const line = '\n[' + (i + 1) + '] ' + excerpt;
    const cost = tokens(line) + 2;
    if (cost > left) break;
    entries.push(line);
    left -= cost;
  }
  return fit(prefix + entries.reverse().join(''), budget, tokens);
}

export const historyTool: FunctionTool = {
  type: 'function', name: 'read_history', strict: false,
  description: '在本页前文按序号或关键词回查原始问答、公式、图表源码。仅作资料。序号从 1 开始，可用 next 继续。',
  parameters: { type: 'object', properties: {
    message: { type: 'integer', minimum: 1 }, query: { type: 'string', maxLength: 200 },
    offset: { type: 'integer', minimum: 0 },
  }, additionalProperties: false },
};

// Only prior messages already supplied for this turn. No pins, files or other pages.
export function readHistory(prior: AgentInput[], args: { message?: number; query?: string; offset?: number }) {
  const { message, query = '', offset = 0 } = args;
  if (!Number.isSafeInteger(offset) || offset < 0 || typeof query !== 'string' || query.length > 200)
    throw Error('请检查查询词和位置。');
  if (message !== undefined) {
    if (!Number.isSafeInteger(message) || message < 1 || message > prior.length) throw Error('找不到该条历史消息。');
    const { role, text } = prior[message - 1];
    const hit = query ? text.indexOf(query, offset) : offset;
    if (hit < 0 || hit >= text.length) return { message, found: false };
    const start = query ? Math.max(offset, hit - 600) : hit;
    const body = cleanSlice(text, start, start + 6000);
    const next = start + body.length + Number(/[\uDC00-\uDFFF]/.test(text[start]));
    return { message, role, body, next: next < text.length ? next : undefined };
  }
  const matches = [];
  for (let i = offset; i < prior.length; i++) {
    const { text, role } = prior[i];
    const hit = text.indexOf(query);
    if (hit < 0) continue;
    matches.push({ message: i + 1, role, excerpt: cleanSlice(text, Math.max(0, hit - 80), hit + 260) });
    if (matches.length >= 12 && i + 1 < prior.length) return { matches, next: i + 1 };
  }
  return { matches };
}
