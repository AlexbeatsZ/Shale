import { expect, it, vi } from 'vitest';
import { pageContext, type ContextOptions, type PageSummary } from './agentContext';
import type { AgentInput } from './agentTypes';
import { ContextExceeded, streamAnswer, validateTurn } from './agentResponses';

const history = (count: number, length: number): AgentInput[] =>
  Array.from({ length: count }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user', text: '消息-' + i + '。' + '量子态演化。'.repeat(length),
  }));
function setup() {
  let saved: PageSummary | undefined;
  const warning = vi.fn();
  const options: ContextOptions = {
    contextWindow: 4096, signal: new AbortController().signal,
    read: async () => saved, save: async s => { saved = s; },
    summarize: vi.fn(async () => '最初约定：能量平移量为 c。'), progress: vi.fn(), warning,
  };
  return { options, cache: () => saved, warning };
}

it('keeps more than 100 messages and 64000 characters in original order when they fit', async () => {
  const { options } = setup();
  const messages = history(121, 100);
  messages[1].text += '<|endoftext|>';
  validateTurn({ id: crypto.randomUUID(), model: 'study', account: 'x', effort: '', messages });
  options.contextWindow = 240000;
  const prepared = await pageContext(messages, options);
  expect(prepared.messages).toBe(messages);
  expect(options.summarize).not.toHaveBeenCalled();
});

it('forces a summary for fitting history while leaving the first turn unchanged', async () => {
  const { options } = setup();
  const first = [{ role: 'user' as const, text: '第一问' }];
  expect((await pageContext(first, { ...options, force: true })).compressed).toBe(0);
  const messages = history(5, 12);
  const prepared = await pageContext(messages, { ...options, contextWindow: 240000, force: true });
  expect(prepared.compressed).toBeGreaterThan(0);
  expect(options.summarize).toHaveBeenCalled();
});

it('covers the entire prefix in order, caches it across accounts, invalidates edits, and restores raw context on a larger model', async () => {
  const { options, cache } = setup();
  const messages = history(61, 22);
  const first = await pageContext(messages, options);
  const count = first.compressed;
  expect(count).toBeGreaterThan(2);
  expect(count % 2).toBe(0);
  expect(first.messages.slice(2)).toEqual(messages.slice(count));
  expect(first.messages.at(-1)).toEqual(messages.at(-1));
  expect(first.messages.at(-3)).toEqual(messages.at(-3));
  const calls = vi.mocked(options.summarize).mock.calls;
  expect(calls.length).toBeGreaterThan(1);
  expect(calls[1][0]).toContain('最初约定');
  expect(calls.map(([prompt]) => prompt).join('').match(/消息-\d+。/g))
    .toEqual(messages.slice(0, count).map((_, i) => '消息-' + i + '。'));
  expect(cache()?.count).toBe(count);
  const previous = calls.length;
  const extra = [...messages, { role: 'assistant' as const, text: '解答' }, { role: 'user' as const, text: '问题' }];
  expect((await pageContext(extra, { ...options })).compressed).toBe(count);
  expect(calls.length).toBe(previous);
  const longer = [...extra.slice(0, -1), ...history(19, 20).map(m => ({ ...m, text: m.text.replace("消息-", "新增-") }))];
  expect((await pageContext(longer, options)).compressed).toBeGreaterThan(count);
  expect(calls[previous][0]).toContain('最初约定');
  expect(calls[previous][0]).not.toContain('消息-0。');
  longer[0] = { role: 'user', text: '新约定' };
  await pageContext(longer, options);
  expect(calls.some(([s]) => s.includes('新约定'))).toBe(true);
  expect((await pageContext(longer, { ...options, contextWindow: 128000 })).messages).toBe(longer);
});

it('splits a single oversized message and keeps the question and pins out of summarization', async () => {
  const { options } = setup();
  const text = '开始' + '波函数🧪'.repeat(1800) + '结束';
  const prepared = await pageContext([{ role: 'user', text: '先前问题' }, { role: 'assistant', text },
    { role: 'user', text: '本轮固定资料' }], options);
  expect(prepared.compressed).toBe(2);
  const prompts = vi.mocked(options.summarize).mock.calls.map(([p]) => p).join('');
  expect(prompts).toContain('开始');
  expect(prompts).toContain('结束');
  expect(prompts).not.toContain('本轮固定资料');
  expect(prepared.messages.at(-1)?.text).toBe('本轮固定资料');
});

it('falls back on invalid summaries while still failing closed on cancellation and explicit overflow', async () => {
  const { options, cache } = setup();
  await expect(pageContext(history(1, 5000), options)).rejects.toThrow('窗口');
  const messages = history(25, 45);
  await expect(pageContext(messages, { ...options, summarize: async () => '' })).resolves.toMatchObject({ compressed: expect.any(Number) });
  const stop = new AbortController();
  await expect(pageContext(messages, { ...options, signal: stop.signal, force: true, summarize: async () => {
    stop.abort(); return '不应保存的内容';
  } })).rejects.toThrow();
  expect(cache()).toBeUndefined();
  await expect(streamAnswer(Response.json({ error: { code: 'context_length_exceeded' } }, { status: 400 }), false, () => {}))
    .rejects.toBeInstanceOf(ContextExceeded);
});

