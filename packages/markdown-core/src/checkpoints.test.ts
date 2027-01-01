import { expect, it } from 'vitest';
import { appendAgentMessage, newAgentPage, writeAgentAnswer } from './agentPage.js';
import { DocumentSession } from './session.js';

it('undoes one streamed answer, including its final header, without undoing the question', async () => {
  const doc = new DocumentSession('test.md', newAgentPage().replaceAll('\n', '\r\n'), '', async () => ({}));
  doc.edit(0, [appendAgentMessage(doc.analysis, 'user', '问题')]);
  const question = doc.snapshot.raw;
  const id = 'msg-a-' + 'e'.repeat(32);
  for (let n = 1; n <= 20; n++) {
    const change = writeAgentAnswer(doc.analysis, id, '答案'.repeat(n), '', '', { durationMs: String(n) }, n < 20);
    doc.edit(doc.snapshot.version, [change], 'checkpoint:request');
    await doc.save();
  }
  const final = doc.snapshot.raw;
  expect(final).toContain('答案'.repeat(20));
  expect(doc.undo()).toBe(true);
  expect(doc.snapshot.raw).toBe(question);
  expect(doc.redo()).toBe(true);
  expect(doc.snapshot.raw).toBe(final);
});

it('retains original raw text across replacement, manual edit, continuation and redo', () => {
  const prefix = '文'.repeat(8000);
  const raw = prefix + '旧🙂\r\n字\r尾\n';
  const doc = new DocumentSession('test.md', raw, '', async () => ({}));
  const replace = (insert: string, origin = 'checkpoint:first', from = prefix.length) =>
    doc.edit(doc.snapshot.version, [{ from, to: doc.snapshot.text.length, insert }], origin);
  replace('1'); replace('12');
  replace('user', 'input'); replace('3'); replace('34');
  replace('345', 'checkpoint:next'); replace('6', 'checkpoint:next', prefix.length + 2);
  for (const expected of ['345', '34', 'user', '12', raw.slice(prefix.length)]) {
    expect(doc.undo()).toBe(true);
    expect(doc.snapshot.raw).toBe(prefix + expected);
  }
  expect(doc.undo()).toBe(false);
  for (let i = 0; i < 5; i++) expect(doc.redo()).toBe(true);
  expect(doc.snapshot.raw).toBe(prefix + '346');
});
