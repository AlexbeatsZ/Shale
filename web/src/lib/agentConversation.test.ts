import { afterEach, expect, it, vi } from 'vitest';
import { agentPage, DocumentSession, newAgentPage } from '@shale/markdown-core';
import type { AgentEvent, AgentTurn } from '../../../desktop/src/agentTypes';
import { conversation } from './agentConversation';

let doc: DocumentSession;
vi.mock('./documents', () => ({ documents: { get: () => doc, isTemporary: () => false } }));
vi.mock('./api', () => ({ vaultRequestIdentity: async () => 'vault' }));
vi.mock('./store', () => ({ useStore: { getState: () => ({}) } }));
vi.mock('./attachmentImages', () => ({}));
vi.mock('./review/client', () => ({}));
vi.mock('./agentTabs', () => ({}));
afterEach(() => vi.unstubAllGlobals());

const pin = { path: '教材.md', label: '教材', version: 1, text: '引用快照', selection: false };
function setup() {
  doc = new DocumentSession('课程.md', newAgentPage(), '', async () => ({}));
  const chat = conversation(doc);
  chat.update({ account: 'test', model: 'test', draft: '第一问', pins: [pin] });
  let emit: (id: string, event: AgentEvent) => void, delta: (id: string, text: string) => void;
  const start = vi.fn(async (_turn: AgentTurn) => ({ answer: '完成', compressed: 0, usedSkills: [] }));
  const agent = {
    start, pageInfo: async () => ({ bookmarks: [] }), memorySaved: async () => {}, stop: vi.fn(async () => {}),
    onInteraction: (fn: typeof emit) => { emit = fn; return () => {}; },
    subscribe: (fn: typeof delta) => { delta = fn; return () => {}; },
    onCompacting: () => () => {},
  };
  vi.stubGlobal('window', { setTimeout, clearTimeout, shaleDesktop: { agent } });
  function progress(id: string, body: string) {
    emit(id, { type: 'activity', final: false, data: [
      { status: 'comment', text: '公开进度' }, { status: 'running', tool: 'read_file' },
    ] });
    if (body) delta(id, body);
  }
  return { chat, agent, progress, emit: (id: string, event: AgentEvent) => emit(id, event), messages: () => agentPage(doc.analysis)!.messages };
}

it.each(['', '半条回答'])('keeps interrupted progress and isolates the new turn with body "%s"', async body => {
  const { chat, agent, progress, messages } = setup();
  agent.start.mockImplementationOnce(({ id }) => new Promise((_, reject) => {
    progress(id, body);
    agent.stop.mockImplementationOnce(async () => reject(Error('stopped')));
  }));
  const first = chat.send('模型', '');
  await vi.waitFor(() => expect(agent.start).toHaveBeenCalledOnce());
  await chat.interject('模型', '', undefined, '插话');
  await first;
  expect(chat.snapshot().records[messages()[body ? 1 : 0].id]).toEqual([
    { status: 'comment', text: '公开进度' }, { status: 'interrupted', tool: 'read_file' },
  ]);
  expect(messages().at(-2)?.text).toBe('插话');
  expect(messages().at(-1)?.text).toBe('完成');
  expect(doc.snapshot.text).not.toMatch(/公开进度|read_file/);
  expect(JSON.stringify(agent.start.mock.calls[1])).not.toMatch(/公开进度|read_file|引用快照/);
});

it.each(['retry', 'continue'] as const)('retains original pins on %s and honors explicit edits', async action => {
  const { chat, agent, progress, messages } = setup();
  agent.start.mockImplementationOnce(async ({ id }) => {
    progress(id, '开头');
    throw Error('failed');
  });
  await chat.send('模型', '');
  expect(chat.snapshot().pins).toEqual([pin]);
  const second = { ...pin, text: '再补一段' };
  chat.update({ pins: [...chat.snapshot().pins, second] });
  await chat.send('模型', '', undefined, action, '第一问');
  const text = agent.start.mock.calls[1][0].messages.at(-1)!.text;
  expect(text).toContain(pin.text);
  expect(text).toContain(second.text);
  expect(messages().at(-2)?.pins).toEqual([pin, second]);
  expect(chat.snapshot().pins).toEqual([]);
  if (action === 'continue') {
    expect(messages()).toHaveLength(2);
    expect(chat.snapshot().records[messages()[1].id]).toHaveLength(2);
  }
});

