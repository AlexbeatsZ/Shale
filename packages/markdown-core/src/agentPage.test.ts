import { expect, it } from 'vitest';
import { DocumentSession } from './session.js';
import { analyzeMarkdown } from './syntax.js';
import { agentPage, appendAgentMessage, newAgentPage, safeAnswer } from './agentPage.js';
import { contentTargets } from './contentTargets.js';

it('keeps ordinary markdown and unknown formats out of the composer', () => {
  expect(agentPage(analyzeMarkdown('# shale-page: agent'))).toBeNull();
  expect(agentPage(analyzeMarkdown(newAgentPage().replace('format: 1', 'format: 9')))?.error).toBeTruthy();
});
it('uses ordinary global ranges and one undo per message', () => {
  const doc = new DocumentSession('Course.md', newAgentPage().replaceAll('\n','\r\n'), '', async () => ({}));
  for (const role of ['user', 'assistant'] as const) {
    doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, role, '# 量子力学\n\n$$\nE=mc^2\n$$\n\n|A|B|\n|---|---|\n|1|2|')]);
  }
  expect(agentPage(doc.analysis)?.messages.map(m => m.role)).toEqual(['user', 'assistant']);
  expect(contentTargets(doc.analysis).targets.filter(t => t.kind === 'range')).toHaveLength(2);
  expect(doc.snapshot.raw).toContain('\r\n');
  doc.undo();
  expect(agentPage(doc.analysis)?.messages).toHaveLength(1);
});
it('protects message boundaries and inactive content', () => {
  for (const text of ['\x60\x60\x60js-widget\nrun()\n\x60\x60\x60', '<script>run()</script>', '![](https://invalid.example/pixel)', '^range-msg-u-99:start']) {
    expect(safeAnswer(text)).toMatch(/^\x60{3,}text/);
  }
  for (const text of ['取 $a < b$。', '\x60\x60\x60python\nprint(3)\n\x60\x60\x60']) expect(safeAnswer(text)).toBe(text);
  const model = analyzeMarkdown(newAgentPage());
  const inserted = appendAgentMessage(model, 'assistant', '\x60\x60\x60python\nprint(1)');
  const complete = model.text + inserted.insert;
  expect(agentPage(analyzeMarkdown(complete))?.messages).toHaveLength(1);
  expect(agentPage(analyzeMarkdown(complete + inserted.insert))?.error).toBeTruthy();
  expect(agentPage(analyzeMarkdown(complete.replace(':end', ':wrong')))?.error).toBeTruthy();
});
