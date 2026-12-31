import { expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { pageContext, type PageSummary } from './agentContext';
import { prepareWhileIdle, readHistory, studyIndex, cancelPreparation } from './agentStudyHistory';
import { studyTask, searchTask } from './agentStudyTasks';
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
it('restricts task search to explicitly joined pages, skipping pins, links and replaced files', async () => {
  const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
  await fs.mkdir(base, { recursive: true });
  const root = await fs.realpath(await fs.mkdtemp(path.join(base, 'shale-task-')));
  const storage = { encrypt: async (s: string) => Buffer.from(s).toString('base64'),
    decrypt: async (s: string) => ({ result: Buffer.from(s, 'base64').toString(), legacy: false }) };
  try {
    const vault = 'x'.repeat(43);
    const ids = Array.from({ length: 4 }, () => randomUUID());
    const task = (i: number, name?: string) => studyTask(root, storage, (p, s) => fs.writeFile(p, s),
      vault + '.' + ids[i], i + '.md', name);
    for (const [i, id] of ids.entries()) {
      await task(i, i === 3 ? '其他' : '物化');
      if (i !== 2) await fs.writeFile(path.join(root, i + '.md'), '---\nshale-page: agent\nagent-id: ' + id +
        '\n---\n化学势\n<!--shale-pins:private-->');
    }
    if (process.platform !== 'win32') await fs.symlink(path.join(root, '1.md'), path.join(root, '2.md'));
    const group = (await task(0))!;
    expect(group.pages).toHaveLength(3);
    const list = await searchTask(group, root, ids[0], signal, { query: '化学势' });
    expect(list.results).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('private');
    await fs.writeFile(path.join(root, '1.md'), '化学势');
    expect((await searchTask(group, root, ids[0], signal, {})).results).toHaveLength(0);
    await task(0, '');
    expect(await task(0)).toBeUndefined();
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