it('rebuilds summaries after prompt edits and rejects prompts that exhaust the window', async () => {
  const { options } = setup();
  const messages = history(55, 40);
  await pageContext(messages, options);
  const summarize = vi.fn(async () => '修订摘要');
  await pageContext(messages, { ...options, summarize, compaction: '只留结论，限制 {{maxTokens}} tokens' });
  expect(summarize).toHaveBeenCalledWith(expect.stringContaining('只留结论，限制'));
  summarize.mockClear();
  await pageContext(messages, { ...options, summarize, compaction: '只留结论，限制 {{maxTokens}} tokens', instructions: '新教学方式' });
  expect(summarize).not.toHaveBeenCalled();
  await expect(pageContext(messages, { ...options, compaction: '长文本'.repeat(4000) })).resolves.toMatchObject({ compressed: expect.any(Number) });
  await expect(pageContext(messages, { ...options, instructions: '长文本'.repeat(4000) })).rejects.toThrow('学习提示词');
});

it('keeps referenced pictures in context without a byte-based preflight limit', async () => {
  const { options } = setup();
  options.contextWindow = 120000;
  const messages = history(3, 2);
  messages[0].images = ['a.png'];
  messages[2].images = ['b.png'];
  const entry = { size: 11 * 1024 * 1024, mtimeMs: 1 };
  options.imageInfo = new Map([['a.png', entry], ['b.png', entry]]);
  const first = await pageContext(messages, options);
  expect(first.compressed).toBe(0);
  expect(first.messages).toBe(messages);
  expect(options.summarize).not.toHaveBeenCalled();
  messages[2].images.push('a.png');
  const prepared = await pageContext(messages, options);
  expect(prepared.messages.at(-1)?.images).toEqual(['b.png', 'a.png']);
});

it('uses editable compression templates, validates placeholders and invalidates summaries when templates change', async () => {
  const { options, warning } = setup();
  const messages = history(41, 30);
  messages[0].text = '用户原文 {{records}} 和 {{summary}}';
  options.compaction = '保留问题';
  options.contextTemplates = {
    'Instructions/Summary.md': '前文摘要，仅供参考。',
    'Instructions/CompactionLimit.md': '最多 {{maxTokens}} 个标记。',
    'Instructions/CompactionRecords.md': 'A {{summary}} B {{records}}',
    'Instructions/CompactionLabels.md': '[提问]\n[回答]\n[图]',
  };
  options.summarize = vi.fn(async () => '摘要原文 {{records}}');
  const first = await pageContext(messages, options);
  const calls = vi.mocked(options.summarize).mock.calls;
  expect(calls[0][0]).toMatch(/^保留问题\n最多 \d+ 个标记。\nA  B /);
  expect(calls[0][0]).toContain('[提问]\n用户原文 {{records}} 和 {{summary}}');
  expect(calls[0][0]).toContain('[回答]\n消息-1');
  expect(calls[1][0]).toContain('A 摘要原文 {{records}} B');
  expect(first.messages[0].text.startsWith('前文摘要，仅供参考。')).toBe(true);
  expect(first.messages[0].text).toContain('用户原话');
  const initial = calls.length;
  options.contextTemplates['Instructions/CompactionRecords.md'] = 'C {{summary}} D {{records}}';
  await pageContext(messages, options);
  expect(calls.length).toBeGreaterThan(initial);
  expect(calls[initial][0]).toContain('C  D');
  options.contextTemplates['Instructions/CompactionRecords.md'] = '{{records}} {{records}}';
  await expect(pageContext(messages, options)).resolves.toMatchObject({ compressed: expect.any(Number) });
  expect(warning).toHaveBeenCalledWith(expect.stringContaining('压缩记录模板'));
  options.contextTemplates['Instructions/CompactionLimit.md'] = '缺少长度';
  await expect(pageContext(messages, options)).resolves.toMatchObject({ compressed: expect.any(Number) });
});

it('compresses even a single complete exchange on /compact', async () => {
  const { options } = setup();
  const messages = history(3, 2);
  const result = await pageContext(messages, { ...options, force: true });
  expect(result.compressed).toBe(2);
  expect(result.messages.at(-1)).toEqual(messages[2]);
});

it('never saves a second-pass summary after cancellation', async () => {
  const { options, cache } = setup();
  const stop = new AbortController();
  const summarize = vi.fn().mockResolvedValueOnce('甲'.repeat(1400)).mockImplementationOnce(async () => {
    stop.abort(Error('停止')); return '过期';
  });
  await expect(pageContext(history(5, 3), { ...options, force: true, signal: stop.signal, summarize })).rejects.toThrow('停止');
  expect(summarize).toHaveBeenCalledTimes(2);
  expect(cache()).toBeUndefined();
});

it('retains previous blocks on local fallback and bounds mixed-density head and tail in tokens', async () => {
  const { options, cache, warning } = setup();
  const messages = history(23, 50);
  messages[0].text = '最初约定' + ' x'.repeat(500);
  messages[21].text = ' x'.repeat(1100) + '🧪'.repeat(800) + '末尾结论';
  const result = await pageContext(messages, { ...options, force: true, summarize: async () => { throw Error('private note'); } });
  expect(result.messages[1].text).toMatch(/最初约定[\s\S]*末尾结论/);
  expect(result.messages[1].text).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(JSON.stringify(warning.mock.calls)).not.toContain('private note');
  expect(cache()).toBeUndefined();
});

it('keeps the current summary in memory when the encrypted cache cannot be saved', async () => {
  const { options, warning } = setup();
  const messages = history(3, 3);
  const prepared = await pageContext(messages, {
    ...options, force: true, save: async () => { throw Error('sensitive service detail'); },
  });
  expect(prepared.compressed).toBe(2);
  expect(prepared.messages.at(-1)).toEqual(messages.at(-1));
  expect(warning).toHaveBeenCalledWith(expect.stringContaining('加密缓存'));
  expect(JSON.stringify(warning.mock.calls)).not.toContain('sensitive service detail');
});
