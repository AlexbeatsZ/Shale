import { blockContainers } from './blocks.js';
import { contentTargets } from './contentTargets.js';
import { parseYamlSource } from './properties.js';
import { analyzeMarkdown, type MarkdownModel } from './syntax.js';

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  from: number;
}
export interface AgentPage { id: string; messages: AgentMessage[]; error?: string }
export function newAgentPage() {
  return ['---', 'shale-page: agent', 'agent-format: 1', 'agent-id: ' + crypto.randomUUID(), '---', ''].join('\n');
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
  if (doc.errors.length || doc.get('agent-format') !== 1 || typeof id !== 'string' || !/^[\da-f-]{36}$/i.test(id))
    return { id: '', messages: [], error: '请检查对话的文档属性和格式版本。' };
  const result = contentTargets(model);
  const invalid = () => ({ id, messages: [], error: '消息边界或角色有误，请在源码模式中修复。' });
  if (result.issues.some(issue => issue.id.startsWith('range-msg-'))) return invalid();
  const messages: AgentMessage[] = [];
  let previous = 0;
  for (const target of result.targets) {
    if (!target.id.startsWith('range-msg-')) continue;
    const match = /^range-msg-([ua])-[a-f0-9]{32}$/.exec(target.id);
    if (!match || !target.startAnchor || !target.endAnchor || target.startAnchor.from < previous) return invalid();
    const user = match[1] === 'u';
    const before = model.text.slice(previous, target.startAnchor.from);
    if (!(user ? /(?:^|\n)\*\*我\*\*\s*$/ : /(?:^|\n)\*\*助手\*\*\s*$/).test(before)) return invalid();
    const raw = model.text.slice(target.from, target.to);
    const text = raw.replace(/^\n/, '').replace(/\n+$/, '');
    messages.push({ id: target.id, role: user ? 'user' : 'assistant', text, from: target.from + Number(raw.startsWith('\n')) });
    previous = target.endAnchor.to;
  }
  return { id, messages };
}

// Active widgets, transclusions, HTML and automatic remote image loads must stay inert even in ordinary views.
export function safeAnswer(body: string) {
  const model = analyzeMarkdown(body);
  const active = blockContainers(model).some(block => block.kind === 'code' &&
    !/^(python|lean|text|js|javascript|typescript|json|rust|c\+\+|cpp|bash|sh|latex|math|sql|md|markdown)?$/i.test(block.language));
  if (!active && !model.html.length && !model.htmlBlocks.length &&
      !/(?:js-widget|javascript-widget|<\s*\/?[a-z!][^>\n]*>|!\s*\[|\^range-msg-)/i.test(body)) return body;
  return literalAnswer(body);
}
function literalAnswer(body: string) {
  let width = 3;
  for (const run of body.matchAll(/\x60+/g)) width = Math.max(width, run[0].length + 1);
  const fence = '\x60'.repeat(width);
  return [fence + 'text', body, fence].join('\n');
}
export function appendAgentMessage(model: MarkdownModel, role: AgentMessage['role'], input: string) {
  const page = agentPage(model);
  if (!page || page.error || !input.trim()) throw new Error('对话不可写或消息为空');
  const user = role === 'user';
  const id = 'range-msg-' + (user ? 'u-' : 'a-') + crypto.randomUUID().replaceAll('-', '');
  const raw = input.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const from = model.text.length;
  for (const body of [user ? raw : safeAnswer(raw), literalAnswer(raw)]) {
    const insert = ['', '', user ? '**我**' : '**助手**', '', '^' + id + ':start', '', body, '', '^' + id + ':end', ''].join('\n');
    const next = agentPage(analyzeMarkdown(model.text + insert));
    if (next && !next.error && next.messages.length === page.messages.length + 1 &&
      next.messages.at(-1)?.id === id && page.messages.every((item, i) => item.id === next.messages[i].id && item.text === next.messages[i].text))
      return { from, to: from, insert };
  }
  throw new Error('无法安全追加消息，请检查未闭合的 Markdown。');
}
