import { streamAnswer, StreamInterrupted, type Transport } from './agentResponses';
import type { TurnMeter } from './agentUsage';

const requestLimit = 4, streamLimit = 5;
type Attempt = {
  signal: AbortSignal;
  plan: boolean;
  broker?: boolean;
  tools: boolean;
  meter?: TurnMeter;
  delta: (text: string) => void;
  final?: (isFinal: boolean) => void;
  recovery?: Recovery;
};
export interface Recovery {
  status: (message?: string) => void;
  replace: () => void;
}

function delay(attempt: number, after: string | null) {
  if (after) {
    const ms = /^\d+(\.\d+)?$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    if (Number.isFinite(ms)) return Math.min(2_147_483_647, Math.max(0, ms));
  }
  return Math.round(200 * 2 ** (attempt - 1) * (0.9 + Math.random() * 0.2));
}

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener('abort', stop, { once: true });
  });
}

function transient(error: unknown) {
  if (!(error instanceof Error)) return false;
  return error.name === 'TimeoutError' ||
    /network error|failed to fetch|fetch failed|net::ERR_(CONNECTION_|INTERNET_DISCONNECTED|NETWORK_CHANGED|TIMED_OUT|NAME_NOT_RESOLVED|EMPTY_RESPONSE|HTTP2_PROTOCOL_ERROR)|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i.test(error.message);
}

// One immutable POST per inference. Tool execution lives outside this loop.
export async function requestAnswer(fetch: Transport, url: string, init: RequestInit & { body: string }, opts: Attempt) {
  const { signal, recovery, plan, tools, meter, final, delta } = opts;
  let requests = 0, streams = 0, published = false;
  try {
    for (;;) {
      signal.throwIfAborted();
      const idle = new AbortController();
      const timer = setTimeout(() => idle.abort(), 300_000);
      let response: Response | undefined;
      let reason: string, after: string | null = null, attempt: number, limit: number;
      try {
        response = await fetch(url, { ...init, signal: AbortSignal.any([signal, idle.signal]) });
        signal.throwIfAborted();
        timer.refresh();
        const status = response.status;
        const code = opts.broker && response.headers.get('x-codex-plus-subscription-error');
        if (code === 'pool_disabled') throw Error('codex-plus 账户池或所选模型已停用。');
        if (code === 'pool_proxy_invalid') throw Error('codex-plus 账户池网络配置无效。');
        if (opts.broker && ([401, 404].includes(status) || (status === 422 && !tools)))
          throw Error('codex-plus 服务或模型已变化，请刷新服务。');
        if (status === 408 || status >= 500) {
          void response.body?.cancel().catch(() => {});
          if (requests >= requestLimit) throw Error('模型请求失败（HTTP ' + status + '），已重试 ' + requests + ' 次。');
          after = response.headers.get('retry-after');
          reason = 'HTTP ' + status;
          attempt = ++requests;
          limit = requestLimit;
        } else {
          // A replacement stream may fail too. Keep the original draft visible
          // and durable until a complete replacement (including calls) exists.
          if (!published && (requests || streams)) recovery?.status();
          const replacement: (string | boolean)[] | undefined = published ? [] : undefined;
          const emit = (part: string | boolean) => {
            published = true;
            if (typeof part === 'string') delta(part);
            else final?.(part);
          };
          const receive = (part: string | boolean) => {
            if (!replacement) return emit(part);
            const last = replacement.length - 1;
            if (typeof part === 'string' && typeof replacement[last] === 'string') replacement[last] += part;
            else replacement.push(part);
          };
          const items = await streamAnswer(response, plan, receive, tools, meter, receive, () => timer.refresh());
          signal.throwIfAborted();
          if (replacement) {
            recovery?.replace();
            for (const part of replacement) emit(part);
          }
          return items;
        }
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof StreamInterrupted || (idle.signal.aborted && response?.ok)) {
          if (streams >= streamLimit) throw Error('回答中断，未收到完整结束事件。已重连 ' + streams + ' 次。');
          reason = idle.signal.aborted ? '响应超时' : '回答中断';
          after = error instanceof StreamInterrupted ? error.retryAfter : null;
          attempt = ++streams;
          limit = streamLimit;
        } else if (!response && (idle.signal.aborted || transient(error))) {
          if (requests >= requestLimit) throw Error('模型连接失败，已重试 ' + requests + ' 次。');
          reason = '连接失败';
          attempt = ++requests;
          limit = requestLimit;
        } else throw error;
      } finally { clearTimeout(timer); }
      const ms = delay(attempt, after);
      recovery?.status(reason + '，自动重连 ' + attempt + '/' + limit + (ms >= 2000 ? '（等待 ' + Math.ceil(ms / 1000) + ' 秒）' : ''));
      await wait(ms, signal);
      if (ms >= 2000) recovery?.status(reason + '，自动重连 ' + attempt + '/' + limit);
    }
  } finally {
    if (streams || requests) recovery?.status();
  }
}
