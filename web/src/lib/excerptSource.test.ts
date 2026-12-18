import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { renderedSource } from './excerptSource';
import { livePreviewState } from './renderState';
import { syntaxModel } from './syntaxModel';

function excerpt(doc: string, selected: string, preview = true) {
  const state = EditorState.create({ doc, extensions: [syntaxModel, livePreviewState.init(() => preview)] });
  const from = doc.lastIndexOf(selected);
  return renderedSource(state, from, from + selected.length);
}

describe('split excerpts', () => {
  it('retains complete delimiters at the selection boundaries, including nested ones', () => {
    expect(excerpt('原文 **重点** 和 ==小结==。', '重点** 和 ==小结')).toBe('**重点** 和 ==小结==');
    expect(excerpt('***重点***', '重点')).toBe('***重点***');
    expect(excerpt('A `const a` B', 'const a')).toBe('`const a`');
  });
  it('keeps partial ranges literal and respects source mode', () => {
    expect(excerpt('**原文片段**', '文片')).toBe('文片');
    expect(excerpt('**原文片段**', '原文片段', false)).toBe('原文片段');
    expect(excerpt('**文字** 后面', '后面')).toBe('后面');
    expect(excerpt('==前== **后**', '后')).toBe('**后**');
  });
  it('retains structural line prefixes when the full line was selected', () => {
    for (const head of ['## ', '> ', '> [!note] ', '- ', '1. ', '- [x] ']) {
      expect(excerpt(head + '例子', '例子')).toBe(head + '例子');
    }
    expect(excerpt('## 开始结束', '开始')).toBe('开始');
  });
  it('retains code language and closing fence without altering internal whitespace', () => {
    const code = 'const s = "**a**"\n  log(s)';
    const block = '```ts\n' + code + '\n```';
    expect(excerpt(block, code)).toBe(block);
    expect(excerpt(block, 'log(s)')).toBe('log(s)');
    expect(excerpt(block, 'a')).toBe('a');
  });
});
