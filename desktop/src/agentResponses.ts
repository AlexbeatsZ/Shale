import type { TurnMeter } from './agentUsage';
import { ToolsUnavailable, FunctionStream, chatItems, type Functions, type Item } from './agentFunctions';
import { isIP } from 'node:net';
import { studyInstructions, type AgentTurn } from './agentTypes';
export const openAI = 'https://api.openai.com/v1';
export const permission = 'chatgpt.tokens.use.direct';
export type Transport = (url: string, init: RequestInit) => Promise<Response>;

function localServiceHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '');
  const ip = isIP(host);
  if (ip === 4) return host === '127.0.0.1' || host.startsWith('10.') || host.startsWith('192.168.') ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host) || host.startsWith('169.254.') || host.startsWith('100.64.');
  if (ip === 6) return host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:');
  return host === 'localhost' || /\.(?:local|lan|internal|home)$/.test(host);
}

export function endpoint(url: string) {
  const u = new URL(url);
  if (u.username || u.password || u.search || u.hash ||
    (u.protocol !== 'https:' && !(u.protocol === 'http:' && localServiceHost(u.hostname))))
    throw Error('请使用 HTTPS 或可信本机/局域网地址。');
  return u.href.replace(/\/+$/, '');
}

export function validateTurn(request: AgentTurn) {
  if (!request || !/^[\da-f-]{36}$/.test(request.id) || typeof request.model !== 'string' ||
      !request.model.trim() || request.model.length > 250 || typeof request.effort !== 'string' ||
      (request.verbosity !== undefined && !['low', 'medium', 'high'].includes(request.verbosity)) ||
      !/^[\w-]{0,32}$/.test(request.effort) || !Array.isArray(request.messages) || !request.messages.length ||
      (request.continuation !== undefined && (typeof request.continuation !== 'string' || !request.continuation ||
        request.regenerate || request.purpose)) ||
      (request.regenerate !== undefined && typeof request.regenerate !== 'boolean') ||
      request.messages.at(-1)?.role !== 'user' ||
      request.messages.some(x => !['user', 'assistant'].includes(x.role) || typeof x.text !== 'string' ||
        (x.images !== undefined && (x.role !== 'user' || !Array.isArray(x.images) ||
          x.images.some(name => typeof name !== 'string' || !name || name.length > 4096 || name.includes(':'))))))
    throw Error('请检查模型、消息和上下文长度。');
}
export class ContextExceeded extends Error {
  constructor() { super('模型上下文窗口不足，请缩小固定资料或换用更大窗口。'); }
}
function toolError(error?: { param?: string; code?: string; message?: string }) {
  return /^(tools|tool_choice|functions)\b/.test(error?.param ?? '') ||
    /\b(tools?|tool_calls?|function calling)\b/i.test(error?.message ?? '') ||
    ['unsupported_tools', 'invalid_tool_call', 'tools_not_supported'].includes(error?.code ?? '');
}
const interrupted = '回答中断，未收到完整结束事件。';
export async function streamAnswer(response: Response, plan: boolean, delta: (s: string) => void, enabled = false, meter?: TurnMeter, final?: (isFinal: boolean) => void): Promise<Item[]> {
  const calls = new FunctionStream();
  if (!response.ok || !response.body) {
    if ([400, 413, 422].includes(response.status)) {
      const data = await response.json().catch(() => null);
      if (data?.error?.code === 'context_length_exceeded' || data?.error?.type === 'context_length_exceeded')
        throw new ContextExceeded();
      if (enabled && response.status !== 413 && toolError(data?.error ?? data))
        throw new ToolsUnavailable();
    }
    if (response.status === 429) throw Error('当前账号达到限额，请稍后再试。');
    if (response.status === 403) throw Error('当前账号或工作区未获此模型的使用权限。');
    if (response.status === 401) throw Error('授权已失效，请重新登录。');
    throw Error('模型请求失败（HTTP ' + response.status + '）');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let rest = '', emitted = 0, finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      // A relay can close after the terminal data line, before the SSE blank line.
      // Flush only on clean EOF and apply the same event/status checks as usual.
      if (done) {
        rest += decoder.decode() + '\n\n';
      } else {
        rest += decoder.decode(value, { stream: true });
      }
      for (;;) {
        const sep = /\r?\n\r?\n/.exec(rest);
        if (!sep) break;
        const data = rest.slice(0, sep.index).split(/\r?\n/).filter(s => s.startsWith('data:')).map(s => s.slice(5).trimStart()).join('\n').trim();
        rest = rest.slice(sep.index + sep[0].length);
        if (!data) continue;
        if (!plan && data === '[DONE]') {
          const items = calls.finish();
          if (emitted || items.length) return items;
          throw Error('模型未返回回答。');
        }
        let event;
        try { event = JSON.parse(data); } catch { throw Error(done ? interrupted : '无法解析模型事件。'); }
        if ((event.error ?? event.response?.error)?.code === 'context_length_exceeded') throw new ContextExceeded();
        if (enabled && toolError(event.error ?? event.response?.error)) throw new ToolsUnavailable();
        if (event.error || event.response?.error || ['error', 'response.failed', 'response.incomplete'].includes(event.type)) throw Error('模型未完成回答。');
        if (plan && event.type === 'response.completed') meter?.record(event.response?.usage);
        if (!plan) meter?.record(event.usage);
        if (enabled) calls.event(event, plan);
        if (enabled && event.choices?.[0]?.finish_reason === 'tool_calls' && !calls.hasChatCalls)
          throw new ToolsUnavailable();
        if (plan && event.type === 'response.output_item.added' && event.item?.type === 'message' &&
            (event.item.phase === 'final_answer' || event.item.phase === 'commentary')) final?.(event.item.phase === 'final_answer');
        if (plan && event.type === 'response.completed' && event.response?.status === 'completed') {
          const items = calls.finish();
          if (emitted || items.length) return items;
        }
        const piece = plan ? event.type === 'response.output_text.delta' ? event.delta : null : event.choices?.[0]?.delta?.content;
        if (typeof piece === 'string' && piece.length) {
          emitted += piece.length;
          if (enabled) calls.text(piece);
          delta(piece);
        }
        // Chat Completions may send usage in a separate frame after finish_reason.
        const reason = event.choices?.[0]?.finish_reason;
        if (!plan && reason) {
          if (!['stop', 'tool_calls'].includes(reason)) throw Error('模型未完成回答。');
          finished = true;
        }
      }
      if (done) break;
    }
    if (finished) {
      const items = calls.finish();
      if (emitted || items.length) return items;
    }
    throw Error(interrupted);
  } finally { await reader.cancel().catch(() => {}); }
}
export function requestBody(turn: AgentTurn, plan: boolean, instructions = studyInstructions, functions?: Functions) {
  const messages = turn.messages.map(({ role, text, images }) => ({
    role, content: !images?.length ? text : plan
      ? [{ type: 'input_text', text }, ...images.map(image_url => ({ type: 'input_image', image_url }))]
      : [{ type: 'text', text }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))],
  }));
  return JSON.stringify(plan ? {
    model: turn.model, instructions, input: [...messages, ...(functions?.toolItems ?? [])], stream: true, store: false,
    ...(functions && { tools: functions.tools, include: ['reasoning.encrypted_content'] }),
    ...(turn.verbosity ? { text: { verbosity: turn.verbosity } } : {}),
    ...(turn.effort ? { reasoning: { effort: turn.effort } } : {}),
  } : {
    model: turn.model, stream: true, stream_options: { include_usage: true }, messages: [{ role: 'system', content: instructions }, ...messages, ...chatItems(functions?.toolItems ?? [])],
    ...(functions && { tools: functions.tools.map(({ type, ...fn }) => ({ type, function: fn })) }),
    ...(turn.effort ? { reasoning_effort: turn.effort } : {}),
  });
}
