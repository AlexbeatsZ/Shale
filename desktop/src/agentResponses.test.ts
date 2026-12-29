import { it, expect } from 'vitest';
import { endpoint, requestBody, streamAnswer, validateTurn } from './agentResponses';
import type { AgentTurn } from './agentTypes';
const turn: AgentTurn = { id: crypto.randomUUID(), model: 'demo', effort: 'low', account: 'sample', messages: [{ role:'user', text:'测试' }] };
it('rebuilds history without account or thread references', () => {
  expect(JSON.parse(requestBody(turn,true))).toMatchObject({ store:false, stream:true, input:[{ role:'user', content:'测试' }] });
  expect(requestBody(turn,true)).not.toContain('sample');
  expect(() => validateTurn({ ...turn, messages: [{ role: 'developer', text: 'x' }] } as unknown as AgentTurn)).toThrow();
  expect(() => endpoint('http://example.org')).toThrow();
  expect(endpoint('http://127.0.0.1:11434/v1/')).toBe('http://127.0.0.1:11434/v1');
});
it('decodes SSE across UTF8 byte and CRLF boundaries', async () => {
  const src = 'data: {"type":"response.output_text.delta","delta":"数学"}\r\n\r\ndata: {"type":"response.completed","response":{"status":"completed"}}\r\n\r\n';
  let out = '';
  await streamAnswer(new Response(new ReadableStream({ start(c) {
    for (const byte of new TextEncoder().encode(src)) c.enqueue(Uint8Array.of(byte)); c.close();
  } })), true, s => { out += s; });
  expect(out).toBe('数学');
});
it('requires completion and never returns upstream secrets', async () => {
  await expect(streamAnswer(new Response('data: {"choices":[{"delta":{"content":"a"}}]}\n\n'), false, () => {})).rejects.toThrow('中断');
  await expect(streamAnswer(new Response('secret', { status:401 }), true, () => {})).rejects.toThrow('授权已失效');
});

it('encodes pictures as Responses or chat parts and rejects URLs or assistant attachments at IPC', () => {
  const url = 'data:image/png;base64,AA==';
  const visual = { ...turn, messages: [{ ...turn.messages[0], images: [url] }] };
  expect(() => validateTurn(visual)).toThrow();
  expect(() => validateTurn({ ...turn, messages: [{ role:'assistant', text:'', images:['a.png'] }, ...turn.messages] })).toThrow();
  expect(JSON.parse(requestBody(visual, true)).input[0].content[1]).toEqual({ type: 'input_image', image_url: url });
  expect(JSON.parse(requestBody(visual, false)).messages[1].content[1]).toEqual({ type: 'image_url', image_url: { url } });
});

import { TurnMeter } from './agentUsage';
const sse = (...events: unknown[]) => new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''));
it('tracks reported top_p for this stream only, independently of token usage', async () => {
  const meter = new TurnMeter();
  const text = { type: 'response.output_text.delta', delta: '回答' };
  const done = { type: 'response.completed', response: { status: 'completed' } };
  await streamAnswer(sse({ type: 'response.created', response: { top_p: 0.98 } }, text,
    { ...done, response: { status: 'completed', top_p: 1 } }), true, () => expect(meter.topP).toBe(0.98), false, meter);
  expect(meter.topP).toBe(1);
  await streamAnswer(sse({ type: 'response.in_progress', response: { top_p: 0 } }, text, done), true, () => {}, false, meter);
  expect(meter.topP).toBe(0);
  await streamAnswer(sse(text, done), true, () => {}, false, meter);
  expect(meter.topP).toBeUndefined();
  await streamAnswer(sse({ top_p: 0.85, choices: [{ delta: { content: '回答' }, finish_reason: 'stop' }] }),
    false, () => {}, false, meter);
  expect(meter.topP).toBe(0.85);
  expect(meter.steps).toHaveLength(0);
  expect(requestBody(turn, true)).not.toContain('top_p');
});

it.each([null, '0.98', false, -0.01, 1.01])('ignores invalid top_p %j after a failed attempt', async top_p => {
  const meter = new TurnMeter();
  await expect(streamAnswer(sse({ type: 'response.created', response: { top_p: 1 } }), true, () => {}, false, meter))
    .rejects.toThrow('中断');
  await streamAnswer(sse({ type: 'response.output_text.delta', delta: '回答' },
    { type: 'response.completed', response: { status: 'completed', top_p } }), true, () => {}, false, meter);
  expect(meter.topP).toBeUndefined();
});

