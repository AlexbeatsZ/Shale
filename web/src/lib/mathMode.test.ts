import { expect, it } from 'vitest';
import { analyzeMarkdown, mathRegions } from '@shale/markdown-core';
import { joinMathToPreviousLine, mathModeChange, pairedMathDelimiterChange } from './mathMode';

for (const source of ['before $a+\\alpha$ after', '> $x$ next', '$$a+\\alpha$$', '> $$\n> a+\\alpha\n> $$', '\\[a+\\alpha\\]']) {
  it(`switches formula mode without losing TeX or its quote container: ${source}`, () => {
    const model = analyzeMarkdown(source), formula = mathRegions(model)[0];
    const change = mathModeChange(model, formula.from);
    const next = source.slice(0, change.from) + change.insert + source.slice(change.to);
    const converted = mathRegions(analyzeMarkdown(next))[0];
    expect(converted.display).toBe(!formula.display);
    expect(converted.tex.trim()).toBe(formula.tex.trim());
    if (source.startsWith('>')) expect(next.split('\n').every(line => line.startsWith('>'))).toBe(true);
  });
}
it('refuses to break a stable equation identity', () => {
  expect(() => mathModeChange(analyzeMarkdown('$$x$$ ^eq-example'), 0)).toThrow('稳定引用');
});
it.each([
  ['Before\n$$x$$', 'Before $$x$$'],
  ['> Before\n> $$x$$', '> Before $$x$$'],
  ['- Before\n  $$x$$', '- Before $$x$$'],
] as const)('joins a standalone formula to the preceding line without changing delimiters: %s', (source, expected) => {
  const formula = mathRegions(analyzeMarkdown(source))[0];
  const change = joinMathToPreviousLine(analyzeMarkdown(source), formula.from);
  expect(source.slice(0, change.from) + change.insert + source.slice(change.to)).toBe(expected);
});
it('refuses to join a formula when there is no preceding prose', () => {
  expect(() => joinMathToPreviousLine(analyzeMarkdown('$$x$$'), 0)).toThrow();
});
it('preserves physical TeX comment boundaries by refusing unsafe inline conversion', () => {
  expect(() => mathModeChange(analyzeMarkdown('$$\nx % comment\n+y\n$$'), 0)).toThrow('注释');
});
for (const [source, position, replacement, expected] of [
  ['\\(x+1\\)', 1, '[', '\\[x+1\\]'],
  ['\\(x+1\\)', 6, ']', '\\[x+1\\]'],
  ['\\[x+1\\]', 1, '(', '\\(x+1\\)'],
] as const) it(`pairs an explicit replacement at ${position} of ${source}`, () => {
  const change = pairedMathDelimiterChange(analyzeMarkdown(source), position, position + 1, replacement)!;
  expect(source.slice(0, change.from) + change.insert + source.slice(change.to)).toBe(expected);
});
