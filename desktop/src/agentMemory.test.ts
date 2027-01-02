import { readAgentMemory } from './agentMemoryRead';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { eligible, maintain, sanitizeForMemory, type Exchange } from './agentMemory';

const folder = '06 Agents';
let root: string;
beforeEach(async () => {
  const temp = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
  await fs.mkdir(temp, { recursive: true });
  root = await fs.realpath(await fs.mkdtemp(path.join(temp, 'shale-memory-')));
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const turn: Exchange = { id: 'msg-u-' + 'a'.repeat(32), date: '2026-12-17', question: '已学完第二章', answer: '好的' };
const candidate = { source: turn.id, topic: 'progress', fact: turn.question };
const addition = { candidate: 0, action: 'add' };
const old = '- 学完第一章 · 2026-12-16 [[^msg-u-' + 'b'.repeat(32) + ']]';
const hand = '# 自定标题\r\n手写提醒，保留此行\r\n';
const file = (project = '') => path.join(root, folder, project, '_Memory/Topics/progress.md');
async function write(name: string, content: string) {
  await fs.mkdir(path.dirname(name), { recursive: true });
  await fs.writeFile(name, content);
}
function model(candidates: unknown[] = [candidate], changes: unknown[] = [addition]) {
  const infer = vi.fn(async (stage: string, _instructions: string, _input: string) =>
    JSON.stringify(stage === '记忆提取' ? { candidates } : stage === '记忆整合' ? { changes } :
      { summary: '最近学过第二章', sections: [{ title: '进度', text: '已读第二章', refs: [0] }] }));
  const approve = vi.fn(async (_detail: string) => true);
  const check = vi.fn(async () => {});
  const run = (project?: string, turns: Exchange[] = [turn]) =>
    maintain({ root, folder }, project, turns, infer, check, approve);
  return { infer, approve, check, run };
}

it('uses the current project only, loads task prompts separately and retains source links and manual paragraphs', async () => {
  await write(file(), '全局手写');
  await write(file('乙'), '乙项目');
  await write(file('甲'), hand + old + '\r\n');
  await write(path.join(root, folder, '_Prompts/Tasks/MemoryExtraction.md'), '提取模板');
  await write(path.join(root, folder, '_Prompts/Tasks/MemoryConsolidation.md'), '整合模板');
  const m = model([candidate], [{ candidate: 0, action: 'replace', target: 0 }]);
  await m.run('甲');
  expect(m.infer.mock.calls.slice(0, 2).map(([stage, prompt]) => [stage, prompt])).toEqual([['记忆提取', '提取模板'], ['记忆整合', '整合模板']]);
  expect(JSON.parse(m.infer.mock.calls[1][2]).existing).toEqual([{ topic: 'progress', date: '2026-12-16', fact: '学完第一章' }]);
  expect(m.approve).toHaveBeenCalledTimes(1);
  expect(m.approve).toHaveBeenCalledWith(expect.stringContaining('学完第一章 → 已学完第二章'));
  expect(await fs.readFile(file('甲'), 'utf8')).toBe(hand + '- 已学完第二章 · 2026-12-17 [[^' + turn.id + ']]\r\n');
  expect(await fs.readFile(file(), 'utf8')).toBe('全局手写');
  expect(await fs.readFile(file('乙'), 'utf8')).toBe('乙项目');
});

it('deduplicates corrections and additions within a batch and across retries', async () => {
  await write(file(), old + '\n');
  const m = model([candidate, { ...candidate, fact: '已学完第二章！' }], [
    { candidate: 0, action: 'replace', target: 0 }, { candidate: 1, action: 'add' },
  ]);
  await m.run();
  const replay = model();
  await replay.run();
  expect(replay.approve).not.toHaveBeenCalled();
  expect((await fs.readFile(file(), 'utf8')).match(/已学完第二章/g)).toHaveLength(1);
});

it('requires explicit forgetting, preserves manual content and ignores stale corrections', async () => {
  await write(file(), hand + old + '\r\n');
  const stale = model([candidate], [{ candidate: 0, action: 'replace', target: 0 }]);
  await stale.run(undefined, [{ ...turn, date: '2026-12-10' }]);
  expect(stale.approve).not.toHaveBeenCalled();
  const m = model([{ ...candidate, fact: '学完第一章' }], [{ candidate: 0, action: 'forget', target: 0 }]);
  for (const question of [turn.question, '删除空格', '别忘记我学完第一章了', '不要忘记我的进度'])
    await expect(m.run(undefined, [{ ...turn, question }])).rejects.toThrow();
  expect(m.approve).not.toHaveBeenCalled();
  expect(await fs.readFile(file(), 'utf8')).toBe(hand + old + '\r\n');
  await m.run(undefined, [{ ...turn, question: '请忘掉我学完第一章的记忆' }]);
  expect(await fs.readFile(file(), 'utf8')).toBe(hand);
});

it('asks once for the entire batch, respects refusal and stops after permission is revoked', async () => {
  const m = model([candidate, { ...candidate, topic: 'preferences', fact: '喜欢图表' }],
    [addition, { candidate: 1, action: 'add' }]);
  m.approve.mockResolvedValueOnce(false);
  await m.run();
  expect(m.approve).toHaveBeenCalledTimes(1);
  expect(m.approve).toHaveBeenCalledWith(expect.stringMatching(/已学完第二章[\s\S]*喜欢图表/));
  m.approve.mockImplementationOnce(async () => {
    m.check.mockRejectedValueOnce(Error('revoked'));
    return true;
  });
  await expect(m.run()).rejects.toThrow('revoked');
  await expect(fs.stat(path.join(root, folder, '_Memory'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('excludes opted-out and credential-bearing exchanges before inference and skips empty extraction', async () => {
  const privateTurns = [
    { ...turn, question: '不要保存这条记录' }, { ...turn, question: '密码是 example-only' },
    { ...turn, answer: 'Bearer dummy' }, { ...turn, question: 'API_KEY=example-only' },
  ];
  const m = model([]);
  await m.run(undefined, privateTurns);
  expect(m.infer).toHaveBeenCalledTimes(1);
  expect(JSON.parse(m.infer.mock.calls[0][2])).toEqual({ turns: [{ ...turn, answer: '[已省略敏感内容]' }] });
  m.infer.mockClear();
  await m.run(undefined, [...privateTurns, turn]);
  expect(m.infer).toHaveBeenCalledTimes(1);
  expect(JSON.parse(m.infer.mock.calls[0][2])).toEqual({ turns: [{ ...turn, answer: '[已省略敏感内容]' }, turn] });
  expect(m.approve).not.toHaveBeenCalled();
});

it('keeps numeric token budgets and sanitizes every real secret span', async () => {
  const budget = { ...turn, question: 'token = 4096, max_tokens: 8192, token: 8192',
    answer: '保留 token: 4096。password: first-secret，token = second-secret，Bearer third-secret。' };
  expect(eligible(budget.question)).toBe(true);
  expect(sanitizeForMemory(budget.answer)).toBe('保留 token: 4096。[已省略敏感内容]，[已省略敏感内容]，[已省略敏感内容]。');
  const m = model([{ source: budget.id, topic: 'progress', fact: 'token = 4096, max_tokens: 8192' }]);
  await m.run(undefined, [budget]);
  expect(JSON.parse(m.infer.mock.calls[0][2]).turns[0]).toEqual({
    ...budget, answer: '保留 token: 4096。[已省略敏感内容]，[已省略敏感内容]，[已省略敏感内容]。',
  });
  expect(await fs.readFile(file(), 'utf8')).toContain('token = 4096, max_tokens: 8192');
});

it('rejects fabricated sources, credentials and executable Markdown before consolidation', async () => {
  for (const entry of [{ source: 'msg-u-' + 'b'.repeat(32) }, { fact: 'token: dummy' }, { fact: '![[private.png]]' }]) {
    const m = model([{ ...candidate, ...entry }]);
    await expect(m.run()).rejects.toThrow();
    expect(m.infer).toHaveBeenCalledTimes(1);
    expect(m.approve).not.toHaveBeenCalled();
  }
});

it.each([true, false])('protects edits made during confirmation, initially present file = %s', async present => {
  if (present) await write(file(), old);
  const m = model();
  m.approve.mockImplementationOnce(async () => {
    await write(file(), '用户刚刚修改');
    return true;
  });
  await expect(m.run()).rejects.toThrow();
  expect(await fs.readFile(file(), 'utf8')).toBe('用户刚刚修改');
});

it('rejects linked files before the model receives existing records', async () => {
  await write(file('乙'), old);
  await fs.mkdir(path.dirname(file('甲')), { recursive: true });
  await fs.link(file('乙'), file('甲'));
  const m = model();
  await expect(m.run('甲')).rejects.toThrow();
  expect(m.infer).toHaveBeenCalledTimes(1);
  expect(m.approve).not.toHaveBeenCalled();
});

it('creates, retrieves and reorganizes dynamic topics without moving manual notes or losing sources', async () => {
  await write(file('甲'), hand + old + '\r\n');
  const memory = path.dirname(path.dirname(file('甲')));
  const summary = path.join(memory, 'memory_summary.md'), archive = path.join(memory, 'MEMORY.md');
  await write(summary, '手写重点');
  const m = model([{ ...candidate, topic: 'open-questions', title: '待解问题', fact: '需要复习波函数' }]);
  const plan = { summary: '重点复习波函数', sections: [{ title: '复习', text: '研究波函数', refs: [0, 1] }],
    moves: [{ index: 1, topic: 'open-questions', title: '待解问题' }] };
  m.infer.mockImplementationOnce(async () => JSON.stringify({ candidates: [
    { ...candidate, topic: 'open-questions', title: '待解问题', fact: '需要复习波函数' }] }))
    .mockImplementationOnce(async () => JSON.stringify({ changes: [addition] }))
    .mockImplementationOnce(async () => JSON.stringify(plan));
  await m.run('甲');
  const topic = path.join(memory, 'Topics/open-questions.md');
  expect(await fs.readFile(topic, 'utf8')).toContain(old);
  expect(await fs.readFile(file('甲'), 'utf8')).toBe(hand);
  expect(await fs.readFile(archive, 'utf8')).toContain('[待解问题](Topics/open-questions.md)');
  expect(await fs.readFile(summary, 'utf8')).toContain('手写重点');
  const read = () => readAgentMemory(path.join(root, folder), folder, '甲', '波函数');
  expect(await read()).toContainEqual(expect.objectContaining({ source: folder + '/甲/_Memory/Topics/open-questions.md' }));
  expect(JSON.stringify(await read())).toContain(plan.summary);
  expect(JSON.stringify(await read())).not.toContain('shale-memory');
  expect(await readAgentMemory(path.join(root, folder), folder, '乙', '波函数')).toEqual([]);
  await fs.unlink(topic);
  expect(JSON.stringify(await read())).not.toContain('波函数');
  await model([]).run('甲');
  expect(await fs.readFile(summary, 'utf8')).not.toContain('波函数');
  expect(await fs.readFile(archive, 'utf8')).not.toContain('波函数');
});

it('builds missing drafts without new facts, avoids reorganization on idle repeats and preserves hand edits', async () => {
  await write(file(), old + '\n');
  const m = model([]);
  await m.run();
  expect(m.infer.mock.calls.map(([stage]) => stage)).toEqual(['记忆提取', '记忆整理']);
  const summary = path.join(root, folder, '_Memory/memory_summary.md');
  const edited = (await fs.readFile(summary, 'utf8')).replace('最近学过第二章', '手改摘要');
  await fs.writeFile(summary, edited);
  await m.run();
  expect(m.infer).toHaveBeenCalledTimes(3);
  await model().run();
  expect(await fs.readFile(summary, 'utf8')).toBe(edited);
});

it('rejects paths, hidden scratch names, fabricated archive references and concurrent archive changes', async () => {
  for (const topic of ['../project', 'a/b', 'a\\b', 'con', 'NUL', 'raw', 'candidates', 'profiles.md', 'a'.repeat(65)]) {
    await expect(model([{ ...candidate, topic }]).run()).rejects.toThrow();
  }
  const m = model();
  m.infer.mockImplementationOnce(async () => JSON.stringify({ candidates: [candidate] }))
    .mockImplementationOnce(async () => JSON.stringify({ changes: [addition] }))
    .mockImplementationOnce(async () => JSON.stringify({ summary: '甲', sections: [{ title: '甲', text: '乙', refs: [9] }] }));
  await expect(m.run()).rejects.toThrow('引用无效');
  const archive = path.join(root, folder, '_Memory/MEMORY.md');
  m.approve.mockImplementationOnce(async () => { await write(archive, '手写'); return true; });
  await expect(m.run()).rejects.toThrow('已变化');
  expect(await fs.readFile(archive, 'utf8')).toBe('手写');
  await expect(fs.stat(file())).rejects.toMatchObject({ code: 'ENOENT' });
});

it('excludes moved sources from consolidation and summaries while retaining their original lines', async () => {
  const m = model();
  await write(file('甲'), hand + old + '\r\n');
  const paths = new Map([[turn.id, folder + '/甲/新名.md'], ['msg-u-' + 'b'.repeat(32), folder + '/其他.md']]);
  const run = () => maintain({ root, folder }, '甲', [turn], m.infer, m.check, m.approve, async () => paths);
  await run();
  expect(m.infer).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(m.infer.mock.calls)).not.toContain('学完第一章');
  expect(await fs.readFile(file('甲'), 'utf8')).toContain(old);
  const read = async () => JSON.stringify(await readAgentMemory(path.join(root, folder), folder, '甲', '第一章', 32768, async () => paths));
  expect(await read()).toContain('最近学过第二章');
  expect(await read()).not.toContain('学完第一章');
  paths.set(turn.id, folder + '/新名.md');
  expect(await read()).not.toMatch(/第二章|第一章/);
  expect(await read()).toContain('手写提醒');
  m.infer.mockClear();
  expect(await run()).toContain('已移出');
  expect(m.infer).not.toHaveBeenCalled();
  paths.set(turn.id, folder + '/甲/移回.md');
  expect(await read()).toContain('最近学过第二章');
});

it('rechecks the project after approval and refuses to publish a moved question', async () => {
  const m = model();
  const paths = new Map([[turn.id, folder + '/项目/对话.md']]);
  await expect(maintain({ root, folder }, '项目', [turn], m.infer, m.check, async () => {
    paths.set(turn.id, folder + '/其他/对话.md');
    return true;
  }, async () => paths)).rejects.toThrow('来源已变化');
  await expect(fs.stat(file('项目'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('writes a nested memory only in the source directory and inherits without leaking to siblings', async () => {
  const m = model();
  const project = '物化/热力学';
  const lookup = async () => new Map([[turn.id, folder + '/' + project + '/问.md']]);
  await maintain({ root, folder }, project, [turn], m.infer, m.check, m.approve, lookup);
  expect(await fs.readFile(file(project), 'utf8')).toContain(turn.question);
  const read = async (scope: string) => JSON.stringify(await readAgentMemory(path.join(root, folder), folder, scope, '', 32768, lookup));
  expect(await read(project + '/第二章')).toContain(turn.question);
  expect(await read('物化')).not.toContain(turn.question);
  expect(await read('物化/动力学')).not.toContain(turn.question);
});
