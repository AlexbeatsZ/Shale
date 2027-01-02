import { createHash } from 'node:crypto';
import type { TurnMeter } from './agentUsage';
import { ToolsUnavailable, FunctionStream, chatItems, type Functions, type InputItem, type Item } from './agentFunctions';
import { isIP } from 'node:net';
import { studyInstructions, type AgentTurn } from './agentTypes';
export const openAI = 'https://api.openai.com/v1';
export const permission = 'chatgpt.tokens.use.direct';
export const MINIMAL_RESPONSES_INSTRUCTIONS = 'Follow the developer instructions in the conversation input.';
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
      (request.answerId !== undefined && (typeof request.answerId !== 'string' || !/^msg-a-[a-f0-9]{32}$/.test(request.answerId))) ||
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
  constructor(message = '模型上下文窗口不足，请缩小固定资料或换用更大窗口。') { super(message); }
}
function toolError(error?: { param?: string; code?: string; message?: string }) {
  return /^(tools|tool_choice|functions)\b/.test(error?.param ?? '') ||
    /\b(tools?|tool_calls?|function calling)\b/i.test(error?.message ?? '') ||
    ['unsupported_tools', 'invalid_tool_call', 'tools_not_supported'].includes(error?.code ?? '');
}
const interrupted = '回答中断，未收到完整结束事件。';
export class StreamInterrupted extends Error {
  constructor(readonly retryAfter: string | null = null, message = interrupted) { super(message); }
}
export class UpstreamInterrupted extends StreamInterrupted {}
interface ResponseFailure {
  code?: string; type?: string; headers?: Record<string, unknown>; retry_after?: number; message?: string;
}
function failedEvent(error: ResponseFailure | undefined, enabled: boolean) {
  const code = error?.code ?? error?.type ?? '';
  if (code === 'upstream_stream_error') throw new UpstreamInterrupted();
  if (code === 'context_length_exceeded') throw new ContextExceeded();
  if (['insufficient_quota', 'credit_balance_exhausted', 'organization_spend_limit_exceeded',
    'project_spend_limit_exceeded', 'usage_not_included', 'usage_limit_reached'].includes(code))
    throw Error('当前账号没有可用额度，请检查用量或切换账号。');
  if (/policy|content_filter|access_denied|permission|unauthorized|authentication/.test(code))
    throw Error('模型拒绝了本次请求，请检查权限和请求内容。');
  const header = Object.entries(error?.headers ?? {}).find(([key]) => key.toLowerCase() === 'retry-after')?.[1];
  let after = typeof header === 'string' || typeof header === 'number' ? String(header) :
    typeof error?.retry_after === 'number' ? String(error.retry_after) : null;
  if (code === 'rate_limit_exceeded' || code === 'slow_down') {
    const hint = /try again in ([\d.]+)\s*(ms|seconds?|s)\b/i.exec(error?.message ?? '');
    if (!after && hint) after = String(Number(hint[1]) / (hint[2].toLowerCase() === 'ms' ? 1000 : 1));
  }
  if (code === 'server_is_overloaded' && !after) throw Error('模型服务繁忙，请稍后再试。');
  if (enabled && toolError(error)) throw new ToolsUnavailable();
  if (/^invalid_|^unsupported_|^model_not_found$|^cancel[le]+d$/.test(code)) throw Error('模型未完成回答，请检查请求。');
  throw new StreamInterrupted(after);
}
export async function streamAnswer(response: Response, plan: boolean, delta: (s: string) => void, enabled = false, meter?: TurnMeter, final?: (isFinal: boolean) => void, progress?: () => void): Promise<Item[]> {
  // Each retry or tool follow-up starts a new response, even without usage.
  if (meter) meter.topP = undefined;
  const calls = new FunctionStream();
  if (!response.ok || !response.body) {
    const data = await response.json().catch(() => null);
    const code = data?.error?.code ?? data?.error?.type ?? response.headers.get('x-codex-plus-subscription-error');
    const raw = data?.error?.message ?? data?.message;
    const detail = typeof raw === 'string' ? raw.slice(0, 1000) : '';
    if ([400, 413, 422].includes(response.status)) {
      if (data?.error?.code === 'context_length_exceeded' || data?.error?.type === 'context_length_exceeded')
        throw new ContextExceeded();
      if (enabled && response.status !== 413 && toolError(data?.error ?? data))
        throw new ToolsUnavailable();
    }
    if (code === 'pool_disabled') throw Error('codex-plus 账户池或所选模型已停用。');
    if (code === 'pool_proxy_invalid') throw Error('codex-plus 账户池网络配置无效。');
    if (code === 'pool_upstream_failed' || code === 'pool_invalid_response')
      throw Error('codex-plus 账户池请求失败' + (detail ? '：' + detail : '。'));
    if (code === 'pool_network_error' || code === 'pool_stream_error')
      throw Error('codex-plus 账户池暂时不可用' + (detail ? '：' + detail : '，可稍后自动重连。'));
    if (response.status === 429) throw Error('当前账号达到限额，请稍后再试。');
    if (response.status === 403) throw Error('当前账号或工作区未获此模型的使用权限。');
    if (response.status === 401) throw Error('授权已失效，请重新登录。');
    throw Error('模型请求失败（HTTP ' + response.status + '）' + (detail ? '：' + detail : ''));
  }
  const priorReports = meter?.steps.length;
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let rest = '', emitted = 0, finished = false;
  let phase: boolean | undefined;
  let finalStarted = false;
  try {
    while (true) {
      const { done, value } = await reader.read().catch(error => {
        throw new StreamInterrupted(null, error instanceof Error ? error.message : interrupted);
      });
      progress?.();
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
        try { event = JSON.parse(data); } catch { throw new StreamInterrupted(); }
        // A terminal incomplete response may still carry billable usage.
        if (plan && (event.type === 'response.completed' || event.type === 'response.incomplete' ||
            event.type === 'response.failed')) meter?.record(event.response?.usage);
        if (event.error || event.response?.error || event.type === 'error' || event.type === 'response.failed')
          failedEvent(event.error ?? event.response?.error ?? event, enabled);
        if (event.type === 'response.incomplete' || event.response?.status === 'incomplete') {
          const reason = event.response?.incomplete_details?.reason;
          if (reason === 'max_output_tokens') throw Error('回答达到输出上限，可继续写。');
          if (reason === 'content_filter') throw Error('模型因内容限制停止生成。');
          throw new StreamInterrupted();
        }
        if (meter) {
          const topP = plan ? event.response?.top_p : event.top_p;
          if (typeof topP === 'number' && topP >= 0 && topP <= 1) meter.topP = topP;
        }
        if (!plan) meter?.record(event.usage);
        if (enabled) calls.event(event, plan);
        if (enabled && event.choices?.[0]?.finish_reason === 'tool_calls' && !calls.hasChatCalls)
          throw new ToolsUnavailable();
        if (plan && event.type === 'response.output_item.added' && event.item?.type === 'message' &&
            (event.item.phase === 'final_answer' || event.item.phase === 'commentary')) phase = event.item.phase === 'final_answer';
        if (plan && event.type === 'response.completed' && event.response?.status === 'completed') {
          const items = calls.finish();
          if (emitted || items.length) return items;
        }
        const piece = plan ? event.type === 'response.output_text.delta' ? event.delta : null : event.choices?.[0]?.delta?.content;
        if (typeof piece === 'string' && piece.length) {
          // An empty message or a repeated final marker must not clear an answer.
          // Keep phase state local until the stream actually delivers text.
          if (phase !== undefined) {
            if (!finalStarted) final?.(phase);
            if (phase) finalStarted = true;
            phase = undefined;
          }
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
    throw new StreamInterrupted();
  } finally {
    if (meter && priorReports === meter.steps.length) meter.incomplete = true;
    await reader.cancel().catch(() => {});
  }
}
function serializeResponsesItem(item: InputItem): unknown {
  if (item.type === 'message') {
    if ('phase' in item && item.phase === 'commentary') {
      return { type: 'message', role: 'assistant', phase: 'commentary', content: item.content };
    }
    if (item.role === 'user' && item.images?.length) {
      return {
        role: 'user',
        content: [{ type: 'input_text', text: item.content }, ...item.images.map(image_url => ({ type: 'input_image', image_url }))],
      };
    }
    return { role: item.role, content: item.content };
  }
  return item;
}

function serializeChatOrderedItems(items: InputItem[]): unknown[] {
  const out: unknown[] = [];
  let pendingToolItems: Item[] = [];
  let pendingDeveloper: string[] = [];
  const flushTools = () => {
    if (!pendingToolItems.length) return;
    out.push(...chatItems(pendingToolItems));
    pendingToolItems = [];
  };
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type === 'message') {
      if ('phase' in item && item.phase === 'commentary') {
        pendingToolItems.push(item);
        continue;
      }
      if (item.role === 'developer') {
        flushTools();
        if (out.length === 0) {
          out.push({ role: 'system', content: item.content });
        } else {
          pendingDeveloper.push(item.content);
        }
        continue;
      }
      if (item.role === 'user') {
        flushTools();
        const text = pendingDeveloper.length
          ? pendingDeveloper.splice(0).join('\n\n') + '\n\n' + item.content
          : item.content;
        out.push({
          role: 'user',
          content: item.images?.length
            ? [{ type: 'text', text }, ...item.images.map(url => ({ type: 'image_url', image_url: { url } }))]
            : text,
        });
        continue;
      }
      flushTools();
      out.push({ role: 'assistant', content: item.content });
      continue;
    }
    pendingToolItems.push(item);
  }
  flushTools();
  if (pendingDeveloper.length) {
    out.push({ role: 'user', content: pendingDeveloper.join('\n\n') });
  }
  return out;
}

