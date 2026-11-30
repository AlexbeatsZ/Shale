import { describe, expect, it } from 'vitest';
import { markdownOutline } from './OutlineTree';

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
