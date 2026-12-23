import { createHmac } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { connectPlus, external, plus } from './agentPlus';
import { ContextExceeded, type Transport } from './agentResponses';
import { studyInstructions } from './agentTypes';
import { pageContext } from './agentContext';

async function fixture(run: (file: string, secret: string) => Promise<void>) {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, 'plus-test-'));
  const file = path.join(dir, 'shale-endpoint.json'), secret = 'a'.repeat(64);
  try {
    await fs.writeFile(file, JSON.stringify({port: 43121, secret, version:1}), {mode:0o600});
    await run(file,secret);
  } finally { await fs.rm(dir, {recursive:true,force:true}); }
}

it('rejects stale discovery without disclosing the secret or page', () => fixture(async (file,secret) => {
  const transport: Transport = async (url, init) => {
    expect(url).toBe('http://127.0.0.1:43121/shale/v1/models');
    expect(init.redirect).toBe('error');
    expect(JSON.stringify(init)).not.toContain(secret);
    expect(init.body).toBeUndefined();
    return Response.json({models:[],proof:'stale'});
  };
  await expect(connectPlus(transport, AbortSignal.timeout(3000),file)).rejects.toThrow('无法连接');
}));

it('retains one page identity across compaction, excludes developer tools, and keeps external billing separate', () =>
  fixture(async (file,secret) => {
    const calls: {page:string; input:{role:string;content:string}[]}[] = [];
    const signal = AbortSignal.timeout(10000);
    let overflow = false;
    const transport: Transport = async (url, init) => {
      const headers = new Headers(init.headers);
      if (url.endsWith('/models')) {
        const h = (side:string) => createHmac('sha256',secret).update(side+':'+headers.get('x-shale-nonce')).digest('hex');
        expect(headers.get('Authorization')).toBe('Bearer '+h('client'));
        return Response.json({proof:h('server'),models:[
          {id:'pool',label:'study',contextWindow:4096,efforts:['high'],subscription:true,verbosity:true},
          {id:'api',label:'external',contextWindow:4096,efforts:[],subscription:false},
        ]});
      }
      if (overflow) return Response.json({error:{code:'context_length_exceeded'}},{status:413});
      const body = JSON.parse(String(init.body));
      expect(body.instructions).toBe(studyInstructions);
      expect(body.verbosity).toBe('high');
      expect(body.page).toMatch(/^[0-9a-f]{64}$/);
      expect(body.input.every((m:{role:string}) => ['user','assistant'].includes(m.role))).toBe(true);
      expect(Object.keys(body).sort()).toEqual(['effort','input','instructions','model','page','verbosity']);
      calls.push(body);
      return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n');
    };
    const c=await connectPlus(transport,signal,file);
    const turn={id:crypto.randomUUID(),account:plus.id,model:'pool',effort:'high',messages:[{role:'user' as const,text:'本轮图钉'}]};
    const {messages}=await pageContext([...Array.from({length:50},()=>({role:'user' as const,text:'波函数'.repeat(90)})),...turn.messages],{
      signal,contextWindow:4096,read:async()=>undefined,save:async()=>{},progress:()=>{},
      summarize:async text=>{
        let summary='';
        await c.send({...turn,messages:[{role:'user',text}]},'vault.page',s=>{summary+=s;});
        return summary;
      },
    });
    await c.send({...turn,messages},'vault.page',()=>{});
    expect(calls.length).toBeGreaterThan(1);
    expect(new Set(calls.map(c=>c.page)).size).toBe(1);
    expect(JSON.stringify(calls.slice(0,-1))).not.toContain('本轮图钉');
    expect(calls.at(-1)?.input.at(-1)?.content).toBe('本轮图钉');
    await expect(c.send({...turn,account:external.id},'vault.page',()=>{})).rejects.toThrow('模型配置');
    overflow=true;
    await expect(c.send(turn,'vault.page',()=>{})).rejects.toBeInstanceOf(ContextExceeded);
  }));