export function requestBody(
  turn: AgentTurn,
  plan: boolean,
  instructions = studyInstructions,
  functions?: Functions,
  options?: { orderedItems?: InputItem[]; pageKey?: string },
) {
  if (options?.orderedItems?.length) {
    if (plan) {
      const cacheKey = options.pageKey ? 'shale-' + createHash('sha256').update(options.pageKey).digest('hex') : undefined;
      return JSON.stringify({
        model: turn.model,
        instructions,
        input: options.orderedItems.map(serializeResponsesItem),
        stream: true,
        store: false,
        ...(cacheKey ? { prompt_cache_key: cacheKey } : {}),
        ...(functions && { tools: functions.tools, include: ['reasoning.encrypted_content'] }),
        ...(turn.verbosity ? { text: { verbosity: turn.verbosity } } : {}),
        ...(turn.effort ? { reasoning: { effort: turn.effort } } : {}),
      });
    }
    return JSON.stringify({
      model: turn.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: serializeChatOrderedItems(options.orderedItems),
      ...(functions && { tools: functions.tools.map(({ type, ...fn }) => ({ type, function: fn })) }),
      ...(turn.effort ? { reasoning_effort: turn.effort } : {}),
    });
  }
  const messages = turn.messages.map(({ role, text, images }) => ({
    role, content: !images?.length ? text : plan
      ? [{ type: 'input_text', text }, ...images.map(image_url => ({ type: 'input_image', image_url }))]
      : [{ type: 'text', text }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))],
  }));
  const cacheKey = plan && options?.pageKey ? 'shale-' + createHash('sha256').update(options.pageKey).digest('hex') : undefined;
  return JSON.stringify(plan ? {
    model: turn.model, instructions, input: [...messages, ...(functions?.toolItems ?? [])], stream: true, store: false,
    ...(cacheKey ? { prompt_cache_key: cacheKey } : {}),
    ...(functions && { tools: functions.tools, include: ['reasoning.encrypted_content'] }),
    ...(turn.verbosity ? { text: { verbosity: turn.verbosity } } : {}),
    ...(turn.effort ? { reasoning: { effort: turn.effort } } : {}),
  } : {
    model: turn.model, stream: true, stream_options: { include_usage: true }, messages: [{ role: 'system', content: instructions }, ...messages, ...chatItems(functions?.toolItems ?? [])],
    ...(functions && { tools: functions.tools.map(({ type, ...fn }) => ({ type, function: fn })) }),
    ...(turn.effort ? { reasoning_effort: turn.effort } : {}),
  });
}
