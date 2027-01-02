import { isSeq } from 'yaml';
import { taskPaths, taskLink } from './agentTasks.js';
import { blockContainers } from './blocks.js';
import { contentTargets } from './contentTargets.js';
import { isEscaped, mathRegions } from './math.js';
import { parseYamlSource } from './properties.js';
import { analyzeMarkdown, markdownComments, type MarkdownModel } from './syntax.js';
import { changesBetween, SourceDocument, type SourceChange } from './source.js';

export const agentPinLimit = 60000;
type Point = { line: number; ch: number };
export interface AgentPin {
  path: string;
  label: string;
  selection: boolean;
  text: string;
  version: number;
  agentId?: string;
  kind?: 'board';
  ranges?: { from: Point; to: Point; length: number }[];
}

export interface AgentMessage {
  state?: string;
  tail?: string;
  pins?: AgentPin[];
  id: string;
  role: 'user' | 'assistant';
  model?: string;
  modelId?: string;
  effort?: string;
  verbosity?: string;
  createdAt?: string;
  account?: string;
  topP?: number;
  inputTokens?: number;
  cachedTokens?: number;
  cacheReportedInput?: number;
  outputTokens?: number;
  usedTokens?: number;
  contextWindow?: number;
  usageEstimated?: boolean;
  durationMs?: number;
  toolCalls?: number;
  continuations?: number;
  usageIncomplete?: boolean;
  usageReports?: number;
  text: string;
  from: number;
}
export interface AgentPage { tasks?: string[]; id: string; messages: AgentMessage[]; effort?: string; error?: string }
export interface AgentMessageOptions {
  state?: string; tail?: string; pins?: AgentPin[]; modelId?: string; effort?: string; verbosity?: string; createdAt?: string; account?: string;
  topP?: string; inputTokens?: string; cachedTokens?: string; cacheReportedInput?: string; outputTokens?: string; usedTokens?: string; contextWindow?: string;
  usageEstimated?: string; durationMs?: string; toolCalls?: string; continuations?: string; usageIncomplete?: string; usageReports?: string;
}
const effortPattern = /^[\w-]{0,32}$/;
const optionKeys = ['modelId', 'effort', 'verbosity', 'state', 'tail', 'createdAt', 'account',
  'topP', 'inputTokens', 'cachedTokens', 'cacheReportedInput', 'outputTokens', 'usedTokens', 'contextWindow', 'usageEstimated', 'durationMs', 'toolCalls', 'continuations', 'usageIncomplete', 'usageReports'] as const;