it('sends rendered pages through the existing image input separately from tool history', () =>
  fixture(async (file, secret) => {
    const image = 'data:image/jpeg;base64,/9j/AA==';
    const transport: Transport = async (url, init) => {
      if (url.endsWith('/models')) {
        const nonce = new Headers(init.headers).get('x-shale-nonce');
        const proof = createHmac('sha256', secret).update('server:' + nonce).digest('hex');
        return Response.json({ proof, imageInput: true, functionTools: true,
          models: [{ id: 'pool', label: 'study', contextWindow: 16384, efforts: [], subscription: true }] });
      }
      const body = JSON.parse(String(init.body));
      expect(body.input.at(-1)).toEqual({ role: 'user', content: 'sample.pdf 第 2 页', images: [image] });
      expect(JSON.stringify(body.toolItems)).not.toContain('base64');
      return new Response('data: {"type":"response.output_text.delta","delta":"ok"}\n\ndata: {"type":"response.completed","response":{"status":"completed"}}\n\n');
    };
    const connection = await connectPlus(transport, AbortSignal.timeout(3000), file);
    expect(connection.imageInput && connection.functionTools).toBe(true);
    await connection.send({ id: 't', account: plus.id, model: 'pool', effort: '', messages: [
      { role: 'user', text: '请看这张图' }, { role: 'user', text: 'sample.pdf 第 2 页', images: [image] },
    ] }, 'vault.page', () => {}, 'study', {
      tools: [{ type: 'function', name: 'view_document', description: 'PDF', strict: false, parameters: { type: 'object' } }],
      toolItems: [{ type: 'function_call', call_id: 'a', name: 'view_document', arguments: '{"pages":[2]}' },
        { type: 'function_call_output', call_id: 'a', output: '{"pages":[2]}' }],
    });
  }));

it('shares only fixed model-test actions with a verified broker and never retries a lost start', () => fixture(async (file, secret) => {
  const { testRequest } = await import('./agentModelTest');
  const start = testRequest.parse({ action: 'start', model: 'gpt-6.3-astra', sources: ['b'.repeat(64)], rounds: 1, effort: 'high' });
  expect(testRequest.safeParse({ ...start, sources: [] }).success).toBe(false);
  expect(testRequest.safeParse({ ...start, prompt: 'notes' }).success).toBe(false);
  expect(testRequest.safeParse({ action: 'accounts/list' }).success).toBe(false);
  let calls = 0, supported = false;
  const transport: Transport = async (url, init) => {
    const headers = new Headers(init.headers);
    if (url.endsWith('/models')) return Response.json({ models: [], modelTest: supported,
      proof: createHmac('sha256', secret).update('server:' + headers.get('x-shale-nonce')).digest('hex') });
    expect(url).toBe('http://127.0.0.1:43121/shale/v1/model-test');
    expect(headers.get('authorization')).toBe('Bearer ' + secret);
    expect(init.redirect).toBe('error');
    calls++;
    if (JSON.parse(String(init.body)).action === 'overview')
      return Response.json({ sources: [], history: [], running: null, private: 'redact' });
    expect(JSON.parse(String(init.body))).toEqual(start);
    throw Error('lost');
  };
  const connect = () => connectPlus(transport, AbortSignal.timeout(3000), file);
  await expect((await connect()).modelTest(start)).rejects.toThrow('0.3.55');
  expect(calls).toBe(0);
  supported = true;
  const broker = await connect();
  expect(await broker.modelTest({ action: 'overview' })).toEqual({ sources: [], history: [], running: null });
  await expect(broker.modelTest(start)).rejects.toThrow('无法确认是否启动');
  expect(calls).toBe(2);
}));

it('gates and parses astraCheck actions with the verified broker', () => fixture(async (file, secret) => {
  const { testRequest } = await import('./agentModelTest');
  const check = testRequest.parse({ action: 'astraCheck', account: 'c'.repeat(64), batch: true });
  expect(testRequest.safeParse({ action: 'astraCheck', account: 'short' }).success).toBe(false);
  let astraSupported = false;
  let status = 200;
  const transport: Transport = async (url, init) => {
    const headers = new Headers(init.headers);
    if (url.endsWith('/models')) return Response.json({
      models: [], modelTest: true, astraCheck: astraSupported,
      proof: createHmac('sha256', secret).update('server:' + headers.get('x-shale-nonce')).digest('hex'),
    });
    expect(url).toBe('http://127.0.0.1:43121/shale/v1/model-test');
    expect(JSON.parse(String(init.body))).toEqual(check);
    if (status !== 200) return new Response('{}', { status });
    return Response.json({
      status: 'ok', model: 'gpt-6.3-astra',
      topP: { status: 'ok', value: 1 },
      audio: { status: 'rejected', http: 200, stream: true },
    });
  };
  const connect = () => connectPlus(transport, AbortSignal.timeout(3000), file);
  await expect((await connect()).modelTest(check)).rejects.toThrow('Astra 快测');
  astraSupported = true;
  const broker = await connect();
  expect(await broker.modelTest(check)).toEqual({
    status: 'ok', model: 'gpt-6.3-astra',
    topP: { status: 'ok', value: 1 },
    audio: { status: 'rejected', http: 200, stream: true },
  });
  status = 409;
  await expect(broker.modelTest(check)).rejects.toThrow('账户列表已变化');
}));