it('keeps the interrupted header, pins and body when a continuation switches to a tool and fails', async () => {
  const { chat, agent, progress, messages } = setup();
  agent.start.mockImplementationOnce(async ({ id }) => { progress(id, '原回答'); throw Error('断流'); });
  await chat.send('模型', '');
  const initial = doc.snapshot.text;
  const answerId = messages().at(-1)!.id;
  agent.start.mockImplementationOnce(async turn => {
    expect(turn.answerId).toBe(answerId);
    expect(turn.messages.at(-1)!.text).toContain(pin.text);
    expect(turn.continuation).toBe('原回答');
    progress(turn.id, '我先重新查阅。');
    await vi.waitFor(() => expect(doc.snapshot.text).toContain('我先重新查阅。'));
    progress(turn.id, '');
    throw Error('工具后请求失败');
  });
  await chat.send('模型', '', undefined, 'continue', '第一问');
  expect(chat.snapshot().error).toContain('工具后请求失败');
  expect(doc.snapshot.text).toBe(initial);
  expect(chat.snapshot().partial).toBe('原回答');
  expect(chat.snapshot().pins).toEqual([pin]);
});

it('reuses an unanswered question on Enter and allows removing a restored pin', async () => {
  const { chat, agent, messages } = setup();
  agent.start.mockRejectedValueOnce(Error('failed')).mockRejectedValueOnce(Error('failed'));
  await chat.send('模型', '');
  const first = messages()[0].id;
  await chat.send('模型', '');
  expect(agent.start.mock.calls[1][0].messages.at(-1)?.text).toContain(pin.text);
  expect(messages()[0].pins).toEqual([pin]);
  chat.update({ pins: [] });
  await chat.send('模型', '', undefined, 'retry', '第一问');
  expect(agent.start.mock.calls[2][0].messages.at(-1)?.text).toBe('第一问');
  expect(messages()).toHaveLength(2);
  expect(messages()[0].id).toBe(first);
  expect(messages()[0].pins).toBeUndefined();
});


it('retries a tool-stage failure without turning commentary into a draft answer', async () => {
  const { chat, agent, progress, messages } = setup();
  agent.start.mockImplementationOnce(async ({ id }) => { progress(id, ''); throw Error('failed'); });
  await chat.send('模型', '');
  expect(chat.snapshot().partial).toBe('');
  expect(chat.snapshot().activity).toContainEqual({ status: 'comment', text: '公开进度' });
  expect(chat.snapshot().pins).toEqual([pin]);
  await chat.send('模型', '', undefined, 'continue', '第一问');
  expect(agent.start).toHaveBeenCalledOnce();
  await chat.send('模型', '', undefined, 'retry', '第一问');
  expect(agent.start.mock.calls[1][0].messages.at(-1)?.text).toContain('引用快照');
  expect(messages().map(m => m.text)).toEqual(['第一问', '完成']);
});

it('keeps all actual account names even when the encoded message header exceeds 1500 bytes', async () => {
  const { chat, agent, messages } = setup();
  const accounts = ['甲'.repeat(80), '乙'.repeat(80), '丙'.repeat(80)];
  agent.start.mockImplementationOnce(async () => ({
    accounts, topP: 0, answer: '课堂记录', compressed: 0, usedSkills: [],
    usage: { input: 900, output: 80, cached: 65, cacheReportedInput: 130, used: 360, window: 8192, estimated: false },
  }));
  chat.update({ account: 'codex-plus' });
  await chat.send('模型', '', undefined, undefined, undefined, undefined, 'codex-plus · 自动');
  expect(messages().at(-1)).toMatchObject({ account: accounts.join('、'), topP: 0, inputTokens: 900, outputTokens: 80,
    cacheReportedInput: 130, usedTokens: 360, text: '课堂记录' });
  expect(doc.snapshot.text).not.toContain('codex-plus');
  chat.update({ draft: '下一问' });
  await chat.send('模型', '');
  expect(messages().at(-1)?.topP).toBeUndefined();
  expect(JSON.stringify(agent.start.mock.calls[1])).not.toMatch(/topP|top_p/);
});

