import { describe, expect, it } from 'vitest';
import { analyzeMarkdown, boxedEquations, hasBoxedCommand, unboxEquation } from './index.js';

it('unboxes every actual command while retaining arguments, grouping, identity and literal commands', () => {
  const raw = '> $$\\boxed{a+\\boxed{b}}+\\boxed {c}+\\verb|\\boxed{x}|+\\\\boxed{literal}$$ ^eq-keep';
  const model = analyzeMarkdown(raw), [equation] = boxedEquations(model);
  let next = raw;
  for (const change of unboxEquation(model, equation.from).reverse()) next = next.slice(0, change.from) + change.insert + next.slice(change.to);
  expect(next).toBe('> $${a+{b}}+ {c}+\\verb|\\boxed{x}|+\\\\boxed{literal}$$ ^eq-keep');
  expect(boxedEquations(analyzeMarkdown(next))).toEqual([]);
});

describe('boxed display formula selection', () => {
  it.each([
    [String.raw`\boxed{x}`, true], [String.raw`\boxed {x}`, true], [String.raw`x + \boxed{y}`, true],
    [String.raw`\\boxed{x}`, false], [String.raw`\\\boxed{x}`, true],
    [String.raw`\boxedness{x}`, false], [String.raw`% \boxed{x}`, false],
    ['% ignored \\boxed{x}\n\\boxed{y}', true], [String.raw`\% \boxed{x}`, true],
    [String.raw`\verb|\boxed{x}|`, false], [String.raw`\verb*+\boxed{x}+`, false],
    [String.raw`\verb|\boxed{x}| \boxed{y}`, true],
  ])('checks real commands in %s', (tex, expected) => expect(hasBoxedCommand(tex)).toBe(expected));

  it('uses complete immutable equation models and excludes literal, inline and commented examples', () => {
    const source = [
      '`$$\\boxed{code}$$`', '$\\boxed{inline}$', '%% $$\\boxed{comment}$$ %%',
      '```tex\n$$\\boxed{fence}$$\n```', '$$\\\\boxed{escaped}$$', '$$% \\boxed{texcomment}\nx$$',
      '$$\\verb|\\boxed{verb}|$$', '$$\\boxed{before}$$', '# First', '# Empty',
      '> [!tip] Container\n> $$\n> \\boxed{after}\n> $$ ^eq-after',
    ].join('\n\n');
    const model = analyzeMarkdown(source);
    const selected = boxedEquations(model);
    expect(selected.map(equation => equation.tex.trim())).toEqual([String.raw`\boxed{before}`, String.raw`\boxed{after}`]);
    expect(selected.map(equation => equation.number)).toEqual(['0-4', '2-1']);
    expect(selected[1].id).toBe('eq-after');
    expect(boxedEquations(model)).toBe(selected);
    expect(model.text).toBe(source);
  });
});
