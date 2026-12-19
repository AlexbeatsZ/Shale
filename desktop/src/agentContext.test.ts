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
  const options: ContextOptions = {
    contextWindow: 4096, signal: new AbortController().signal,
    read: async () => saved, save: async s => { saved = s; },
    summarize: vi.fn(async () => '最初约定：能量平移量为 c。'), progress: vi.fn(),
  };
  return { options, cache: () => saved };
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

it('fails closed on oversized input, invalid summary, cancellation and explicit overflow', async () => {
  const { options, cache } = setup();
  await expect(pageContext(history(1, 5000), options)).rejects.toThrow('窗口');
  const messages = history(25, 45);
  await expect(pageContext(messages, { ...options, summarize: async () => '' })).rejects.toThrow('压缩');
  const stop = new AbortController();
  await expect(pageContext(messages, { ...options, signal: stop.signal, summarize: async () => {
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
  await pageContext(messages, { ...options, summarize, compaction: '只留结论' });
  expect(summarize).toHaveBeenCalledWith(expect.stringContaining('只留结论\n摘要控制在'));
  summarize.mockClear();
  await pageContext(messages, { ...options, summarize, compaction: '只留结论', instructions: '新教学方式' });
  expect(summarize).toHaveBeenCalled();
  await expect(pageContext(messages, { ...options, compaction: '长文本'.repeat(4000) })).rejects.toThrow('压缩提示词');
  await expect(pageContext(messages, { ...options, instructions: '长文本'.repeat(4000) })).rejects.toThrow('学习提示词');
});

it('compacts older pictures by bytes, invalidates edited images, and never drops the current ones', async () => {
  const { options } = setup();
  options.contextWindow = 120000;
  const messages = history(3, 2);
  messages[0].images = ['a.png'];
  messages[2].images = ['b.png'];
  const entry = { size: 11 * 1024 * 1024, mtimeMs: 1 };
  options.imageInfo = new Map([['a.png', entry], ['b.png', entry]]);
  const first = await pageContext(messages, options);
  expect(first.compressed).toBe(2);
  expect(first.messages.at(-1)?.images).toEqual(['b.png']);
  expect(options.summarize).toHaveBeenCalledWith(expect.stringContaining('a.png'), ['a.png']);
  await pageContext(messages, options);
  expect(options.summarize).toHaveBeenCalledTimes(1);
  options.imageInfo.set('a.png', { ...entry, mtimeMs: 2 });
  await pageContext(messages, options);
  expect(options.summarize).toHaveBeenCalledTimes(2);
  messages[2].images.push('a.png');
  await expect(pageContext(messages, options)).rejects.toThrow('20 MiB');
});

it('uses editable compression templates, validates placeholders and invalidates summaries when templates change', async () => {
  const { options } = setup();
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
  expect(first.messages[0].text).toBe('前文摘要，仅供参考。');
  const initial = calls.length;
  options.contextTemplates['Instructions/CompactionRecords.md'] = 'C {{summary}} D {{records}}';
  await pageContext(messages, options);
  expect(calls.length).toBeGreaterThan(initial);
  expect(calls[initial][0]).toContain('C  D');
  options.contextTemplates['Instructions/CompactionRecords.md'] = '{{records}} {{records}}';
  await expect(pageContext(messages, options)).rejects.toThrow('压缩记录模板');
  options.contextTemplates['Instructions/CompactionLimit.md'] = '缺少长度';
  await expect(pageContext(messages, options)).rejects.toThrow('压缩长度提示词');
});
