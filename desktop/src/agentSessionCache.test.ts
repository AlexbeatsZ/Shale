import { createHmac } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { FunctionTool, Item } from './agentFunctions';
import { connectPlus, plus, readRouteDiagnostic } from './agentPlus';
import { MINIMAL_RESPONSES_INSTRUCTIONS, requestBody, type Transport } from './agentResponses';
import { PageSessionCache, PrefixTracker } from './agentSessionCache';
import { TurnMeter } from './agentUsage';

const baseTools: FunctionTool[] = [
  { type: 'function', name: 'read_file', description: 'read', parameters: { type: 'object' }, strict: false },
  { type: 'function', name: 'view_image', description: 'image', parameters: { type: 'object' }, strict: false },
];
const tokens = (s: string) => Math.ceil(s.length / 2);

it('preserves static developer prefix, cross-turn tool history, inline images, and delta memory across turns', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shale-session-cache-'));
  try {
    const memFileA = '06 Agents/_Memory/Topics/preferences.md';
    const memFileB = '06 Agents/_Memory/Topics/progress.md';
    await fs.mkdir(path.dirname(path.join(root, memFileA)), { recursive: true });
    await fs.writeFile(path.join(root, memFileA), '- 偏好推导细节\n- 公式带单位\n');
    await fs.writeFile(path.join(root, memFileB), '- 第24章光化学已完成\n');

    const cache = new PageSessionCache();
    const tracker = new PrefixTracker();
    const staticDeveloper = 'STATIC-SYSTEM-PROMPT';
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQUFoFAAEiAN3UvgCaAAAAAElFTkSuQmCC';

    // Turn 1
    const turn1 = await cache.build({
      page: 'v.p1',
      account: plus.id,
      model: 'pool',
      mode: 'full',
      native: true,
      staticDeveloper,
      baseTools,
      priorMessages: [],
      currentUser: { role: 'user', text: '第一问' },
      memoryItems: [{ source: memFileA, content: '- 偏好推导细节\n- 公式带单位' }],
      usedSkills: ['chem'],
      turnSkills: '## 本轮学习技能 · chem\nBODY',
      contextWindow: 64000,
      tokens,
      vaultRoot: root,
    });
    expect(turn1.prefixItems[0]).toEqual({ type: 'message', role: 'developer', content: staticDeveloper });
    expect(turn1.prefixItems[1]).toMatchObject({ type: 'message', role: 'developer', content: expect.stringContaining('偏好推导细节') });
    expect(turn1.prefixItems[2]).toEqual({ type: 'message', role: 'user', content: '第一问' });

    const turn1Tools: Item[] = [
      { type: 'reasoning', encrypted_content: 'enc-1', summary: [] },
      { type: 'message', role: 'assistant', phase: 'commentary', content: '先看课件图' },
      { type: 'function_call', call_id: 'call-1', name: 'view_image', arguments: '{"path":"a.png"}' },
      { type: 'function_call_output', call_id: 'call-1', output: '{"ok":true}' },
      { type: 'message', role: 'user', content: '图片结果', images: [png], call_id: 'call-1' },
    ];
    const req1EndItems = [...turn1.prefixItems, ...turn1Tools.map(item =>
      item.type === 'message' && item.role === 'user' ? { type: 'message' as const, role: 'user' as const, content: item.content, images: item.images } : item)];
    const diag1 = tracker.compareAndRecord('v.p1', {
      model: 'pool', effort: 'high', verbosity: 'high',
      instructions: MINIMAL_RESPONSES_INSTRUCTIONS, tools: baseTools, items: req1EndItems,
    });
    expect(diag1.changed).toEqual(['initial']);

    cache.commit({
      page: 'v.p1',
      account: plus.id,
      model: 'pool',
      mode: 'full',
      native: true,
      staticDeveloper,
      baseTools,
      discoveredTools: [],
      basePrefixCount: turn1.basePrefixCount,
      baseMessagesDigest: turn1.baseMessagesDigest,
      matchedTurns: turn1.matchedTurns,
      turn: {
        rawUserText: '第一问',
        sentUserText: '第一问',
        assistantText: '第一答',
        dynamicContext: turn1.dynamicContext,
        toolItems: turn1Tools,
        memoryLines: turn1.injectedMemoryLines,
        skillIds: turn1.injectedSkillIds,
        createdSkill: false,
      },
    });

    // Turn 2: retrieves overlapping memFileA + new memFileB, plus same skill 'chem'.
    // Prefix up through Turn 1's final tool image MUST be byte-for-byte identical,
    // and only the delta memory (memFileB) is appended before Turn 2's user message.
    const turn2 = await cache.build({
      page: 'v.p1',
      account: plus.id,
      model: 'pool',
      mode: 'full',
      native: true,
      staticDeveloper,
      baseTools,
      priorMessages: [
        { role: 'user', text: '第一问' },
        { role: 'assistant', text: '第一答' },
      ],
      currentUser: { role: 'user', text: '第二问' },
      memoryItems: [
        { source: memFileA, content: '- 偏好推导细节\n- 公式带单位' },
        { source: memFileB, content: '- 第24章光化学已完成' },
      ],
      usedSkills: ['chem'],
      turnSkills: '## 本轮学习技能 · chem\nBODY',
      contextWindow: 64000,
      tokens,
      vaultRoot: root,
    });
    expect(turn2.matchedTurns).toBe(1);
    expect(turn2.replayedPriorToolTurns).toBe(1);
    expect(turn2.priorCallIds.has('call-1')).toBe(true);
    expect(turn2.prefixItems.slice(0, req1EndItems.length)).toEqual(req1EndItems);
    expect(turn2.dynamicContext).toContain('第24章光化学已完成');
    expect(turn2.dynamicContext).not.toContain('偏好推导细节');
    expect(turn2.dynamicContext).not.toContain('BODY');

    const diag2 = tracker.compareAndRecord('v.p1', {
      model: 'pool', effort: 'high', verbosity: 'high',
      instructions: MINIMAL_RESPONSES_INSTRUCTIONS, tools: baseTools, items: turn2.prefixItems,
    });
    expect(diag2.changed).toEqual([]);
    expect(diag2.reusedItems).toBe(req1EndItems.length);

    // If user deletes/edits a previously injected fact on disk, session cache invalidates immediately.
    await fs.writeFile(path.join(root, memFileA), '- 仅保留这一条\n');
    const turn3 = await cache.build({
      page: 'v.p1',
      account: plus.id,
      model: 'pool',
      mode: 'full',
      native: true,
      staticDeveloper,
      baseTools,
      priorMessages: [
        { role: 'user', text: '第一问' },
        { role: 'assistant', text: '第一答' },
      ],
      currentUser: { role: 'user', text: '第三问' },
      memoryItems: [{ source: memFileA, content: '- 仅保留这一条' }],
      contextWindow: 64000,
      tokens,
      vaultRoot: root,
    });
    expect(turn3.matchedTurns).toBe(0);
    expect(turn3.replayedPriorToolTurns).toBe(0);
    expect(JSON.stringify(turn3.prefixItems)).not.toContain('偏好推导细节');
    expect(JSON.stringify(turn3.prefixItems)).toContain('仅保留这一条');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it('serializes ordered developer and interleaved tool items for Responses, Chat Completions, and codex-plus 0.3.68+', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'shale-ordered-plus-'));
  try {
    const file = path.join(dir, 'shale-endpoint.json');
    const secret = 'b'.repeat(64);
    await fs.writeFile(file, JSON.stringify({ port: 43129, secret, version: 1 }), { mode: 0o600 });
    const orderedItems = [
      { type: 'message' as const, role: 'developer' as const, content: 'STATIC' },
      { type: 'message' as const, role: 'user' as const, content: 'Q1' },
      { type: 'function_call' as const, call_id: 'c1', name: 'read_file', arguments: '{}' },
      { type: 'function_call_output' as const, call_id: 'c1', output: '{"ok":1}' },
      { type: 'message' as const, role: 'assistant' as const, content: 'A1' },
      { type: 'message' as const, role: 'developer' as const, content: 'DELTA' },
      { type: 'message' as const, role: 'user' as const, content: 'Q2' },
    ];
    const turn = { id: crypto.randomUUID(), account: plus.id, model: 'pool', effort: 'high', messages: [{ role: 'user' as const, text: 'Q2' }] };

    // Direct OpenAI Responses body
    const respBody = JSON.parse(requestBody(turn, true, MINIMAL_RESPONSES_INSTRUCTIONS, { tools: baseTools, toolItems: [] }, {
      orderedItems, pageKey: 'vault.page',
    }));
    expect(respBody.instructions).toBe(MINIMAL_RESPONSES_INSTRUCTIONS);
    expect(respBody.prompt_cache_key).toMatch(/^shale-[a-f0-9]{64}$/);
    expect(respBody.input[0]).toEqual({ role: 'developer', content: 'STATIC' });
    expect(respBody.input[5]).toEqual({ role: 'developer', content: 'DELTA' });

    // Chat Completions body keeps system at index 0 and folds delta developer into following user turn
    const chatBody = JSON.parse(requestBody(turn, false, MINIMAL_RESPONSES_INSTRUCTIONS, { tools: baseTools, toolItems: [] }, {
      orderedItems,
    }));
    expect(chatBody.messages[0]).toEqual({ role: 'system', content: 'STATIC' });
    expect(chatBody.messages.at(-1)).toEqual({ role: 'user', content: 'DELTA\n\nQ2' });

    // codex-plus 0.3.68+ sends items + turnId + minimal instructions
    let captured: Record<string, unknown> | undefined;
    const transport: Transport = async (url, init) => {
      const headers = new Headers(init.headers);
      if (url.endsWith('/models')) {
        const nonce = headers.get('x-shale-nonce');
        const proof = createHmac('sha256', secret).update('server:' + nonce).digest('hex');
        return Response.json({
          proof, imageInput: true, functionTools: true, assistantCommentary: true,
          developerInput: true, orderedInput: true, turnState: true,
          models: [{ id: 'pool', label: 'study', contextWindow: 16384, efforts: ['high'], subscription: true }],
        });
      }
      captured = JSON.parse(String(init.body));
      return new Response('data: {"type":"response.output_text.delta","delta":"OK"}\n\ndata: {"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":1000,"output_tokens":50,"input_tokens_details":{"cached_tokens":900}}}}\n\n',
        { headers: { 'x-shale-route': 'a'.repeat(32) + '.same.1' } });
    };
    const steps: unknown[] = [];
    const meter = new TurnMeter(step => steps.push(step));
    const connection = await connectPlus(transport, AbortSignal.timeout(3000), file);
    expect(connection.developerInput && connection.orderedInput && connection.turnState).toBe(true);
    const diagnostics: unknown[] = [];
    await connection.send(turn, 'vault.page', () => {}, 'LEGACY', { tools: baseTools, toolItems: [] },
      meter, undefined, undefined, event => diagnostics.push(event), undefined, orderedItems);
    expect(diagnostics[0]).toMatchObject({ route: { sample: 'a'.repeat(32), binding: 'same', turnStateSent: true } });
    expect(readRouteDiagnostic('a'.repeat(32) + '.same.1.extra')).toBeUndefined();
    expect(readRouteDiagnostic('a'.repeat(32) + '.account-name.1')).toBeUndefined();
    expect(readRouteDiagnostic(null)).toBeUndefined();
    expect(captured?.instructions).toBe(MINIMAL_RESPONSES_INSTRUCTIONS);
    expect(captured?.turnId).toBe(turn.id);
    expect(captured?.items).toEqual(orderedItems);
    expect(captured?.input).toBeUndefined();
    expect(steps).toEqual([{ step: 1, input: 1000, cached: 900, uncached: 100, output: 50, hitRate: 90 }]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

it('matches storage-normalized newlines only and never replays changed text, pins or another mode', async () => {
  const cache = new PageSessionCache();
  const options = { page: 'page', account: 'pool', model: 'model', mode: 'vault' as const, native: true,
    staticDeveloper: 'stable', baseTools, currentUser: { role: 'user' as const, text: '后续' }, contextWindow: 40000, tokens };
  const first = await cache.build({ ...options, priorMessages: [] });
  const commit = (sentUserText: string) => cache.commit({ ...options, ...first, discoveredTools: [],
    turn: { rawUserText: '题目\n', sentUserText, assistantText: '答\r\n案\n', toolItems: [],
      memoryLines: {}, skillIds: [], createdSkill: false } });
  commit('题目\n');
  const priorMessages = [{ role: 'user' as const, text: '题目' }, { role: 'assistant' as const, text: '答\n案' }];
  const restored = await cache.build({ ...options, priorMessages });
  expect(restored.matchedTurns).toBe(1);
  expect(restored.prefixItems[2]).toMatchObject({ content: '答\r\n案\n' });
  expect((await cache.build({ ...options, priorMessages, mode: 'machine' })).matchedTurns).toBe(0);
  expect((await cache.build({ ...options, priorMessages: [priorMessages[0], { role: 'assistant', text: '答\n改' }] })).matchedTurns).toBe(0);
  commit('引用资料\n题目\n');
  expect((await cache.build({ ...options, priorMessages })).matchedTurns).toBe(0);
});
