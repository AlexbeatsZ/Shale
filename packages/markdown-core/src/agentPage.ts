import { isImageTarget } from './images.js';
import { parsePagedReference } from './pagedReferences.js';
import { parseLinkTarget } from './links.js';
import { fromHtml } from 'hast-util-from-html';
import { blockContainers } from './blocks.js';
import { answerDefinitions, contentTargets } from './contentTargets.js';
import { parseYamlSource } from './properties.js';
import { analyzeMarkdown, type MarkdownModel } from './syntax.js';
import { changesBetween, type SourceChange } from './source.js';

export const agentPinLimit = 60000;
type Point = { line: number; ch: number };
export interface AgentPin {
  path: string;
  label: string;
  selection: boolean;
  text: string;
  version: number;
  agentId?: string;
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
  text: string;
  from: number;
}
export interface AgentPage { id: string; messages: AgentMessage[]; effort?: string; error?: string }
export interface AgentMessageOptions { state?: string; tail?: string; pins?: AgentPin[]; modelId?: string; effort?: string; verbosity?: string }
const effortPattern = /^[\w-]{0,32}$/;
const optionKeys = ['modelId', 'effort', 'verbosity', 'state', 'tail'] as const;
function messageOptions(options?: AgentMessageOptions) {
  const fields: string[] = [];
  for (const key of optionKeys) {
    const value = options?.[key];
    if (value === undefined || value.length > 128 || /[\r\n]/.test(value)) continue;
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
export function newAgentPage(effort?: string) {
  const value = effort !== undefined && effortPattern.test(effort) ? effort : undefined;
  return ['---', 'shale-page: agent', 'agent-format: 3', 'agent-id: ' + crypto.randomUUID(),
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
      typeof pin.text !== 'string' || !pin.text.trim() || pin.text.length > agentPinLimit) return false;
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
  const last = agentPage(model)?.messages.at(-1);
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
    return {
      ...(t.id.startsWith('msg-a-') && t.messageAuthor !== '助手' ? { model: t.messageAuthor } : {}),
      ...readAgentMessageOptions(t.messageOptions),
      id: t.id, role: t.id.startsWith('msg-u-') ? 'user' : 'assistant', from: t.from, text: model.text.slice(t.from, t.to),
    };
  });
  if (messages.some(message => message.role === 'user' && !readQuestion(message)))
    return { id, messages: [], error: '问题引用损坏，请在源码模式中检查。' };
  return { id, messages, ...(typeof defaultEffort === 'string' && effortPattern.test(defaultEffort) ? { effort: defaultEffort } : {}) };
}

