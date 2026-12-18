import { it, expect } from 'vitest';
import { AgentQuestions, parsePlan, parseQuestions, discover } from './agentInteraction';

it('routes exactly one validated response to the right window or cancels the pending question', async () => {
  const open = new AgentQuestions(), controller = new AbortController();
  const list = parseQuestions({ questions: [{ id: 'choice', question: '要核对哪份资料？' }] });
  const pending = open.ask(1, 'abc', list, controller.signal);
  expect(() => open.respond(2, 'abc', ['A'])).toThrow();
  expect(() => open.respond(1, 'abc', ['  '])).toThrow();
  open.respond(1, 'abc', ['  B  ']);
  await expect(pending).resolves.toEqual({ answers: { choice: 'B' } });
  expect(() => open.respond(1, 'abc', ['C'])).toThrow();
  const next = open.ask(1, 'xyz', list, controller.signal);
  controller.abort();
  await expect(next).rejects.toMatchObject({ name: 'AbortError' });
  expect(() => open.respond(1, 'xyz', ['C'])).toThrow();
  expect(() => parseQuestions({ questions: [...list, ...list] })).toThrow('唯一');
});

it('only accepts one active step and paginates matching extensions', () => {
  const step = { status: 'in_progress', step: '核对资料' };
  expect(() => parsePlan({ plan: [step, step] })).toThrow('一个步骤');
  expect(parsePlan({ plan: [step] }).plan).toEqual([step]);
  const tools = Array.from({ length: 5 }, (_, i) => ({ name: 'sample' + i, description: 'Example' }));
  expect(discover({ query: 'example' }, tools)).toEqual({ tools: tools.slice(0, 4), next: 4 });
  expect(discover({ query: '*', offset: 4 }, tools).tools).toEqual(tools.slice(-1));
  expect(discover({ query: 'other' }, tools).tools).toHaveLength(0);
});
