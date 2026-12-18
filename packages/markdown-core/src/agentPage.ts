import { blockContainers } from './blocks.js';
import { contentTargets } from './contentTargets.js';
import { parseYamlSource } from './properties.js';
import { analyzeMarkdown, type MarkdownModel } from './syntax.js';

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  model?: string;
  text: string;
  from: number;
}
export interface AgentPage { id: string; messages: AgentMessage[]; error?: string }
export function newAgentPage() {
  return ['---', 'shale-page: agent', 'agent-format: 2', 'agent-id: ' + crypto.randomUUID(), '---', ''].join('\n');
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
  if (doc.errors.length || doc.get('agent-format') !== 2 || typeof id !== 'string' || !/^[\da-f-]{36}$/i.test(id))
    return { id: '', messages: [], error: '请检查对话的文档属性和格式版本。' };
  const result = contentTargets(model);
  if (result.issues.some(issue => issue.id.startsWith('msg-')))
    return { id, messages: [], error: '消息标识、角色或正文有误，请在源码模式中修复。' };
  const messages: AgentMessage[] = result.targets.filter(t => t.kind === 'message').map(t => ({
    ...(t.id.startsWith('msg-a-') && t.messageAuthor !== '助手' ? { model: t.messageAuthor } : {}),
    id: t.id, role: t.id.startsWith('msg-u-') ? 'user' : 'assistant', from: t.from, text: model.text.slice(t.from, t.to),
  }));
  return { id, messages };
}

// Active widgets, transclusions, HTML and automatic remote image loads must stay inert even in ordinary views.
export function safeAnswer(body: string) {
  const model = analyzeMarkdown(body);
  const active = blockContainers(model).some(block => block.kind === 'code' &&
    !/^(python|lean|text|js|javascript|typescript|json|rust|c\+\+|cpp|bash|sh|latex|math|sql|md|markdown)?$/i.test(block.language));
  if (!active && !model.html.length && !model.htmlBlocks.length &&
      !/(?:js-widget|javascript-widget|<\s*\/?[a-z!][^>\n]*>|!\s*\[|^\*\*[^\n]*?\*\*[ \t]+\^msg-)/im.test(body)) return body;
  return literalAnswer(body);
}
function literalAnswer(body: string) {
  let width = 3;
  for (const run of body.matchAll(/\x60+/g)) width = Math.max(width, run[0].length + 1);
  const fence = '\x60'.repeat(width);
  return [fence + 'text', body, fence].join('\n');
}
export function appendAgentMessage(model: MarkdownModel, role: AgentMessage['role'], input: string, name = '') {
  const page = agentPage(model);
  if (!page || page.error || !input.trim()) throw new Error('对话不可写或消息为空');
  const user = role === 'user';
  const label = name.replace(/[^\p{L}\p{M}\p{N} ._+():/@-]/gu, ' ').replace(/ +/g, ' ').slice(0, 250).trim();
  const author = user ? '我' : label && label !== '我' ? label : '助手';
  const id = 'msg-' + (user ? 'u-' : 'a-') + crypto.randomUUID().replaceAll('-', '');
  const raw = input.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const from = model.text.length;
  for (const body of [user ? raw : safeAnswer(raw), literalAnswer(raw)]) {
    const insert = (model.text.endsWith('\n') ? '\n' : '\n\n') + '**' + author + '**' +
      ' ^' + id + '\n\n' + body + '\n';
    // Probe the next header too: an unclosed code fence or formula would swallow it.
    const probe = 'msg-u-' + crypto.randomUUID().replaceAll('-', '');
    const next = agentPage(analyzeMarkdown(model.text + insert + '\n**我** ^' + probe + '\n\nprobe\n'));
    if (next && !next.error && next.messages.length === page.messages.length + 2 &&
      next.messages.at(-1)?.id === probe && next.messages.at(-2)?.id === id &&
      page.messages.every((item, i) => item.id === next.messages[i].id && item.text === next.messages[i].text))
      return { from, to: from, insert };
  }
  throw new Error('无法安全追加消息，请检查未闭合的 Markdown。');
}