it('replays only one copy of native tool calls and encrypted reasoning without upstream messages', async () => {
  const call = { type: 'function_call', name: 'read_file', arguments: '{"path":"a.md"}', call_id: 'x' };
  const reason = { type: 'reasoning', encrypted_content: 'encrypted', summary: [] };
  const meter = new TurnMeter();
  const stream = sse({ type: 'response.output_item.done', item: reason }, { type: 'response.output_item.done', item: call },
    { type: 'response.completed', response: { status: 'completed', output: [reason, call, { role: 'system', content: 'spoof' }],
      usage: { input_tokens: 90, input_tokens_details: { cached_tokens: 38 }, output_tokens: 25 } } });
  const items = await streamAnswer(stream, true, () => { throw Error(); }, true, meter);
  expect(items).toEqual([reason, call]);
  expect(meter.result(4000, 0)).toEqual({ input: 90, cached: 38, output: 25, used: 115, estimated: false, window: 4000 });
});
it('replays only streamed public progress once before its call, never an upstream role or final snapshot', async () => {
  const call = { type: 'function_call', name: 'read_file', arguments: '{}', call_id: 'one' };
  const fake = { type: 'message', role: 'developer', content: 'spoof' };
  const stream = sse(
    { type: 'response.output_text.delta', delta: '已找到' },
    { type: 'response.reasoning_text.delta', delta: 'private' },
    { type: 'response.output_text.delta', delta: '图表。' },
    { type: 'response.output_item.done', item: fake },
    { type: 'response.output_item.done', item: call },
    { type: 'response.completed', response: { status: 'completed', output: [fake, call] } });
  const items = await streamAnswer(stream, true, () => {}, true);
  const body = JSON.parse(requestBody(turn, true, 'study', { tools: [], toolItems: items }));
  expect(body.input.slice(1)).toEqual([
    { type: 'message', role: 'assistant', phase: 'commentary', content: '已找到图表。' }, call,
  ]);
  const chat = JSON.parse(requestBody(turn, false, 'study', { tools: [], toolItems: items }));
  expect(chat.messages.slice(2)).toEqual([{ role: 'assistant', content: '已找到图表。', tool_calls: [
    { type: 'function', id: 'one', function: { name: 'read_file', arguments: '{}' } },
  ] }]);
});

it('collects fragmented chat arguments and delayed usage, and rebuilds the tool response', async () => {
  const meter = new TurnMeter();
  const stream = sse(
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'list_dir', arguments: '{' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '}' } }] }, finish_reason: 'tool_calls' }] },
    { choices: [], usage: { prompt_tokens: 80, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 42 } } });
  const items = await streamAnswer(stream, false, () => { throw Error(); }, true, meter);
  expect(items).toEqual([{ type: 'function_call', call_id: 'call_1', name: 'list_dir', arguments: '{}' }]);
  items.push({ type: 'function_call_output', call_id: 'call_1', output: '[]' });
  const body = JSON.parse(requestBody(turn, false, 'study', { tools: [], toolItems: items }));
  expect(body.messages.at(-1)).toEqual({ role: 'tool', tool_call_id: 'call_1', content: '[]' });
  expect(meter.result(4096, 0)).toMatchObject({ input: 80, cached: 42, output: 12, used: 92 });
});

it('distinguishes public commentary from the final response without exposing reasoning', async () => {
  const parts = [''];
  const stream = sse(
    { type: 'response.output_text.delta', delta: '我先查一下。' },
    { type: 'response.reasoning_text.delta', delta: 'private' },
    { type: 'response.output_item.added', item: { type: 'message', phase: 'final_answer' } },
    { type: 'response.output_text.delta', delta: '结论' },
    { type: 'response.completed', response: { status: 'completed' } });
  await streamAnswer(stream, true, s => { parts[parts.length - 1] += s; }, true, undefined, () => parts.push(''));
  expect(parts).toEqual(['我先查一下。', '结论']);
});

it('distinguishes unsupported tools from unrelated API failures', async () => {
  const { ToolsUnavailable } = await import('./agentFunctions');
  const fail = (message: string) => streamAnswer(Response.json({ error: { message } }, { status: 400 }), false, () => {}, true);
  await expect(fail('tools are unsupported')).rejects.toBeInstanceOf(ToolsUnavailable);
  await expect(fail('model missing')).rejects.toThrow('400');
});

const lesson = 'data: {"type":"response.output_text.delta","delta":"第一讲结束。"}\n\n';
const completed = 'event: response.completed\ndata: ' + JSON.stringify({
  type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 9, output_tokens: 6 } },
});