it('repairs an earlier interrupted equation before the model starts and keeps the intervening turns', async () => {
  const { chat, agent, messages } = setup();
  await chat.send('模型', '');
  chat.update({draft: '第二问'});
  await chat.send('模型', '');
  const old = messages().map(m => m.id);
  const end = messages()[1].from + messages()[1].text.length;
  doc.edit(doc.snapshot.version, [{from:end, to:end, insert:'\n\\[\n\\begin{aligned}\nv &='}], 'source');
  chat.update({draft: '第三问'});
  agent.start.mockImplementationOnce(async turn => {
    expect(doc.snapshot.dirty).toBe(false);
    expect(messages()[1].text).toMatch(/\\end\{aligned\}\n\\\]$/);
    expect(turn.messages[1].text).toBe(messages()[1].text);
    return {answer:'\\[x\\]', compressed:0, usedSkills:[]};
  });
  await chat.send('模型', '');
  expect(messages().slice(0,4).map(m=>m.id)).toEqual(old);
  expect(messages()[0].pins).toEqual([pin]);
  expect(messages().slice(2).map(m=>m.text)).toEqual(['第二问','完成','第三问','\\[x\\]']);
  expect(doc.snapshot.dirty).toBe(false);
  expect(agent.start).toHaveBeenCalledTimes(3);
});

it('keeps the question without calling the model if the initial save fails', async () => {
  const { chat, agent } = setup();
  vi.spyOn(doc, 'save').mockRejectedValueOnce(Error('磁盘空间不足'));
  await chat.send('模型', '');
  expect(agent.start).not.toHaveBeenCalled();
  expect(chat.snapshot().error).toContain('未调用模型');
  expect(chat.snapshot().draft).toBe('第一问');
  await chat.send('模型', '');
  expect(agent.start).toHaveBeenCalledOnce();
  expect(agentPage(doc.analysis)?.messages).toHaveLength(2);
});

it('backs up the entire final answer on persistent write failure', async () => {
  const { chat, agent } = setup();
  const backupAnswer = vi.fn(async (_id: string, _text: string) => {});
  Object.assign(agent, { backupAnswer });
  agent.start.mockImplementationOnce(async () => {
    vi.spyOn(doc, 'save').mockRejectedValue(Error('文件被占用'));
    return {answer:'第一行\n第二行', compressed:0, usedSkills:[]};
  });
  await chat.send('模型', '');
  expect(backupAnswer).toHaveBeenCalledWith(chat.snapshot().backupId, '第一行\n第二行');
  expect(chat.snapshot().error).toContain('显示副本');
  expect(doc.snapshot.dirty).toBe(true);
});

it('keeps a source correction made during generation and closes its new math before the reply', async () => {
  const { chat, agent, messages } = setup();
  await chat.send('模型', '');
  const first = messages()[1];
  chat.update({draft:'第二问'});
  agent.start.mockImplementationOnce(async () => {
    doc.edit(doc.snapshot.version, [{from:first.from, to:first.from + first.text.length,
      insert:'改过的前文\n\\[\n\\begin{aligned}\nx &= '}], 'source');
    return {answer:'第二答\n\\[y\\]', compressed:0, usedSkills:[]};
  });
  await chat.send('模型', '');
  expect(messages().map(m=>m.text)).toEqual(['第一问','改过的前文\n\\[\n\\begin{aligned}\nx &= \n\\end{aligned}\n\\]', '第二问','第二答\n\\[y\\]']);
  expect(doc.snapshot.dirty).toBe(false);
});

