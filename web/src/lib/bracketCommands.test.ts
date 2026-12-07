import { describe, expect, it } from 'vitest';
import { analyzeMarkdown } from '@shale/markdown-core';
import { bracketPairChanges, type BracketTarget } from './bracketCommands';

function change(source: string, selected: string, target: BracketTarget) {
  const from = source.indexOf(selected);
  if (from < 0) throw new Error('Missing fixture selection');
  const edits = bracketPairChanges(analyzeMarkdown(source), from, from + selected.length, target);
  return edits.toReversed().reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
}
describe('leftmost selected bracket and its partner', () => {
  it('converts outer TeX delimiters from broad selections without wrapping or reformatting', () => {
    const source = String.raw`before \(\boxed{ [x+(y)] }\) after`;
    expect(change(source, String.raw`\(\boxed{ [`, '[')).toBe(String.raw`before \[\boxed{ [x+(y)] }\] after`);
    expect(change(source, String.raw`\(\boxed{ [`, null)).toBe(String.raw`before \boxed{ [x+(y)] } after`);
    expect(change(String.raw`\[x+1\]`, String.raw`1\]`, '(')).toBe(String.raw`\(x+1\)`);
  });
  it('selects the leftmost closing bracket instead of an outer pair opened earlier', () => {
    expect(change('(a[b]c)', ']c)', '{')).toBe('(a{b}c)');
    expect(change(String.raw`\([x+(y)]\)`, String.raw`]\)`, '(')).toBe(String.raw`\((x+(y))\)`);
  });
  it('changes only one pair and preserves content, siblings and whitespace', () => {
    expect(change('before (a [b] c) and (d)', '(a [b]', '{')).toBe('before {a [b] c} and (d)');
    expect(change('（甲【乙】）', '甲【乙', '(')).toBe('（甲(乙)）');
  });
  it('uses the existing TeX matcher for groups, scalable and named brackets', () => {
    expect(change(String.raw`$\left[ x+\{y\} \right]$`, String.raw`\left[ x`, '{')).toBe(String.raw`$\left\{ x+\{y\} \right\}$`);
    expect(change(String.raw`$\left[ x \right]$`, String.raw`\right]`, null)).toBe('$ x $');
    expect(change(String.raw`$\langle x \rangle$`, String.raw`\langle`, '[')).toBe('$[ x ]$');
    expect(change(String.raw`$\frac{a}{b}$`, '{a', '(')).toBe(String.raw`$\frac(a){b}$`);
    expect(change(String.raw`$\{x\}$`, String.raw`\{`, '(')).toBe('$(x)$');
  });
  it('does not skip unmatched punctuation or act on empty/bracket-free selection', () => {
    expect(() => change('(a] [b]', '(a] [', '{')).toThrow('没有匹配项');
    expect(change('(abc)', 'abc', '[')).toBe('(abc)');
    expect(bracketPairChanges(analyzeMarkdown('(a)'), 0, 0, '[')).toEqual([]);
  });
  it('ignores brackets in TeX comments and pairs across newlines', () => {
    expect(change('$$[x % stray )\n+y]$$', '[x', '(')).toBe('$$(x % stray )\n+y)$$');
    expect(change('a(\nb[c]\n)d', '(\nb[', null)).toBe('a\nb[c]\nd');
  });
});