function messageOptions(options?: AgentMessageOptions) {
  const fields: string[] = [];
  for (const key of optionKeys) {
    const value = options?.[key];
    if (value === undefined || value.length > (key === 'account' ? 16384 : key === 'modelId' ? 250 : 128) || /[\r\n]/.test(value)) continue;
    const encoded = encodeURIComponent(value).replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16));
    fields.push(key + '=' + encoded);
  }
  return '{' + fields.join(';') + '}';
}
export function readAgentMessageOptions(raw?: string): AgentMessageOptions {
  const result: AgentMessageOptions = {};
  if (raw) for (const pair of raw.split(';')) {
    const [key, value] = pair.split('=');
    const field = optionKeys.find(k => k === key);
    if (!field || value === undefined) continue;
    try { result[field] = decodeURIComponent(value); } catch { /* Ignore a malformed optional field in edited Markdown. */ }
  }
  return result;
}
export function newAgentPage(effort?: string, tasks: string[] = []) {
  const id = crypto.randomUUID();
  const value = effort !== undefined && effortPattern.test(effort) ? effort : undefined;
  return ['---', 'shale-page: agent', 'agent-format: 3', 'agent-id: ' + id,
    ...(tasks.length ? ['agent-tasks:', ...tasks.map(file => '  - ' + JSON.stringify(taskLink(file)))] : []),
    ...(value !== undefined ? ['agent-default-effort: ' + (value || '""')] : []), '---', ''].join('\n');
}
export function setAgentEffort(model: MarkdownModel, effort: string): SourceChange[] {
  if (!Number.isSafeInteger(model.frontmatter?.from) || !Number.isSafeInteger(model.frontmatter?.to)) throw Error('不是学习对话文档。');
  if (!effortPattern.test(effort)) throw Error('推理强度无效。');
  const yaml = model.text.slice(model.frontmatter!.from + 4, model.frontmatter!.to).replace(/\n---[ \t]*\n?$/, '');
  const doc = parseYamlSource(yaml, true);
  if (doc.errors.length) throw Error('对话属性格式错误。');
  doc.set('agent-default-effort', effort);
  const next = doc.toString().replace(/\n?$/, '\n');
  return changesBetween(model.text, model.text.slice(0, model.frontmatter!.from + 4) + next + '---\n' + model.text.slice(model.frontmatter!.to));
}
// Keep arbitrary excerpts (including message headers, HTML and embeds) inert.
// Bind the trailer to its question so quoted examples cannot become attachments.
function pinTrailer(id: string, pins?: AgentPin[]) {
  if (!pins?.length) return '';
  const bytes = new TextEncoder().encode(JSON.stringify(pins));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return '\n\n<!--shale-pins:' + id + ' ' + btoa(binary) + '-->';
}

// /dive validates the entire source first. Its new question must not
// recursively carry the previous questions' encoded attachments.
export function withoutAgentPinTrailers(text: string) {
  return text.replace(/\n\n<!--shale-pins:msg-u-[a-f0-9]{32} [A-Za-z0-9+/=]+-->/g, '');
}

function validPoint(p: Point) {
  return p && Number.isSafeInteger(p.line) && p.line > 0 && Number.isSafeInteger(p.ch) && p.ch >= 0;
}
function validPin(pin: AgentPin) {
  if (!pin || typeof pin.path !== 'string' || !pin.path || typeof pin.label !== 'string' ||
      typeof pin.selection !== 'boolean' || !Number.isSafeInteger(pin.version) ||
      (pin.agentId !== undefined && typeof pin.agentId !== 'string') ||
      (pin.kind !== undefined && pin.kind !== 'board') ||
      typeof pin.text !== 'string' || !pin.text.trim() || (pin.kind !== 'board' && pin.text.length > agentPinLimit)) return false;
  if (pin.ranges === undefined) return true;
  if (!pin.selection || !Array.isArray(pin.ranges) || !pin.ranges.length) return false;
  let offset = 0;
  for (const range of pin.ranges) {
    if (!range || !validPoint(range.from) || !validPoint(range.to) ||
        !Number.isSafeInteger(range.length) || range.length <= 0) return false;
    if (offset && pin.text.slice(offset, offset + 2) !== '\n\n') return false;
    offset += range.length + (offset ? 2 : 0);
  }
  return offset === pin.text.length;
}

function readQuestion(message: AgentMessage) {
  const marker = '\n\n<!--shale-pins:' + message.id + ' ';
  const at = message.text.lastIndexOf(marker);
  if (at < 0) return true;
  try {
    if (!message.text.endsWith('-->') || !message.text.slice(0, at).trim()) return false;
    const bytes = Uint8Array.from(atob(message.text.slice(at + marker.length, -3)), ch => ch.charCodeAt(0));
    const pins = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!Array.isArray(pins) || !pins.length || !pins.every(validPin)) return false;
    message.pins = pins;
    message.text = message.text.slice(0, at);
    return true;
  } catch { return false; }
}

