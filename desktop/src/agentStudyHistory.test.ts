import { expect, it, vi } from 'vitest';
import { pageContext, type PageSummary } from './agentContext';
import { prepareWhileIdle, readHistory, studyIndex, cancelPreparation } from './agentStudyHistory';
import type { AgentInput } from './agentTypes';
import { countTokens } from 'gpt-tokenizer/encoding/o200k_base';

const signal = new AbortController().signal;
const config = () => ({ contextWindow: 32768, signal, force: true, lookup: true, progress: vi.fn(),
  read: vi.fn(async (): Promise<PageSummary | undefined> => undefined), save: vi.fn(), summarize: vi.fn(async () => '摘要') });
it('indexes long lectures locally, keeping corrections, recent exchanges, pins and references', async () => {
  const options = config();
  const messages: AgentInput[] = [
    { role: 'user', text: '纠正：使用老师的符号' },
    { role: 'assistant', text: '# 偏摩尔量\n' + '已知条件'.repeat(9000) + '\n~~~svg\n# 伪标题\n~~~\n$$x$$ ^eq-energy' },
    { role: 'user', text: '继续讲解' }, { role: 'assistant', text: '这是最近的完整讲义' },
    { role: 'user', text: '新问题', images: ['a.png'] },
  ];
  const result = await pageContext(messages, { ...options, force: false });
  expect(result.compressed).toBe(2);
  expect(result.messages.slice(-3)).toEqual(messages.slice(-3));
  expect(result.messages[1].text).toMatch(/使用老师的符号[\s\S]*偏摩尔量[\s\S]*eq-energy/);
  expect(result.messages[1].text).not.toContain('伪标题');
  expect(readHistory(messages.slice(0, -1), { message: 2, query: '伪标题' })).toMatchObject({ body: expect.stringContaining('伪标题') });
  expect(() => readHistory(messages.slice(0, -1), { message: 5 })).toThrow();
  expect(options.summarize).not.toHaveBeenCalled();
  expect(options.save).not.toHaveBeenCalled();
  messages[1].text = '# 已改标题\n' + '新内容'.repeat(14000);
  expect((await pageContext(messages, options)).messages[1].text).toContain('已改标题');
});
it('reuses idle work by content, supports cancellation and bounded paging', async () => {
  vi.useFakeTimers();
  try {
    const input: AgentInput[] = [{ role: 'assistant', text: '💡'.repeat(10000) }];
    const measure = vi.fn((s: string) => s.length);
    prepareWhileIdle(input, measure);
    cancelPreparation();
    await vi.runAllTimersAsync();
    expect(measure).not.toHaveBeenCalled();
    prepareWhileIdle(input, measure);
    await vi.runAllTimersAsync();
    expect(measure).toHaveBeenCalled();
    expect(countTokens(studyIndex(input, 1, 512, s => countTokens(s)))).toBeLessThanOrEqual(512);
    const part = readHistory(input, { message: 1 });
    expect(part).toMatchObject({ next: 6000 });
  } finally { vi.useRealTimers(); }
});
it('only rewrites the first draft, protects a valid encrypted cache and reuses manual summaries', async () => {
  const options = config();
  options.lookup = false;
  const input: AgentInput[] = [{ role: 'user', text: '保留用户约定' }, { role: 'assistant', text: '已知条件' }, { role: 'user', text: '下文' }];
  let cache: PageSummary | undefined;
  options.read.mockImplementation(async () => cache);
  options.save.mockImplementation(async (s: PageSummary) => { cache = s; });
  await pageContext(input, options);
  await pageContext(input, options);
  expect(options.summarize).toHaveBeenCalledTimes(1);
  const tooLong = '甲'.repeat(6200);
  const summary = vi.fn(async (_prompt: string) => tooLong);
  const extended = [...input, { role: 'assistant' as const, text: '独有的推导' }, { role: 'user' as const, text: '再继续' }];
  await pageContext(extended, { ...options, summarize: summary });
  expect(summary).toHaveBeenCalledTimes(2);
  expect(summary.mock.calls[0][0]).toContain('独有的推导');
  expect(summary.mock.calls[1][0]).toContain(tooLong);
  expect(summary.mock.calls[1][0]).not.toContain('独有的推导');
  expect(options.save).toHaveBeenCalledTimes(1);
  expect(cache?.count).toBe(2);
});
