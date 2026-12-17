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
