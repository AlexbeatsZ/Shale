import { expect, it } from 'vitest';
import { DocumentSession } from './session.js';
import { analyzeMarkdown } from './syntax.js';
import { agentPage, appendAgentMessage, newAgentPage, safeAnswer } from './agentPage.js';
import { contentTargets } from './contentTargets.js';

it('keeps ordinary markdown and unknown formats out of the composer', () => {
  expect(agentPage(analyzeMarkdown('# shale-page: agent'))).toBeNull();
  expect(agentPage(analyzeMarkdown(newAgentPage().replace('format: 2', 'format: 9')))?.error).toBeTruthy();
});
it('uses single message anchors and one undo per message', () => {
  const doc = new DocumentSession('Course.md', newAgentPage().replaceAll('\n','\r\n'), '', async () => ({}));
  for (const role of ['user', 'assistant'] as const) {
    doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, role, '# 量子力学\n\n$$\nE=mc^2\n$$\n\n|A|B|\n|---|---|\n|1|2|')]);
  }
  expect(agentPage(doc.analysis)?.messages.map(m => m.role)).toEqual(['user', 'assistant']);
  expect(contentTargets(doc.analysis).targets.filter(t => t.kind === 'message')).toHaveLength(2);
  expect(doc.snapshot.raw).toContain('\r\n');
  doc.undo();
  expect(agentPage(doc.analysis)?.messages).toHaveLength(1);
});
it('protects message boundaries and inactive content', () => {
  for (const text of ['\x60\x60\x60js-widget\nrun()\n\x60\x60\x60', '<script>run()</script>', '![](https://invalid.example/pixel)', '**我** ^msg-u-invalid']) {
    expect(safeAnswer(text)).toMatch(/^\x60{3,}text/);
  }
  for (const text of ['取 $a < b$。', '\x60\x60\x60python\nprint(3)\n\x60\x60\x60']) expect(safeAnswer(text)).toBe(text);
  const model = analyzeMarkdown(newAgentPage());
  const inserted = appendAgentMessage(model, 'assistant', '\x60\x60\x60python\nprint(1)');
  const complete = model.text + inserted.insert;
  expect(agentPage(analyzeMarkdown(complete))?.messages).toHaveLength(1);
  expect(agentPage(analyzeMarkdown(complete + inserted.insert))?.error).toBeTruthy();
  expect(agentPage(analyzeMarkdown(complete.replace('^msg-a-', '^msg-u-')))?.error).toBeTruthy();
});

it('resolves only the message body, protecting example headers in code and math', () => {
  const id = 'msg-u-' + 'a'.repeat(32);
  const second = 'msg-a-' + 'b'.repeat(32);
  const example = '**助手** ^' + second;
  const body = ['提问', '', '~~~md', example, '~~~', '', '$$', example, '$$', '', '最后一行'].join('\n');
  const model = analyzeMarkdown(newAgentPage() + '\n**我** ^' + id + '\n\n' + body + '\n\n' + example + '\n\n回答');
  expect(agentPage(model)?.messages.map(m => m.text)).toEqual([body, '回答']);
  const target = contentTargets(model).targets.find(t => t.id === id)!;
  expect(model.text.slice(target.from, target.to)).toEqual(body);
  expect(agentPage(analyzeMarkdown(model.text.replace('^' + second + '\n\n回答', '^msg-a-wrong\n\n回答')))?.error).toBeTruthy();
});

it('keeps model attribution across Markdown reloads without changing message references', () => {
  const doc = analyzeMarkdown(newAgentPage());
  const name = 'Codex/GPT-6.3 Astra';
  const change = appendAgentMessage(doc, 'assistant', '正文', name);
  const saved = analyzeMarkdown(doc.text + change.insert);
  expect(agentPage(saved)?.messages[0]).toMatchObject({ model: name, role: 'assistant', text: '正文' });
  expect(contentTargets(saved).targets[0].label).toBe(name + ' · 正文');
  expect(safeAnswer('**model** ^msg-a-' + '1'.repeat(32))).toMatch(/^\x60{3}text/);
});
