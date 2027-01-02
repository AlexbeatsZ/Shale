import { ContextExceeded, streamAnswer, StreamInterrupted, UpstreamInterrupted, type Transport } from './agentResponses';
import type { TurnMeter } from './agentUsage';

const requestLimit = 4, streamLimit = 5;
export class PartialAnswerInterrupted extends Error {
  constructor(readonly upstream: boolean) {
    super(upstream ? '上游连接中断。' : '已收到部分内容，但未收到完整结束事件。为避免重复计费，未自动重发。');
  }
}
export interface RouteDiagnostic {
  sample: string;
  binding: 'same' | 'changed' | 'new';
  turnStateSent: boolean;
}
export interface RequestDiagnostic {
  route?: RouteDiagnostic;
  event: 'response' | 'error' | 'retry' | 'partial_preserved'; status?: number; code?: string; attempt: number; delayMs?: number;
}
type Attempt = {
  signal: AbortSignal;
  plan: boolean;
  broker?: boolean;
  subscription?: boolean;
  tools: boolean;
  meter?: TurnMeter;
  delta: (text: string) => void;
  final?: (isFinal: boolean) => void;
  recovery?: Recovery;
  diagnose?: (event: RequestDiagnostic) => void;
};
export interface Recovery {
  status: (message?: string) => void;
}

function delay(attempt: number, after: string | null) {
  if (after) {
    const ms = /^\d+(\.\d+)?$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now();
    if (Number.isFinite(ms)) return Math.min(120_000, Math.max(0, ms));
  }
  return Math.round(1000 * 2 ** (attempt - 1) * (0.9 + Math.random() * 0.2));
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

// Read a bounded excerpt once. Avoid cloning a streaming 5xx body and retaining the other branch.
async function readFailure(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return;
  let text = '';
  const decoder = new TextDecoder();
  try {
    while (text.length < 8192) {
      const { done, value } = await reader.read();
      if (done) { text += decoder.decode(); break; }
      text += decoder.decode(value.subarray(0, 8192), { stream: true });
    }
  } catch { /* The status still determines the retry budget. */ }
  finally { void reader.cancel().catch(() => {}); }
  let code: unknown, detail: unknown;
  try {
    const data = JSON.parse(text);
    code = data?.error?.code ?? data?.error?.type;
    detail = data?.error?.message ?? data?.message;
  } catch { detail = text; }
  return { code: typeof code === 'string' ? code : undefined,
    detail: typeof detail === 'string' ? detail.trim().slice(0, 1000) : '' };
}

// One immutable POST per inference. Tool execution lives outside this loop.
export async function requestAnswer(fetch: Transport, url: string, init: RequestInit & { body: string }, opts: Attempt) {
  const { signal, recovery, plan, tools, meter, final, delta, diagnose } = opts;
  let requests = 0, streams = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      let receivedText = false;
      const idle = new AbortController();
      // A subscription can legitimately stay silent while reasoning. Keep the
      // caller signal attached throughout, including before response headers.
      const timer = opts.subscription ? undefined : setTimeout(() => idle.abort(), 300_000);
      let response: Response | undefined;
      let reason: string, after: string | null = null, attempt: number, limit: number;
      try {
        response = await fetch(url, { ...init, signal: AbortSignal.any([signal, idle.signal]) });
        signal.throwIfAborted();
        timer?.refresh();
        const status = response.status;
        const errorHeader = opts.broker ? response.headers.get('x-codex-plus-subscription-error') : null;
        const retryable = status === 408 || status >= 500;
        const failure = retryable ? await readFailure(response) : undefined;
        signal.throwIfAborted();
        const code = errorHeader || failure?.code;
        const detail = failure?.detail;
        // Never copy headers, provider messages, response bodies or arbitrary error codes to disk.
        const diagnosticCode = code && /^(pool_(disabled|proxy_invalid|upstream_failed|invalid_response|network_error|stream_error|compaction_v2_required)|context_length_exceeded|server_error|upstream_stream_error|rate_limit_exceeded)$/.test(code)
          ? code : undefined;
        diagnose?.({ event: 'response', status, code: diagnosticCode, attempt: requests + streams + 1 });
        const summary = 'HTTP ' + status + (diagnosticCode ? ' · ' + diagnosticCode : '');
        if (code === 'pool_disabled') throw Error('codex-plus 账户池或所选模型已停用。');
        if (code === 'pool_proxy_invalid') throw Error('codex-plus 账户池网络配置无效。');
        if (code === 'pool_upstream_failed' || code === 'pool_invalid_response')
          throw Error('codex-plus 账户池请求失败（' + summary + '）' + (detail ? '：' + detail : '。'));
        if (opts.broker && [401, 404].includes(status)) throw Error('codex-plus 服务或模型已变化，请刷新服务。');
        if (retryable) {
          if (code === 'context_length_exceeded') throw new ContextExceeded();
          if (requests >= requestLimit) {
            const reason = code === 'pool_network_error' || code === 'pool_stream_error'
              ? 'codex-plus 账户池暂时不可用' : '模型请求失败';
            throw Error(reason + '（' + summary + '），已重试 ' + requests + ' 次。' + (detail ? ' ' + detail : ''));
          }
          after = response.headers.get('retry-after');
          reason = 'HTTP ' + status;
          attempt = ++requests;
          limit = requestLimit;
        } else {
          if (requests || streams) recovery?.status();
          // A repeated POST generates a new answer and can incur new usage.
          // The manual continuation path owns any text we have already received.
          const items = await streamAnswer(response, plan, text => {
            receivedText = true;
            delta(text);
          }, tools, meter, final, () => timer?.refresh());
          signal.throwIfAborted();
          return items;
        }
      } catch (error) {
        signal.throwIfAborted();
        diagnose?.({ event: 'error', attempt: requests + streams + 1 });
        if (error instanceof StreamInterrupted || (idle.signal.aborted && response?.ok)) {
          if (receivedText) {
            const upstream = !!opts.subscription && error instanceof UpstreamInterrupted;
            diagnose?.({ event: 'partial_preserved', attempt: requests + streams + 1,
              ...(upstream && {code: 'upstream_stream_error'}) });
            throw new PartialAnswerInterrupted(upstream);
          }
          if (streams >= streamLimit) throw Error('回答中断，未收到完整结束事件。已重连 ' + streams + ' 次。');
          reason = idle.signal.aborted ? '响应超时' : '回答中断';
          after = error instanceof StreamInterrupted ? error.retryAfter : null;
          attempt = ++streams;
          limit = streamLimit;
        } else if (!response && (idle.signal.aborted || transient(error))) {
          if (requests >= requestLimit) throw Error('模型连接失败，已重试 ' + requests + ' 次。' + (error instanceof Error ? ' ' + error.message : ''));
          reason = '连接失败';
          attempt = ++requests;
          limit = requestLimit;
        } else throw error;
      } finally { clearTimeout(timer); }
      const ms = delay(attempt, after);
      diagnose?.({ event: 'retry', delayMs: ms, attempt });
      recovery?.status(reason + '，自动重连 ' + attempt + '/' + limit + (ms >= 2000 ? '（等待 ' + Math.ceil(ms / 1000) + ' 秒）' : ''));
      await wait(ms, signal);
      if (ms >= 2000) recovery?.status(reason + '，自动重连 ' + attempt + '/' + limit);
    }
  } finally {
    if (streams || requests) recovery?.status();
  }
}
