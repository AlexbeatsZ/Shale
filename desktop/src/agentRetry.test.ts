import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestAnswer } from './agentRetry';
import { ContextExceeded, type Transport } from './agentResponses';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const piece = (text: string) => 'data: ' + JSON.stringify({ type: 'response.output_text.delta', delta: text }) + '\n\n';
const done = 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n';
const ok = () => new Response(piece('完成') + done);
function run(fetch: Transport, broker = true) {
  const controller = new AbortController();
  const status = vi.fn(), delta = vi.fn();
  const result = requestAnswer(fetch, 'https://example.test/responses', { method: 'POST', body: 'fixed' }, {
    broker, plan: true, tools: true, signal: controller.signal, delta, recovery: { status },
  });
  return { controller, status, result, delta };
}

it('honors Retry-After, reuses the request, and budgets HTTP and SSE separately', async () => {
  let calls = 0;
  const { result, status, delta } = run(async (_, init) => {
    expect(init.body).toBe('fixed');
    calls++;
    if (calls === 1) return new Response('', { status: 502, headers: { 'Retry-After': '2' } });
    if (calls === 2) throw Error('net::ERR_CONNECTION_RESET');
    if (calls <= 4) return new Response('', { status: 504 });
    if (calls <= 9) return new Response('');
    return ok();
  });
  await vi.advanceTimersByTimeAsync(1999);
  expect(calls).toBe(1);
  await vi.runAllTimersAsync();
  await result;
  expect(calls).toBe(10);
  expect(status).toHaveBeenCalledWith(expect.stringContaining('5/5'));
  expect(status).toHaveBeenLastCalledWith();
  expect(delta.mock.calls).toEqual([['完成']]);
});

it('does not multiply exhausted HTTP attempts by stream attempts', async () => {
  const fetch = vi.fn(async () => new Response('private', { status: 502 }));
  const check = expect(run(fetch).result).rejects.toThrow(/HTTP 502.*4 次/);
  await vi.runAllTimersAsync();
  await check;
  expect(fetch).toHaveBeenCalledTimes(5);
});

it.each([400, 401, 403, 404, 413, 422, 429])('stops on HTTP %i', async status => {
  const fetch = vi.fn(async () => new Response('private', { status }));
  await expect(run(fetch).result).rejects.toThrow();
  expect(fetch).toHaveBeenCalledOnce();
});

it('does not retry explicit broker configuration errors or context errors', async () => {
  const fetch = vi.fn(async () => new Response('', { status: 502,
    headers: { 'x-codex-plus-subscription-error': 'pool_proxy_invalid' } }));
  await expect(run(fetch).result).rejects.toThrow('网络配置无效');
  expect(fetch).toHaveBeenCalledOnce();
  const context = vi.fn(async () => Response.json({error: {code:'context_length_exceeded'}}, {status:413}));
  await expect(run(context).result).rejects.toBeInstanceOf(ContextExceeded);
  expect(context).toHaveBeenCalledOnce();
});

it('keeps the final broker error code and response detail after 5xx retries', async () => {
  const fetch = vi.fn(async () => Response.json(
    { error: { code: 'pool_stream_error', message: '上游在首帧前断开' } },
    { status: 502, headers: { 'x-codex-plus-subscription-error': 'pool_stream_error' } },
  ));
  const result = run(fetch).result;
  const check = expect(result).rejects.toThrow('上游在首帧前断开');
  await vi.runAllTimersAsync();
  await check;
  expect(fetch).toHaveBeenCalledTimes(5);
});

it('stops on a deterministic pool rejection carried only in the JSON body', async () => {
  const fetch = vi.fn(async () => Response.json(
    { error: { code: 'pool_upstream_failed', message: '上游明确拒收请求' } },
    { status: 502 },
  ));
  await expect(run(fetch).result).rejects.toThrow('上游明确拒收请求');
  expect(fetch).toHaveBeenCalledOnce();
});

it('stops immediately during a server-directed wait', async () => {
  const fetch = vi.fn(async () => new Response('', { status: 503, headers: { 'Retry-After': '90' } }));
  const { controller, result } = run(fetch);
  await vi.advanceTimersByTimeAsync(1000);
  controller.abort(Error('停止'));
  await expect(result).rejects.toThrow('停止');
  await vi.runAllTimersAsync();
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([
  ['EOF', ''],
  ['malformed ending', 'data: {'],
  ['upstream failure', 'data: {"type":"response.failed","response":{"error":{"code":"upstream_stream_error"}}}\n\n'],
  ['unfinished tool call', 'data: {"type":"response.output_item.done","item":{"type":"function_call","call_id":"a","name":"run","arguments":"{}"}}\n\n'],
])('never replays published text after %s', async (_, suffix) => {
  const fetch = vi.fn<Transport>().mockResolvedValueOnce(new Response(piece('保留') + suffix)).mockResolvedValueOnce(ok());
  const { result, delta, status } = run(fetch);
  const check = expect(result).rejects.toThrow('未自动重发');
  await vi.runAllTimersAsync();
  await check;
  expect(fetch).toHaveBeenCalledOnce();
  expect(delta.mock.calls).toEqual([['保留']]);
  expect(status).not.toHaveBeenCalled();
});

it('does not replay chat text when the connection breaks after an earlier 502', async () => {
  const fetch = vi.fn<Transport>().mockResolvedValueOnce(new Response('', {status:502}))
    .mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"正文"}}]}\n\n'));
  const delta = vi.fn();
  const result = requestAnswer(fetch, 'https://example.test', {body:'fixed'}, {
    plan:false, tools:true, signal:new AbortController().signal, delta,
  });
  const check = expect(result).rejects.toThrow('未自动重发');
  await vi.runAllTimersAsync();
  await check;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(delta.mock.calls).toEqual([['正文']]);
});

