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