// An explicit pin change before retry replaces only the unanswered question's trailer.
export function updateAgentPins(model: MarkdownModel, pins: AgentPin[]): SourceChange | undefined {
  const messages = agentPage(model)?.messages;
  const last = messages?.at(messages.at(-1)?.state === 'streaming' ? -2 : -1);
  if (last?.role !== 'user' || !pins.every(validPin)) throw Error('请检查末条问题与引用。');
  const from = last.from + last.text.length;
  const to = contentTargets(model).targets.find(target => target.id === last.id)!.to;
  const insert = pinTrailer(last.id, pins);
  if (model.text.slice(from, to) !== insert) return { from, to, insert };
}

const pages = new WeakMap<MarkdownModel, AgentPage | null>();
export function agentPage(model: MarkdownModel): AgentPage | null {
  if (!model.frontmatter) return null;
  if (pages.has(model)) return pages.get(model)!;
  const result = readPage(model);
  pages.set(model, result);
  return result;
}
function readPage(model: MarkdownModel): AgentPage | null {
  const yaml = model.text.slice(4, model.frontmatter!.to).replace(/\n---[ \t]*\n?$/, '');
  if (!yaml.includes('shale-page')) return null;
  const doc = parseYamlSource(yaml);
  if (doc.get('shale-page') !== 'agent') return null;
  const id = doc.get('agent-id');
  if (doc.errors.length || doc.get('agent-format') !== 3 || typeof id !== 'string' || !/^[\da-f-]{36}$/i.test(id))
    return { id: '', messages: [], error: '请检查对话的文档属性和格式版本。' };
  const defaultEffort = doc.get('agent-default-effort');
  const result = contentTargets(model);
  if (result.issues.some(issue => issue.id.startsWith('msg-')))
    return { id, messages: [], error: '消息标识、角色或正文有误，请在源码模式中修复。' };
  const messages: AgentMessage[] = result.targets.filter(t => t.kind === 'message').map(t => {
    const options = readAgentMessageOptions(t.messageOptions);
    const { topP, inputTokens, cachedTokens, cacheReportedInput, outputTokens, usedTokens, contextWindow, usageEstimated, durationMs, toolCalls, continuations, usageIncomplete, usageReports, ...metadata } = options;
    const probability = topP && /^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(topP) ? Number(topP) : undefined;
    const integer = (value?: string) => value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
    return {
      ...(t.id.startsWith('msg-a-') && t.messageAuthor !== '助手' ? { model: t.messageAuthor } : {}),
      ...metadata,
      ...(probability !== undefined && probability <= 1 ? { topP: probability } : {}),
      ...(integer(inputTokens) !== undefined ? { inputTokens: integer(inputTokens) } : {}),
      ...(integer(cachedTokens) !== undefined ? { cachedTokens: integer(cachedTokens) } : {}),
      ...(integer(cacheReportedInput) !== undefined ? { cacheReportedInput: integer(cacheReportedInput) } : {}),
      ...(integer(outputTokens) !== undefined ? { outputTokens: integer(outputTokens) } : {}),
      ...(integer(usedTokens) !== undefined ? { usedTokens: integer(usedTokens) } : {}),
      ...(integer(contextWindow) !== undefined ? { contextWindow: integer(contextWindow) } : {}),
      ...(integer(durationMs) !== undefined ? { durationMs: integer(durationMs) } : {}),
      ...(integer(continuations) !== undefined ? { continuations: integer(continuations) } : {}),
      ...(integer(usageReports) !== undefined ? { usageReports: integer(usageReports) } : {}),
      ...(usageIncomplete === 'true' ? { usageIncomplete: true } : {}),
      ...(integer(toolCalls) !== undefined ? { toolCalls: integer(toolCalls) } : {}),
      ...(usageEstimated === 'true' ? { usageEstimated: true } : usageEstimated === 'false' ? { usageEstimated: false } : {}),
      id: t.id, role: t.id.startsWith('msg-u-') ? 'user' : 'assistant', from: t.from, text: model.text.slice(t.from, t.to),
    };
  });
  if (messages.some(message => message.role === 'user' && !readQuestion(message)))
    return { id, messages: [], error: '问题引用损坏，请在源码模式中检查。' };
  const links = doc.get('agent-tasks');
  const tasks = taskPaths(isSeq(links) ? links.items.map(item => String(item)) : []);
  return { id, messages, ...(tasks.length ? { tasks } : {}), ...(typeof defaultEffort === 'string' && effortPattern.test(defaultEffort) ? { effort: defaultEffort } : {}) };
}

