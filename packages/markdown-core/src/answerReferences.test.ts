import { it, expect } from 'vitest';
import { analyzeMarkdown } from './syntax.js';
import { answerReferencePlan, answerNumbering, answerTargetBefore } from './answerReferences.js';
import { contentTargets, contentReferenceLabel } from './contentTargets.js';
import { equations } from './equations.js';
import { agentPage, appendAgentMessage, newAgentPage, streamingAnswer } from './agentPage.js';

const table = '|键|值|\n|---|---|\n|x|1|';
const samples = [
  ['eq-energy', '\\[E=mc^2\\] ^eq-energy'],
  ['mermaid-flow', '~~~mermaid\nflowchart LR\n A-->B\n~~~\n^mermaid-flow'],
  ['svg-svg', '~~~svg\n<svg/>\n~~~\n^svg-svg'],
  ['code-python', '~~~python\nprint(42)\n~~~\n^code-python'],
  ['html-demo', '~~~html\n<button>go</button>\n~~~\n^html-demo'],
  ['table-data', table + '\n\n^table-data'],
  ['note-test', '> [!note] 说明\n> 内容 ^note-test'],
];

it.each(samples)('preserves %s outside the answer and assigns each use to its preceding definition', (id, definition) => {
  const ref = '[[^' + id + ']]';
  const text = [ref, definition, ref, definition, ref + ' [[^' + id + '|说明]]'].join('\n\n');
  const model = analyzeMarkdown(streamingAnswer(text));
  const positions = Array.from(model.text.matchAll(/\[\[\^/g), m => m.index!);
  const local = positions.map(pos => answerTargetBefore(model, id, pos)?.focus.from);
  expect(local[0]).toBeUndefined();
  expect(local[1]).toBeLessThan(local[2]!);
  expect(local[2]).toBe(local[3]);
  const plan = answerReferencePlan(text)!;
  expect(plan.names).toEqual([id]);
  const result = plan.resolve([id, id + '-2']);
  expect(result).toBe([ref, definition + '-3', '[[^' + id + '-3]]', definition + '-4',
    '[[^' + id + '-4]] [[^' + id + '-4|说明]]'].join('\n\n'));
  expect(contentTargets(analyzeMarkdown(result)).issues).toEqual([]);
  expect(answerReferencePlan(result)!.resolve([id, id + '-2'])).toBe(result);
});

it('reserves original names, skips examples and preserves line endings and aliases', () => {
  const literal = '\x60[[^eq-m]]\x60\n\n~~~text\n$$x$$ ^eq-m\n[[^eq-m]]\n~~~';
  const raw = ['$$y$$ ^eq-m', literal, '[[^eq-m|m]] [[^eq-more]]', '$$z$$ ^eq-m-2'].join('\n\n');
  const plan = answerReferencePlan(raw.replaceAll('\n','\r\n'))!;
  expect(plan.resolve(['eq-m'])).toBe(['$$y$$ ^eq-m-3', literal, '[[^eq-m-3|m]] [[^eq-more]]',
    '$$z$$ ^eq-m-2'].join('\n\n').replaceAll('\n','\r\n'));
  for (const body of [literal, '[[^eq-m]]', '$$x$$', '~~~html\n<iframe/>\n~~~\n^html-bad',
    '~~~python\nx\n~~~\n\n^code-distant',table+'\n^table-glued']) expect(answerReferencePlan(body)).toBeUndefined();
});

it('continues each counter from the whole page and agrees with final saved targets', () => {
  let doc = newAgentPage();
  function append(role: 'user'|'assistant', text: string) {
    doc += appendAgentMessage(analyzeMarkdown(doc), role, text).insert;
  }
  append('user', '推导');
  append('assistant', '# 第一章\n\n$$x\\tag{A}$$\n\n$$y\\notag$$\n\n' + samples.map(x=>x[1]).join('\n\n'));
  append('user', '继续');
  const prefix = analyzeMarkdown(doc);
  const text = samples.map(x => x[1]).join('\n\n') + '\n\n# 下一章\n\n$$z$$ ^eq-final';
  const preview = analyzeMarkdown(streamingAnswer(text));
  preview.numberingStart = answerNumbering(prefix);
  const expected = contentTargets(preview).targets.map(t => contentReferenceLabel(t, null));
  expect(expected).toEqual(['Eq. (1-3)','Mermaid 1-2','SVG 1-2','Code 1-2','HTML 1-2','Table 1-2','Note 1-2','Eq. (2-1)']);
  append('assistant',answerReferencePlan(text)!.resolve(samples.map(x => x[0])));
  const model = analyzeMarkdown(doc), from = agentPage(model)!.messages.at(-1)!.from;
  expect(contentTargets(model).targets.filter(t => t.focus.from >= from && t.kind !== 'message')
    .map(t => contentReferenceLabel(t,null))).toEqual(expected);
  const next = analyzeMarkdown('$$a$$');
  next.numberingStart = answerNumbering(analyzeMarkdown('# A\n\n$$a$$\n\n# B'));
  expect(equations(next)[0].number).toBe('2-1');
});