it('retries an idle request but never a user abort', async () => {
  const fetch = vi.fn<Transport>().mockImplementationOnce((_, init) => new Promise((_, reject) =>
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))).mockResolvedValueOnce(ok());
  const { result } = run(fetch);
  await vi.advanceTimersByTimeAsync(302000);
  await result;
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each(['insufficient_quota', 'invalid_prompt', 'server_is_overloaded', 'policy_violation',
  'invalid_api_key', 'usage_not_included', 'usage_limit_reached'])('stops on explicit failure %s', async code => {
  const fetch = vi.fn(async () => new Response('data: ' +
    JSON.stringify({ type: 'response.failed', response: { error: { code } } }) + '\n\n'));
  await expect(run(fetch).result).rejects.toThrow();
  expect(fetch).toHaveBeenCalledOnce();
});

it.each([
  [{ code: 'server_is_overloaded', headers: { 'Retry-After': '2' } }, 2000],
  [{ code: 'slow_down', message: 'Please try again in 750ms.' }, 750],
  [{ code: 'rate_limit_exceeded', message: 'Please try again in 1.5 seconds.' }, 1500],
] as const)('uses the stream retry advice for %j', async (error, ms) => {
  const fetch = vi.fn<Transport>().mockResolvedValueOnce(new Response('data: ' +
    JSON.stringify({ type: 'response.failed', response: { error } }) + '\n\n')).mockResolvedValueOnce(ok());
  const { result } = run(fetch);
  await vi.advanceTimersByTimeAsync(ms - 1);
  expect(fetch).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(1);
  await result;
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('recovers a provider interruption but stops at an explicit output limit', async () => {
  const incomplete = (reason: string) => new Response('data: ' + JSON.stringify({
    type: 'response.incomplete', response: { incomplete_details: { reason } },
  }) + '\n\n');
  const fetch = vi.fn<Transport>().mockResolvedValueOnce(incomplete('interrupted'))
    .mockResolvedValueOnce(incomplete('max_output_tokens'));
  const check = expect(run(fetch).result).rejects.toThrow('输出上限');
  await vi.runAllTimersAsync();
  await check;
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('diagnoses status and body-only pool codes without persisting provider text', async () => {
  const events: unknown[] = [];
  const send = async () => Response.json({ error: {code:'pool_upstream_failed', message:'private notebook'} }, {status:502});
  await expect(requestAnswer(send, 'https://example.test', {body:'private prompt'}, {
    broker:true, plan:true, tools:true, delta:vi.fn(), signal:new AbortController().signal,
    diagnose: e => events.push(e),
  })).rejects.toThrow(/502.*pool_upstream_failed.*private notebook/);
  expect(events).toContainEqual(expect.objectContaining({status:502,code:'pool_upstream_failed'}));
  expect(JSON.stringify(events)).not.toContain('private');
});

it('keeps one subscription request across long waits for headers, first text and completion', async () => {
  const controller = new AbortController(), delta = vi.fn();
  const fetch = vi.fn<Transport>(async (_, init) => {
    await vi.advanceTimersByTimeAsync(3600000);
    expect(init.signal!.aborted).toBe(false);
    return new Response(new ReadableStream({
      async start(out) {
        for (const frame of [piece('前'), piece('后'), done]) {
          await vi.advanceTimersByTimeAsync(3600000);
          expect(init.signal!.aborted).toBe(false);
          out.enqueue(new TextEncoder().encode(frame));
        }
        out.close();
      },
    }));
  });
  await requestAnswer(fetch, 'https://example.test', {body:'fixed'}, {
    broker:true, subscription:true, plan:true, tools:false, signal:controller.signal, delta,
  });
  expect(fetch).toHaveBeenCalledOnce();
  expect(delta.mock.calls).toEqual([['前'], ['后']]);
});

it('allows a manual stop during silent subscription reasoning', async () => {
  const controller = new AbortController();
  const fetch = vi.fn<Transport>(async (_, init) => new Promise((_, reject) =>
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason))));
  const result = requestAnswer(fetch, 'https://example.test', {body:'fixed'}, {
    broker:true, subscription:true, plan:true, tools:false, signal:controller.signal, delta:vi.fn(),
  });
  const check = expect(result).rejects.toThrow('手动停止');
  await vi.advanceTimersByTimeAsync(3600000);
  controller.abort(Error('手动停止'));
  await check;
  expect(fetch).toHaveBeenCalledOnce();
});

it('keeps partial text on explicit subscription failure and never resubmits it', async () => {
  const fetch = vi.fn<Transport>(async () => new Response(piece('保存') +
    'data: {"type":"response.failed","response":{"error":{"code":"upstream_stream_error"}}}\n\n'));
  const delta = vi.fn(), diagnose = vi.fn();
  await expect(requestAnswer(fetch, 'https://example.test', {body:'fixed'}, {
    broker:true, subscription:true, plan:true, tools:false, signal:new AbortController().signal, delta, diagnose,
  })).rejects.toThrow('上游连接中断');
  expect(fetch).toHaveBeenCalledOnce();
  expect(delta.mock.calls).toEqual([['保存']]);
  expect(diagnose).toHaveBeenCalledWith(expect.objectContaining({event:'partial_preserved', code:'upstream_stream_error'}));
});