// A live answer has no document header. Keep the source unchanged while it is
// being streamed. Message-boundary validation is handled when the answer is
// appended to the page.
export function streamingAnswer(input: string) {
  return input;
}

// Local files are passive content. Remote sources and relative Vault embeds
// still go through the citation and active-content checks below. A page
// fragment belongs to the file reference and must not make a local PDF unsafe.
function localFileReference(target: string) {
  const value = target.trim().split('#', 1)[0];
  if (!value || /^[/\\]{2}/.test(value) || /^(?:https?|mailto|data|javascript):/i.test(value)) return false;
  return /^(?:file:|sandbox:|~[/\\]|[/\\](?![/\\])|[a-z]:[/\\])/i.test(value)
    || /^\.shale-agent\/(?:outputs|work\.tmp)\/[\da-f-]{36}\//i.test(value);
}


// Answer content is stored verbatim. Renderers decide how to isolate active
// content or tolerate malformed TeX, and message saving validates the next
// header separately.
export function safeAnswer(body: string) {
  return body;
}
// Only pair actual TeX environments. An ambiguous stack still gets the
// outer delimiter, but we never guess the missing terms of an equation.
function endEnvironments(tex: string) {
  const stack: string[] = [];
  for (const token of tex.matchAll(/\\[%\\]|%[^\n]*|\\(begin|end)\s*\{([a-zA-Z]+\*?)\}/g)) {
    if (isEscaped(tex, token.index) || !token[1]) continue;
    if (token[1] === 'begin') stack.push(token[2]);
    else if (stack.pop() !== token[2]) return '';
  }
  return stack.reverse().map(name => '\n\\end{' + name + '}').join('');
}

// A bare \[ has no math region until a later \] appears. Probe in isolation
// so a future reply cannot complete the pair across intervening messages.
function unfinishedTex(text: string) {
  for (const [open, close, kind] of [['\\[', '\n\\]', 'bracket'], ['\\(', '\\)', 'paren']] as const) {
    const at = text.lastIndexOf(open), end = text.lastIndexOf(close.trim());
    if (at < 0 || (end > at && !isEscaped(text, end))) continue;
    const probe = analyzeMarkdown(text + close);
    const region = mathRegions(probe).find(r => r.to === probe.text.length && r.delimiter === kind);
    if (region) return endEnvironments(region.tex) + close;
  }
  return '';
}

