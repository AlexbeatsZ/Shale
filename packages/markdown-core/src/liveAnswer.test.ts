import { expect, it } from 'vitest';
import { agentPage, answerParts, appendAgentMessage, newAgentPage, resumeAnswer, writeAgentAnswer } from './agentPage.js';
import { answerReferencePlan } from './answerReferences.js';
import { contentTargets } from './contentTargets.js';
import { analyzeMarkdown } from './syntax.js';

const svg = '~~~svg\n<svg width="36" height="20"><rect width="30" height="18"/></svg>\n~~~';
function turn() {
  const start = newAgentPage();
  let text = start + appendAgentMessage(analyzeMarkdown(start), 'user', '请绘图').insert;
  const id = 'msg-a-' + 'a'.repeat(32);
  return (raw: string, pending = true) => {
    const doc = analyzeMarkdown(text);
    const { body, rest } = answerParts(raw, pending);
    const used = ['svg-flow', ...contentTargets(doc).targets.map(t => t.id)];
    const value = answerReferencePlan(body, doc)?.resolve(used) ?? body;
    const change = writeAgentAnswer(doc, id, value, rest, '模型', { effort: 'high' }, pending);
    text = text.slice(0, change.from) + change.insert;
    const next = analyzeMarkdown(text);
    const page = agentPage(next)!;
    expect(page.messages).toHaveLength(2);
    const message = page.messages[1];
    expect(message.id).toBe(id);
    expect(message.state).toBe(pending ? 'streaming' : undefined);
    return { message, charts: contentTargets(next).targets.filter(t => t.kind === 'svg').map(t => t.id) };
  };
}

it('keeps live names through collisions, additional labels, and later citations', () => {
  const write = turn();
  const first = svg + '\n^svg-flow\n\n见 [[^svg-flow]]。\n\n';
  expect(write(first).charts).toEqual(['svg-flow-2']);
  const mid = write(first + svg);
  expect(mid.charts[1]).toMatch(/^svg-a/);
  const more = first + svg + '\n^svg-late\n\n见 [[^svg-late]]。\n\n' + first;
  const saved = write(more, false);
  expect(saved.charts).toEqual([...mid.charts,'svg-flow-3']);
  expect(saved.message.text).toContain('[[^' + mid.charts[1] + ']]');
  expect(saved.message.text).toContain('[[^svg-flow-3]]');
});
it.each(['\n\n','\n\n$$G=H-', '\n\n~~~svg\n<svg', '\n\n![[教材', '\n\n@助手{} ^msg-a-'+'b'.repeat(32), '\n\n~~~html\n<script>fetch("x")</script>\n~~~'])('preserves the chart and incomplete suffix %s', suffix => {
  const write = turn();
  const first = write(svg);
  const mid = write(svg + suffix);
  expect(mid.charts).toEqual(first.charts);
  expect(resumeAnswer(mid.message)).toBe(svg + suffix);
  const saved = write(svg + suffix, false);
  expect(saved.charts.slice(0, first.charts.length)).toEqual(first.charts);
  if (suffix === '\n\n$$G=H-') expect(saved.message.text).toBe(svg + '\n\n$$G=H-\n$$');
  if (suffix === '\n\n~~~svg\n<svg') expect(saved.message.text).toBe(svg + '\n\n~~~svg\n<svg\n~~~');
});

it('streams and finalizes answers with malformed provider LaTeX and cross-references', () => {
  const write = turn();
  const body = '固体酸的参数是 \\(\\mathrm p}K_{\\mathrm a}\\)。\n\n$$\n\\mathrm p}H = -\\lg[\\ce{H+}]\n$$ ^eq-ph\n\n见 [[^eq-ph]]。';
  const mid = write(body, true);
  expect(mid.message.text).toBe(body);
  expect(resumeAnswer(mid.message)).toBe(body);
  const saved = write(body, false);
  expect(saved.message.text).toBe(body);
});
it('preserves named diagrams through unsafe text and incomplete lines later in a lesson', () => {
  const write = turn();
  const start = svg + '\n^svg-a\n\n' + svg + '\n^svg-b\n\n';
  const ids = write(start).charts;
  for (const suffix of ['$$x', '段落\n\n![[', '<script>bad()</script>\n\n继续', '~~~svg\n<svg/>']) {
    const mid = write(start + suffix);
    expect(mid.charts, suffix).toEqual(ids);
    expect(resumeAnswer(mid.message)).toBe(start + suffix);
  }
});

it.each([['\\[', '\\]'], ['$$', '$$']])('reversibly closes nested environments inside %s', (open, close) => {
  const write = turn();
  const head = '前文\n\n' + open + '\n\\begin{aligned}\nA &= \\begin{pmatrix}\nx % \\end{pmatrix}';
  const suffix = '\n\\end{pmatrix}\n\\end{aligned}\n' + close;
  const { message } = write(head + '\n\n');
  expect(message.text).toBe(head + suffix);
  expect(resumeAnswer(message)).toBe(head + '\n\n');
  const edited = { ...message, text: message.text + '手改' };
  expect(resumeAnswer(edited)).toBe(edited.text);
  expect(write(head + '\n + y' + suffix, false).message.text).toBe(head + '\n + y' + suffix);
  expect(turn()(head, false).message.text).toBe(head + suffix);
});

it('keeps TeX examples and link escapes literal during repair', () => {
  for (const text of ['~~~tex\n\\[\n\\begin{matrix}\n~~~', '示例 \x60\\[\x60', '\\\\[', '[标题](book\\(2.md)', '\\[x\\]']) {
    expect(turn()(text, false).message.text).toBe(text);
  }
  expect(turn()('沿 \\(x', false).message.text).toBe('沿 \\(x\\)');
});