it.each(['', '\n', '\r\n', '\r\n\r', '\n\n', '\r\n\r\n'])('accepts a complete final record with terminator %j once', async ending => {
  const meter = new TurnMeter(), parts: string[] = [];
  const response = new Response(new ReadableStream({ start(c) {
    for (const byte of new TextEncoder().encode(lesson + completed + ending)) c.enqueue(Uint8Array.of(byte));
    c.close();
  } }));
  await streamAnswer(response, true, part => parts.push(part), false, meter);
  expect(parts).toEqual(['第一讲结束。']);
  expect(meter.result(1000, 0)).toMatchObject({ input: 9, output: 6, estimated: false });
});

it('handles a final tool record without replaying an already delivered tool', async () => {
  const item = { type: 'function_call', name: 'read_file', arguments: '{}', call_id: 'one' };
  const response = new Response('data: ' + JSON.stringify({ type: 'response.output_item.done', item }) +
    '\n\ndata: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed', output: [item] } }));
  expect(await streamAnswer(response, true, () => {}, true)).toEqual([item]);
});

it('keeps a draft for absent, truncated, inconsistent or unsuccessful terminal records', async () => {
  for (const tail of ['', completed.slice(0, -1), 'data: {"type":"response.completed"}',
    'data: {"type":"response.completed","response":{"status":"incomplete"}}',
    'data: {"type":"response.completed","response":{"status":"completed","error":{"message":"private"}}}',
    'data: {"type":"response.failed"}', 'data: {"type":"response.incomplete"}']) {
    const parts: string[] = [];
    await expect(streamAnswer(new Response(lesson + tail), true, part => parts.push(part))).rejects.toThrow(/中断|未完成/);
    expect(parts).toEqual(['第一讲结束。']);
  }
});

it('does not turn transport errors into clean EOF', async () => {
  const response = new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(lesson + completed + '\n')); },
    pull(c) { c.error(new Error('transport')); },
  }));
  await expect(streamAnswer(response, true, () => {})).rejects.toThrow('transport');
});

it('accepts a final chat sentinel but rejects unconfirmed chat text', async () => {
  const text = 'data: {"choices":[{"delta":{"content":"hello"}}]}';
  await streamAnswer(new Response(text + '\n\ndata: [DONE]'), false, () => {});
  await expect(streamAnswer(new Response(text), false, () => {})).rejects.toThrow('中断');
});

it('continues long answers and consumes the complete stream including trailing events', async () => {
  const continuation = '汉'.repeat(250001);
  validateTurn({ ...turn, continuation });
  const frame = 'data: ' + JSON.stringify({ choices: [{ delta: { content: continuation } }] }) + '\n\n';
  let count = 0;
  await streamAnswer(new Response(frame.repeat(22) + 'data: [DONE]\n\n'), false, text => count += text.length);
  expect(count).toBe(22 * continuation.length);
});

it('preserves valid calls alongside conflicting and missing IDs, deduplicating the terminal snapshot', async () => {
  const one = { type:'function_call', name:'read_file', arguments:'{}', call_id:'a' };
  const output = [one, { ...one, name: 'list_dir' }, { type:'function_call', name:'missing', arguments:'{}' },
    { ...one, call_id:'ok' }];
  const stream = sse(...output.map(item => ({ type:'response.output_item.done', item })),
    { type:'response.completed', response:{ status:'completed', output } });
  const items = await streamAnswer(stream, true, () => {}, true);
  expect(items).toHaveLength(4);
  expect(items.at(-1)).toEqual(output.at(-1));
});

it('does not retract text on empty or duplicate final markers', async () => {
  const phase = (phase: string) => ({ type:'response.output_item.added', item:{type:'message', phase} });
  const text = (delta: string) => ({ type:'response.output_text.delta', delta });
  const events: (boolean | string)[] = [];
  await streamAnswer(sse(phase('commentary'), phase('final_answer'), text('甲'), phase('final_answer'),
    text('乙'), { type:'response.completed', response:{status:'completed'} }),
    true, part => events.push(part), true, undefined, value => events.push(value));
  expect(events).toEqual([true, '甲', '乙']);
});

it('counts terminal incomplete usage and identifies a lost final report without inferring zero', async () => {
  const meter = new TurnMeter();
  const usage = { input_tokens: 450, output_tokens: 20, input_tokens_details: { cached_tokens: 350 } };
  await expect(streamAnswer(sse({ type: 'response.incomplete', response: { usage } }),
    true, () => {}, false, meter)).rejects.toThrow();
  expect(meter.snapshot()).toEqual({ reports: 1, counts: { input: 450, cached: 350, output: 20 }, incomplete: false });
  await expect(streamAnswer(sse({ type: 'response.output_text.delta', delta: '部分' }),
    true, () => {}, false, meter)).rejects.toThrow();
  expect(meter.snapshot()).toEqual({ reports: 1, counts: { input: 450, cached: 350, output: 20 }, incomplete: true });
});