function closeUnclosedMarkdown(input: string) {
  let text = input;
  for (let pass = 0; pass < 3; pass++) {
    const model = analyzeMarkdown(text);
    const openCode = blockContainers(model)
      .filter(block => block.kind === 'code' && !block.closed && block.to === text.length)
      .at(-1);
    if (openCode) {
      const firstEnd = text.indexOf('\n', openCode.from);
      const firstLine = text.slice(openCode.from, firstEnd < 0 ? text.length : firstEnd);
      const quotePrefix = firstLine.match(/^(?:[ \t]*>[ \t]?)*[ \t]*/)?.[0] ?? '';
      const afterQuote = firstLine.slice(quotePrefix.length);
      const listPrefix = afterQuote.match(/^(?:[-*+]|\d+[.)])[ \t]+/)?.[0] ?? '';
      const fence = afterQuote.slice(listPrefix.length).match(/^(`{3,}|~{3,})/)?.[1];
      if (fence) {
        const closePrefix = quotePrefix + (listPrefix ? ' '.repeat(listPrefix.length) : '');
        text += '\n' + closePrefix + fence;
        continue;
      }
    }
    const tex = unfinishedTex(text);
    if (tex) { text += tex; continue; }
    const openMath = mathRegions(model)
      .filter(region => !region.closed && region.kind === 'dollar' && region.display && region.to === text.length)
      .at(-1);
    if (openMath) {
      text += endEnvironments(openMath.tex) + '\n$$';
      continue;
    }
    const openHtml = [...model.htmlBlocks, ...markdownComments(model)]
      .filter(span => span.to === text.length)
      .sort((a, b) => a.from - b.from)
      .at(-1);
    if (openHtml) {
      const snippet = text.slice(openHtml.from).replace(/^(?:[ \t]*>[ \t]?)*[ \t]*/, '');
      if (snippet.startsWith('<!--') && !snippet.includes('-->')) { text += '\n-->'; continue; }
      if (snippet.startsWith('<?') && !snippet.includes('?>')) { text += '\n?>'; continue; }
      if (snippet.startsWith('<![CDATA[') && !snippet.includes(']]>')) { text += '\n]]>'; continue; }
      const tag = snippet.match(/^<(script|style|pre|textarea)(?=[\s>]|$)/i)?.[1]?.toLowerCase();
      if (tag && !new RegExp(`</${tag}\\s*>`, 'i').test(snippet)) { text += `\n</${tag}>`; continue; }
    }
    break;
  }
  return text;
}
// Check the repaired document as a whole before publishing any edit. A
// continuation replaces its own provisional tail, so leave that one intact.
export function repairAgentBoundaries(model: MarkdownModel, continuingId?: string) {
  const page = agentPage(model);
  if (!page || page.error) throw Error(page?.error || '无法读取对话。');
  const changes: SourceChange[] = [];
  const texts = page.messages.map(message => {
    const { id, text, from } = message;
    if (id === continuingId || (message.tail && !message.tail.startsWith('n')) ||
        !/\\[\[(]|\$\$|\x60{3}|~{3}|<(?:!|\?|script|style|pre|textarea)/i.test(text)) return text;
    const closed = closeUnclosedMarkdown(text);
    if (closed !== text) changes.push({ from: from + text.length, to: from + text.length, insert: closed.slice(text.length) });
    return closed;
  });
  if (!changes.length) return { model, changes };
  const source = new SourceDocument(model.text);
  source.apply(changes);
  const repaired = analyzeMarkdown(source.text);
  const next = agentPage(repaired);
  if (!next || next.error || next.id !== page.id || next.messages.length !== texts.length ||
      page.messages.some(({ id, role, pins }, i) => {
        const current = next.messages[i];
        return current.id !== id || current.role !== role || current.text !== texts[i] ||
          JSON.stringify(current.pins) !== JSON.stringify(pins);
      })) throw Error('自动补齐后无法完整读回历史消息或引用，已保留原文。');
  return { model: repaired, changes };
}

function literalAnswer(body: string, language = 'text') {
  let width = 3;
  for (const run of body.matchAll(/\x60+/g)) width = Math.max(width, run[0].length + 1);
  const fence = '\x60'.repeat(width);
  return [fence + language, body, fence].join('\n');
}
// Older writers wrapped either the entire reply or its suffix starting at
// a picture. Mask only those exact wrappers, keeping source offsets for pins,
// selections and navigation. Never change the stored file or a resumable tail.
export function answerReadingText(message: AgentMessage): string {
  const { text } = message;
  if (message.role !== 'assistant' || message.state || !text.includes('![') || !text.includes('\x60\x60\x60text')) return text;
  const last = blockContainers(analyzeMarkdown(text)).at(-1);
  if (!last || last.kind !== 'code' || !last.closed || last.language !== 'text' ||
      last.to !== text.length || !last.body.includes('![') ||
      text.slice(last.from) !== literalAnswer(last.body)) return text;
  const hasLocalEmbed = /!\[[^\]\n]*\]\(([^<>\n\[\]]+?)\)|!\[\[([^\[\]\n<>!]+)\]\]/g;
  if (![...last.body.matchAll(hasLocalEmbed)].some(match => localFileReference(match[1] ?? match[2] ?? ''))) return text;
  if (last.from && !/^\n+!\[/.test(last.body)) return text;
  if (!last.from && !/^#{1,6}\s|^[-*] |^\d+[.)] |\*\*[^\n]+\*\*/m.test(last.body)) return text;
  const content = text.slice(0, last.from) + ' '.repeat(last.bodyFrom - last.from - 1) + '\n' +
    last.body + '\n' + ' '.repeat(last.to - last.bodyFrom - last.body.length - 1);
  return safeAnswer(content) === content ? content : text;
}

// Keep unfinished markup inert without turning earlier figures into literal text.
// The tail is the original suffix inside a variable-width text fence. Its length
// makes the wrapping reversible even after an interruption in the middle of TeX.
export function resumeAnswer(message: AgentMessage) {
  if (message.state !== 'streaming' || !message.tail) return message.text;
  if (/^n\d{1,6}$/.test(message.tail)) return message.text + '\n'.repeat(Number(message.tail.slice(1)));
  // Discard only a reproducible, automatically added suffix. If the
  // author edited it, continue from the edited source without losing text.
  const closure = /^c(\d+)-(\d{1,6})$/.exec(message.tail);
  if (closure) {
    const head = message.text.slice(0, -Number(closure[1]));
    return head && closeUnclosedMarkdown(head) === message.text
      ? head + '\n'.repeat(Number(closure[2])) : message.text;
  }
  const size = Number(message.tail);
  const end = message.text.lastIndexOf('\n');
  const fence = message.text.slice(end + 1);
  const start = end - size;
  const marker = fence + 'text\n';
  const prefix = message.text.slice(0, start - marker.length);
  if (!Number.isSafeInteger(size) || size < 1 || !/^\x60{3,}$/.test(fence) ||
      start < marker.length || message.text.slice(start - marker.length, start) !== marker ||
      (prefix && !prefix.endsWith('\n\n'))) throw Error('回答末尾已变化，请检查源码。');
  return prefix.slice(0, -2) + message.text.slice(start, end);
}

export function answerParts(input: string, pending: boolean) {
  const raw = input.replace(/\r\n?/g, '\n').replace(/^\n+/, '');
  // A name can arrive one character at a time. Never publish a truncated ID.
  const suffix = pending ? /(?:^|\s)\^[\p{L}\p{N}_-]*$/u.exec(raw) : null;
  const end = suffix ? suffix.index : raw.length;
  const text = raw.slice(0, end).replace(/\n+$/, '');
  return { body: text, rest: raw.slice(text.length) };
}

export function writeAgentAnswer(model: MarkdownModel, id: string, body: string, rest: string,
    name: string, options: AgentMessageOptions, pending: boolean) {
  const last = agentPage(model)?.messages.at(-1);
  const replace = last?.id === id;
  if (replace ? last.state !== 'streaming' : last?.role !== 'user') throw Error('回答位置已变化。');
  const header = replace ? model.text.lastIndexOf('\n@', last.from - 1) + 1 : model.text.length;
  const base = replace ? analyzeMarkdown(model.text.slice(0, header - 1)) : model;
  const from = base.text.length;
  const raw = body + rest;
  if (!pending) {
    const metadata = { ...options, state: undefined, tail: undefined };
    const change = appendAgentMessage(base, 'assistant', raw, name, metadata, id);
    return { from, to: model.text.length, insert: change.insert };
  }
  const attempt = (head: string, tail: string, lines = 0) => {
    const text = head + (tail ? (head ? '\n\n' : '') + literalAnswer(tail) : '');
    const metadata = { ...options, state: 'streaming',
      tail: tail ? String(tail.length) : lines ? 'n' + lines : undefined };
    const change = appendAgentMessage(base, 'assistant', text, name, metadata, id);
    if (!change.insert.endsWith('\n\n' + text + '\n')) return;
    return { from, to: model.text.length, insert: change.insert };
  };
  // Preserve exact line breaks for continuation without showing an empty code block.
  const plain = body && rest.length < 1_000_000 && !/[^\n]/.test(rest);
  if (plain && /\\[\[(]|\$\$/.test(body)) {
    const closed = closeUnclosedMarkdown(body);
    if (closed !== body && /(?:\\\]|\\\)|\$\$)$/.test(closed)) {
      const metadata = { ...options, state: 'streaming', tail: 'c' + (closed.length - body.length) + '-' + rest.length };
      const change = appendAgentMessage(base, 'assistant', closed, name, metadata, id);
      if (change.insert.endsWith('\n\n' + closed + '\n'))
        return { from, to: model.text.length, insert: change.insert };
    }
  }
  const change = plain ? attempt(body, '', rest.length) : attempt(body, rest);
  if (change) return change;
  // The next-message probe may detect an unfinished math delimiter or fence.
  const split = raw.lastIndexOf('\n\n');
  if (split > 0) {
    const before = attempt(raw.slice(0, split), raw.slice(split));
    if (before) return before;
  }
  const quoted = attempt('', raw);
  if (!quoted) throw Error('无法保存回答末尾。');
  return quoted;
}

export function appendAgentMessage(model: MarkdownModel, role: AgentMessage['role'], input: string, name = '', metadata?: AgentMessageOptions, answerId?: string) {
  const page = agentPage(model);
  if (!page || page.error || !input.trim()) throw new Error('对话不可写或消息为空');
  const user = role === 'user';
  const label = name.replace(/[^\p{L}\p{M}\p{N} ._+():/@-]/gu, ' ').replace(/ +/g, ' ').slice(0, 250).trim();
  const author = user ? '我' : label && label !== '我' ? label : '助手';
  const options = messageOptions(metadata);
  const id = !user && answerId ? answerId : 'msg-' + (user ? 'u-' : 'a-') + crypto.randomUUID().replaceAll('-', '');
  const trailer = user ? pinTrailer(id, metadata?.pins) : '';
  const raw = input.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const from = model.text.length;
  const bodies = [user ? raw : safeAnswer(raw)];
  // Prefer closing unclosed fences, display math or HTML blocks at the tail so
  // the message stays normal Markdown instead of turning into a text fence.
  const closed = closeUnclosedMarkdown(raw);
  if (closed !== raw) bodies.unshift(closed);
  // If the next header would still be broken (e.g. a literal message header),
  // quote only the final paragraph so earlier figures and references stay intact.
  const split = raw.lastIndexOf('\n\n');
  if (split > 0) bodies.push(raw.slice(0, split) + '\n\n' + literalAnswer(raw.slice(split + 2)));
  bodies.push(literalAnswer(raw));
  for (const body of bodies) {
    const insert = (model.text.endsWith('\n') ? '\n' : '\n\n') + '@' + author + options +
      ' ^' + id + '\n\n' + body + trailer + '\n';
    // Probe the next header too: an unclosed code fence or formula would swallow it.
    const probe = 'msg-u-' + crypto.randomUUID().replaceAll('-', '');
    const next = agentPage(analyzeMarkdown(model.text + insert + '\n@我{} ^' + probe + '\n\nprobe\n'));
    if (next && !next.error && next.messages.length === page.messages.length + 2 &&
      next.messages.at(-1)?.id === probe && next.messages.at(-2)?.id === id &&
      page.messages.every((item, i) => item.id === next.messages[i].id && item.text === next.messages[i].text))
      return { from, to: from, insert };
  }
  throw new Error('自动修复后仍无法分隔对话中的消息，原文已保留。');
}
