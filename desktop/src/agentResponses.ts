import { studyInstructions, type AgentTurn } from './agentTypes';
export const openAI = 'https://api.openai.com/v1';
export const permission = 'chatgpt.tokens.use.direct';
export type Transport = (url: string, init: RequestInit) => Promise<Response>;

export function endpoint(url: string) {
  const u = new URL(url);
  if (u.username || u.password || u.search || u.hash ||
    (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))))
    throw Error('请使用 HTTPS 或本机回环地址。');
  return u.href.replace(/\/+$/, '');
}

export function validateTurn(request: AgentTurn) {
  if (!request || !/^[\da-f-]{36}$/.test(request.id) || typeof request.model !== 'string' ||
      !request.model.trim() || request.model.length > 250 || typeof request.effort !== 'string' ||
      (request.verbosity !== undefined && !['low', 'medium', 'high'].includes(request.verbosity)) ||
      !/^[\w-]{0,32}$/.test(request.effort) || !Array.isArray(request.messages) || !request.messages.length ||
      request.messages.at(-1)?.role !== 'user' ||
      request.messages.some(x => !['user', 'assistant'].includes(x.role) || typeof x.text !== 'string' ||
        (x.images !== undefined && (x.role !== 'user' || !Array.isArray(x.images) ||
          x.images.some(name => typeof name !== 'string' || !name || name.length > 4096 || name.includes(':'))))) ||
      request.messages.reduce((sum, x) => sum + x.text.length, 0) > 16000000)
    throw Error('请检查模型、消息和上下文长度。');
}
export class ContextExceeded extends Error {
  constructor() { super('模型上下文窗口不足，请缩小固定资料或换用更大窗口。'); }
}
export async function streamAnswer(response: Response, plan: boolean, delta: (s: string) => void) {
  if (!response.ok || !response.body) {
    if (response.status === 400 || response.status === 413) {
      const data = await response.json().catch(() => null);
      if (data?.error?.code === 'context_length_exceeded' || data?.error?.type === 'context_length_exceeded')
        throw new ContextExceeded();
    }
    if (response.status === 429) throw Error('当前账号达到限额，请稍后再试。');
    if (response.status === 403) throw Error('当前账号或工作区未获此模型的使用权限。');
    if (response.status === 401) throw Error('授权已失效，请重新登录。');
    throw Error('模型请求失败（HTTP ' + response.status + '）');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let rest = '', total = 0, emitted = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 16000000) throw Error('回答超出大小限制。');
      rest += decoder.decode(value, { stream: true });
      for (;;) {
        const sep = /\r?\n\r?\n/.exec(rest);
        if (!sep) break;
        const data = rest.slice(0, sep.index).split(/\r?\n/).filter(s => s.startsWith('data:')).map(s => s.slice(5).trimStart()).join('\n').trim();
        rest = rest.slice(sep.index + sep[0].length);
        if (!data) continue;
        if (!plan && data === '[DONE]' && emitted) return;
        let event;
        try { event = JSON.parse(data); } catch { throw Error('无法解析模型事件。'); }
        if ((event.error ?? event.response?.error)?.code === 'context_length_exceeded') throw new ContextExceeded();
        if (event.error || ['error', 'response.failed', 'response.incomplete'].includes(event.type)) throw Error('模型未完成回答。');
        if (plan && event.type === 'response.completed' && emitted && event.response?.status === 'completed') return;
        const piece = plan ? event.type === 'response.output_text.delta' ? event.delta : null : event.choices?.[0]?.delta?.content;
        if (typeof piece === 'string' && piece.length) {
          emitted += piece.length;
          if (emitted > 250000) throw Error('回答过长，已停止。');
          delta(piece);
        }
        if (!plan && emitted && event.choices?.[0]?.finish_reason === 'stop') return;
        if (!plan && event.choices?.[0]?.finish_reason) throw Error('模型未完成回答。');
      }
    }
    throw Error('回答中断，未收到完整结束事件。');
  } finally { await reader.cancel().catch(() => {}); }
}
export function requestBody(turn: AgentTurn, plan: boolean, instructions = studyInstructions) {
  const messages = turn.messages.map(({ role, text, images }) => ({
    role, content: !images?.length ? text : plan
      ? [{ type: 'input_text', text }, ...images.map(image_url => ({ type: 'input_image', image_url }))]
      : [{ type: 'text', text }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))],
  }));
  return JSON.stringify(plan ? {
    model: turn.model, instructions, input: messages, stream: true, store: false,
    ...(turn.effort ? { reasoning: { effort: turn.effort } } : {}),
  } : {
    model: turn.model, stream: true, messages: [{ role: 'system', content: instructions }, ...messages],
    ...(turn.effort ? { reasoning_effort: turn.effort } : {}),
  });
}
