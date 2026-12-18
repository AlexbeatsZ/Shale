import { describe, expect, it } from 'vitest';
import { agentOutline, markdownOutline } from './OutlineTree';

describe('shared Markdown outline hierarchy', () => {
  it('keeps rank-seven headings as leaves without changing structural ranks', () => {
    const nodes = markdownOutline([
      { text: 'Chapter', level: 1 }, { text: 'Local', level: 7 }, { text: 'Local', level: 7 },
      { text: 'Section', level: 2 }, { text: 'Leaf', level: 7 },
    ], 'note', (heading, occurrence) => ({ text: heading.text, occurrence }));
    expect(nodes).toHaveLength(1);
    expect(nodes[0].children.map(node => node.title)).toEqual(['Local', 'Local', 'Section']);
    expect(nodes[0].children.slice(0, 2).map(node => node.children)).toEqual([[], []]);
    expect(nodes[0].children.slice(0, 2).map(node => node.target?.occurrence)).toEqual([0, 1]);
    expect(nodes[0].children[2].children[0].title).toBe('Leaf');
  });
});

describe('agent outline', () => {
  it('groups by question, resets ranks for each message and keeps exact source spans', () => {
    const nodes = agentOutline({ id: 'page', messages: [
      { id: 'q1', role: 'user', from: 100, text: '# 问题' },
      { id: 'a1', role: 'assistant', from: 200, text: '## 同名\n### 子项\n## 同名' },
      { id: 'q2', role: 'user', from: 300, text: '再问' },
      { id: 'a2', role: 'assistant', from: 400, text: '### 同名' },
      { id: 'q3', role: 'user', from: 500, text: '待回答' },
    ] }, [
      { from: 10, to: 14, level: 1, text: '消息外' },
      { from: 100, to: 104, level: 1, text: '问题' },
      { from: 200, to: 205, level: 2, text: '同名' },
      { from: 206, to: 212, level: 3, text: '子项' },
      { from: 213, to: 218, level: 2, text: '同名' },
      { from: 400, to: 406, level: 3, text: '同名' },
    ]);
    expect(nodes.map(n => n.title)).toEqual(['第 1 轮 · 问题', '第 2 轮 · 再问', '第 3 轮 · 待回答']);
    expect(nodes[0].children.map(n => n.target?.from)).toEqual([100, 200, 213]);
    expect(nodes[0].children[1].children[0].title).toBe('子项');
    expect(nodes[1].children[0].target).toEqual({ from: 400, to: 406 });
    expect(nodes[2]).toMatchObject({ target: { from: 500, to: 500 }, children: [] });
  });
});