const passiveCode = /^(python|lean|text|js|javascript|typescript|json|rust|c\+\+|cpp|bash|sh|latex|math|sql|md|markdown)?$/i;
const executableJs = /\/\/\s*@(shale|obsidian)-js\b/i;
const unsafeProse = /<\s*\/?[a-z!][^>\n]*>|!\s*\[|^[ \t]*@[^\n]*?\{[^\n]*?\}[ \t]+\^msg-/im;

// This is a storage check, not HTML sanitization. A renderer must still use
// an opaque, network-disabled frame with no host bridge for self-contained HTML.
function selfContainedDiagram(source: string, svg: boolean): boolean {
  if (!source.trim() || /@import\b|url\s*\((?!\s*["']?#[\w.-]+["']?\s*\))/i.test(source)) return false;
  if (!svg && /\b(?:fetch|import|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(|\b(?:shaleDesktop|postMessage|window\.parent)\b/i.test(source)) return false;
  if (svg && !/^\s*<svg(?=[\s/>])(?:[^>]*\/>|[\s\S]*<\/svg\s*>)\s*$/i.test(source)) return false;
  let tree: ReturnType<typeof fromHtml>;
  try { tree = fromHtml(source); } catch { return false; }
  const todo = [...tree.children];
  while (todo.length) {
    const node = todo.pop()!;
    if (node.type !== 'element') continue;
    const tag = node.tagName.toLowerCase();
    if (/^(?:base|iframe|frame|frameset|object|embed|link|template|foreignobject|image|img|video|audio|source|form)$/.test(tag)
      || (svg && /^(?:script|animate|animatetransform|animatemotion|set)$/.test(tag))) return false;
    for (const [name, value] of Object.entries(node.properties)) {
      if (/^(?:src|srcset|srcdoc|poster|httpEquiv|action|formAction|ping)$/i.test(name)
        || (/^(?:href|xLinkHref)$/i.test(name) && !String(value).startsWith('#'))
        || (svg && /^on/i.test(name))) return false;
    }
    for (const child of node.children) todo.push(child);
  }
  return true;
}

function allowedCode(language: string, body: string) {
  if (language === 'svg' || language === 'html') return selfContainedDiagram(body, language === 'svg');
  if (language === 'mermaid')
    return !!body.trim() && !/(?:<\s*(?:img|image|script|iframe)\b|\bclick\s|\bimg\s*:|!\s*\[|\bhttps?:\/\/)/i.test(body);
  return passiveCode.test(language) && !((language === 'js' || language === 'javascript') && executableJs.test(body));
}

// A live answer has no document header. Quote incomplete or active fences
// locally so a late code block cannot turn the entire preceding lesson into code.
export function streamingAnswer(input: string) {
  const text = '\n' + input.replace(/\r\n?/g, '\n');
  const model = analyzeMarkdown(text);
  let result = '', from = 0;
  for (const block of blockContainers(model)) {
    if (block.kind !== 'code' || block.from < from) continue;
    const language = block.language.toLowerCase();
    if (block.closed && allowedCode(language, block.body)) continue;
    // An unfinished fence has no closing line. Include its last delta verbatim.
    const fenced = /^\s*(?:`{3,}|~{3,})/.test(text.slice(block.markerFrom, block.bodyFrom));
    const source = block.closed ? block.body : text.slice(fenced ? block.bodyFrom : block.from, block.to);
    result += text.slice(from, block.from) + literalAnswer(source, '');
    from = block.to;
  }
  const preview = result + text.slice(from);
  const checked = safeAnswer(preview);
  if (checked === preview) return preview;
  // While ![[...]] is arriving the embed guard cannot yet validate the target.
  // Isolate the unfinished line, then validate the complete composition again.
  // Never pass raw fragments around the final answer guard.
  const partial = /!\[\[?[^\[\]\n]*\]?$/.exec(preview);
  if (partial) {
    const waiting = preview.slice(0, partial.index) + '…';
    if (safeAnswer(waiting) === waiting) return waiting;
  }
  let start = preview.lastIndexOf('\n') + 1;
  const isolated = () => preview.slice(0, start) + '\n' + literalAnswer(preview.slice(start), '');
  if (preview.slice(0, start).trim()) {
    const line = isolated();
    if (safeAnswer(line) === line) return line;
  }
  // A malformed embed can remain in the middle as later paragraphs arrive.
  // Retain the lesson above it without repeatedly scanning every prefix.
  const first = preview.search(unsafeProse);
  if (first < 0) return checked;
  start = preview.lastIndexOf('\n', first) + 1;
  if (!preview.slice(0, start).trim()) return checked;
  const tail = isolated();
  return safeAnswer(tail) === tail ? tail : checked;
}

// Local pictures are passive content. Remote sources and non-image embeds
// still go through the citation and active-content checks below.
function localPicture(target: string) {
  const value = target.trim();
  if (!isImageTarget(value) || /^[/\\]{2}/.test(value)) return false;
  return !/^[a-z][a-z\d+.-]*:/i.test(value) || /^(?:file:|sandbox:|[a-z]:[/\\])/i.test(value);
}

function unsafeAnswerText(text: string) {
  const prose = text.replace(/!\[[^\[\]\n<>]*\]\(([^<>\n\[\]]+?)\)/g,
    (source, target: string) => localPicture(target) ? '' : source);
  return unsafeProse.test(prose.replace(/!\[\[([^\[\]\n<>!]+)\]\]/g, (source, raw: string) => {
    if (localPicture(raw.split('|')[0])) return '';
    const { path, fragment } = parseLinkTarget(raw);
    if (/^\^[\p{L}\p{N}_]+-[\p{L}\p{N}_-]+$/u.test(raw.split('|')[0])) return '';
    let decoded: string;
    try { decoded = decodeURIComponent(path); } catch { return source; }
    if (!decoded || /[:\\\0?#\r\n]/.test(decoded) || decoded.split('/').some(part => !part || part.startsWith('.'))) return source;
    if (parsePagedReference(path, fragment)) return '';
    if (fragment.trim() && (!/\.[^/]+$/.test(path) || /\.md$/i.test(path) || /\.markdown$/i.test(path))) return '';
    return source;
  }));
}

// Parse as a message body, not a standalone file with possible frontmatter.
// Only complete grammar-recognized fences can exempt markup from prose checks.
export function safeAnswer(body: string) {
  const text = '\n' + body.replace(/\r\n?/g, '\n');
  const model = analyzeMarkdown(text);
  if (model.html.length || model.htmlBlocks.length || /js-widget|javascript-widget/i.test(text))
    return literalAnswer(body);
  const fenced = new Set(model.nodes.filter(node => node.name === 'FencedCode').map(node => node.to));
  let from = 0;
  for (const block of blockContainers(model)) {
    if (block.kind !== 'code' || !fenced.has(block.to)) continue;
    if (!block.closed || unsafeAnswerText(text.slice(from, block.from))) return literalAnswer(body);
    if (!allowedCode(block.language.toLowerCase(), block.body)) return literalAnswer(body);
    from = block.to;
  }
  return unsafeAnswerText(text.slice(from)) ? literalAnswer(body) : body;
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
  if (safeAnswer(text) === text) return { body: text, rest: raw.slice(text.length) };
  const model = analyzeMarkdown('\n' + text);
  // Find the earliest unsafe line outside valid fences. Searching the raw
  // answer would mistake the first legitimate <svg> for unsafe prose and
  // detach the label below the last chart.
  const candidates: number[] = [];
  let cursor = 1;
  const check = (until: number) => {
    const section = model.text.slice(cursor, until);
    if (!unsafeAnswerText(section)) return false;
    const line = section.split('\n').findIndex(value => unsafeAnswerText(value));
    candidates.push(cursor - 1 + section.split('\n').slice(0, line).join('\n').length);
    return true;
  };
  for (const block of blockContainers(model)) {
    if (block.kind !== 'code' || block.from < cursor) continue;
    if (check(block.from)) break;
    candidates.push(block.from - 1);
    if (!block.closed || !allowedCode(block.language.toLowerCase(), block.body)) break;
    cursor = block.to;
  }
  check(model.text.length);
  for (const target of answerDefinitions(model).slice(-2)) candidates.push(target.anchor!.to - 1);
  candidates.push(text.lastIndexOf('\n'));
  for (const at of candidates.filter(n => n > 0).sort((a,b) => b-a)) {
    const body = text.slice(0, at).replace(/\n+$/, '');
    if (body && safeAnswer(body) === body) return { body, rest: raw.slice(body.length) };
  }
  return { body: '', rest: raw };
}

export function writeAgentAnswer(model: MarkdownModel, id: string, body: string, rest: string,
    name: string, options: AgentMessageOptions, pending: boolean) {
  const last = agentPage(model)?.messages.at(-1);
  const replace = last?.id === id;
  if (replace ? last.state !== 'streaming' : last?.role !== 'user') throw Error('回答位置已变化。');
  const header = replace ? model.text.lastIndexOf('\n@', last.from - 1) + 1 : model.text.length;
  const base = replace ? analyzeMarkdown(model.text.slice(0, header - 1)) : model;
  const from = base.text.length;
  const attempt = (head: string, tail: string, lines = 0) => {
    const text = head + (tail ? (head ? '\n\n' : '') + literalAnswer(tail) : '');
    const metadata = { ...options, state: pending ? 'streaming' : undefined,
      tail: pending && tail ? String(tail.length) : pending && lines ? 'n' + lines : undefined };
    const change = appendAgentMessage(base, 'assistant', text, name, metadata, id);
    if (!change.insert.endsWith('\n\n' + text + '\n')) return;
    return { from, to: model.text.length, insert: change.insert };
  };
  const raw = body + rest;
  // Preserve exact line breaks for continuation without showing an empty code block.
  const plain = body && rest.length < 1_000_000 && !/[^\n]/.test(rest);
  const change = plain ? attempt(body, '', rest.length) : attempt(body, rest);
  if (change) return change;
  // The next-message probe may detect an unfinished math delimiter.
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
  const options = messageOptions(user ? undefined : metadata);
  const id = !user && answerId ? answerId : 'msg-' + (user ? 'u-' : 'a-') + crypto.randomUUID().replaceAll('-', '');
  const trailer = user ? pinTrailer(id, metadata?.pins) : '';
  const raw = input.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const from = model.text.length;
  for (const body of [user ? raw : safeAnswer(raw), literalAnswer(raw)]) {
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
  throw new Error('无法安全追加消息，请检查未闭合的 Markdown。');
}
