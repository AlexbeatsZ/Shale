import { expect, it } from 'vitest';
import { analyzeMarkdown, mathRegions } from '@shale/markdown-core';
import { mathModeChange } from './mathMode';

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
it('preserves physical TeX comment boundaries by refusing unsafe inline conversion', () => {
  expect(() => mathModeChange(analyzeMarkdown('$$\nx % comment\n+y\n$$'), 0)).toThrow('注释');
});
