import { describe, expect, it } from 'vitest';
import { analyzeMarkdown } from '@shale/markdown-core';
import { bracketPairChanges, type BracketTarget } from './bracketCommands';

function change(source: string, selected: string | number, target: BracketTarget) {
  const from = typeof selected === 'number' ? selected : source.indexOf(selected);
  const to = typeof selected === 'number' ? selected : from + selected.length;
  if (from < 0) throw new Error('Missing fixture selection');
  const edits = bracketPairChanges(analyzeMarkdown(source), from, to, target);
  return edits.toReversed().reduce((text, edit) => text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
}
describe('leftmost selected bracket and its partner', () => {
  it('targets only the bracket immediately before a caret, including a closing bracket', () => {
    expect(change('(a[b]c)', 1, '[')).toBe('[a[b]c]');
    expect(change('(a[b]c)', 5, '{')).toBe('(a{b}c)');
    expect(change('（甲【乙】）', 5, '(')).toBe('（甲(乙)）');
    expect(change('(a[b]c)', 7, null)).toBe('a[b]c');
    expect(change(String.raw`\(x\)`, 2, '[')).toBe(String.raw`\[x\]`);
    expect(change(String.raw`$\left[ x \right]$`, 7, '{')).toBe(String.raw`$\left\{ x \right\}$`);
    expect(() => change('(a] [b]', 3, '[')).toThrow('光标左侧的括号没有匹配项');
  });
  it('ignores non-brackets even within a delimiter token or next to a bracket', () => {
    for (const source of ['(a) [b]', '(\n)', String.raw`\(x\)`, String.raw`$\left [ x \right]$`, String.raw`$\langle x \rangle$`]) {
      const model = analyzeMarkdown(source);
      for (let pos = 0; pos <= source.length; pos++) {
        if (!pos || !'()[]'.includes(source[pos - 1])) expect(bracketPairChanges(model, pos, pos, null)).toEqual([]);
      }
    }
  });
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
