import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { maintain, type Exchange } from './agentMemory';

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
const file = (project = '') => path.join(root, folder, project, 'Memory/Topics/progress.md');
async function write(name: string, content: string) {
  await fs.mkdir(path.dirname(name), { recursive: true });
  await fs.writeFile(name, content);
}
function model(candidates: unknown[] = [candidate], changes: unknown[] = [addition]) {
  const infer = vi.fn(async (stage: string, _instructions: string, _input: string) =>
    JSON.stringify(stage === '记忆提取' ? { candidates } : { changes }));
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
  await write(path.join(root, folder, 'Prompts/Tasks/MemoryExtraction.md'), '提取模板');
  await write(path.join(root, folder, 'Prompts/Tasks/MemoryConsolidation.md'), '整合模板');
  const m = model([candidate], [{ candidate: 0, action: 'replace', target: 0 }]);
  await m.run('甲');
  expect(m.infer.mock.calls.map(([stage, prompt]) => [stage, prompt])).toEqual([['记忆提取', '提取模板'], ['记忆整合', '整合模板']]);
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
  await expect(fs.stat(path.join(root, folder, 'Memory'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('excludes opted-out and credential-bearing exchanges before inference and skips empty extraction', async () => {
  const privateTurns = [
    { ...turn, question: '不要保存这条记录' }, { ...turn, question: '密码是 example-only' },
    { ...turn, answer: 'Bearer dummy' }, { ...turn, question: 'API_KEY=example-only' },
  ];
  const m = model([]);
  await m.run(undefined, privateTurns);
  expect(m.infer).not.toHaveBeenCalled();
  await m.run(undefined, [...privateTurns, turn]);
  expect(m.infer).toHaveBeenCalledTimes(1);
  expect(JSON.parse(m.infer.mock.calls[0][2])).toEqual({ turns: [turn] });
  expect(m.approve).not.toHaveBeenCalled();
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