it('retries the exact failed checkpoint and retires its backup after a confirmed save', async () => {
  const { chat, agent, progress, messages } = setup();
  const backupAnswer = vi.fn(async (_id: string, _text: string) => {});
  const retireAnswerBackup = vi.fn(async (_id: string, _text: string) => {});
  Object.assign(agent, { backupAnswer, retireAnswerBackup });
  agent.start.mockImplementationOnce(async ({id}) => {
    vi.spyOn(doc, 'save').mockRejectedValueOnce(Error('服务重启'));
    progress(id, '当前片段');
    await vi.waitFor(() => expect(backupAnswer).toHaveBeenCalledOnce());
    throw Error('断流');
  });
  await chat.send('模型', '');
  expect(messages().at(-1)?.text).toBe('当前片段');
  expect(doc.snapshot.dirty).toBe(false);
  expect(retireAnswerBackup.mock.calls).toEqual(backupAnswer.mock.calls);
  expect(chat.snapshot().backupId).toBeUndefined();
  expect(chat.snapshot().error).toContain('写入笔记');
});

it('keeps reported cache across two interruptions, restart and a final zero without double counting', async () => {
  const { chat, agent, messages, emit } = setup();
  const first = { reports: 2, counts: { input: 200, cached: 150, output: 20 } };
  agent.start.mockImplementationOnce(async turn => {
    emit(turn.id, { type: 'usage', data: first });
    return { answer: '开头', compressed: 0, usedSkills: [], interrupted: '断流',
      activity: [{ status: 'done', tool: 'read_file' }], usageSnapshot: first };
  });
  await chat.send('模型', '');
  const initial = messages().at(-1)!;
  expect(initial).toMatchObject({ state: 'streaming', usageIncomplete: true, inputTokens: 200,
    cachedTokens: 150, usageReports: 2, toolCalls: 1, outputTokens: 20 });
  doc = new DocumentSession('课程.md', doc.snapshot.text, '', async () => ({}));
  const restored = conversation(doc);
  restored.update({ account: 'test', model: 'test' });
  await restored.restore();
  agent.start.mockImplementationOnce(async () => ({
    answer: '中间', compressed: 0, usedSkills: [], interrupted: '断流',
    usageSnapshot: { reports: 1, counts: { input: 30, output: 5 } },
  }));
  await restored.send('模型', '', undefined, 'continue', '第一问');
  expect(messages().at(-1)).toMatchObject({ id: initial.id, continuations: 1, inputTokens: 230,
    cacheReportedInput: 200, usageReports: 3, toolCalls: 1 });
  const counts = { input: 100, cached: 0, output: 10 };
  agent.start.mockImplementationOnce(async () => ({
    answer: '结尾', compressed: 0, usedSkills: [], activity: [{ status: 'done', tool: 'search_files' }],
    usage: { ...counts, used: 110, window: 8192, estimated: false }, usageSnapshot: { counts, reports: 1 },
  }));
  await restored.send('模型', '', undefined, 'continue', '第一问');
  const result = messages().at(-1)!;
  expect(result).toMatchObject({ id: initial.id, text: '开头中间结尾', continuations: 2,
    inputTokens: 330, cachedTokens: 150, cacheReportedInput: 300, outputTokens: 35, toolCalls: 2,
    usageIncomplete: true, usageReports: 4, usedTokens: 110, contextWindow: 8192 });
  expect(result.durationMs).toBeGreaterThanOrEqual(initial.durationMs!);
  expect(restored.snapshot().usage).toMatchObject({ input: 330, cached: 150, output: 35, used: 110 });
  expect(JSON.stringify(agent.start.mock.calls)).not.toMatch(/usageReports|cachedTokens|usageIncomplete/);
});

it('persists the latest tool usage on a thrown transport error, without fabricating cache hits', async () => {
  const { chat, agent, progress, emit, messages } = setup();
  agent.start.mockImplementationOnce(async ({ id }) => {
    emit(id, { type: 'usage', data: { counts: { input: 123, output: 12 }, reports: 1 } });
    progress(id, '正文');
    await vi.waitFor(() => expect(messages().at(-1)?.text).toBe('正文'));
    throw Error('中断');
  });
  await chat.send('模型', '');
  expect(messages().at(-1)).toMatchObject({ inputTokens: 123, outputTokens: 12, usageIncomplete: true });
  expect(messages().at(-1)?.cachedTokens).toBeUndefined();
});
