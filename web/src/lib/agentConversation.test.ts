import { afterEach, expect, it, vi } from 'vitest';
import { agentPage, DocumentSession, newAgentPage } from '@shale/markdown-core';
import type { AgentEvent, AgentTurn } from '../../../desktop/src/agentTypes';
import { conversation } from './agentConversation';

let doc: DocumentSession;
vi.mock('./documents', () => ({ documents: { get: () => doc } }));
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
    start, memorySaved: async () => {}, stop: vi.fn(async () => {}),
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
  return { chat, agent, progress, messages: () => agentPage(doc.analysis)!.messages };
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
    accounts, answer: '课堂记录', compressed: 0, usedSkills: [],
    usage: { input: 900, output: 80, cached: 65, cacheReportedInput: 130, used: 360, window: 8192, estimated: false },
  }));
  chat.update({ account: 'codex-plus' });
  await chat.send('模型', '', undefined, undefined, undefined, undefined, 'codex-plus · 自动');
  expect(messages().at(-1)).toMatchObject({ account: accounts.join('、'), inputTokens: 900, outputTokens: 80,
    cacheReportedInput: 130, usedTokens: 360, text: '课堂记录' });
  expect(doc.snapshot.text).not.toContain('codex-plus');
});
