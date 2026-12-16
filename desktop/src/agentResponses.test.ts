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
