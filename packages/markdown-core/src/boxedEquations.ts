import { equations, type Equation } from './equations.js';
import type { MarkdownModel } from './syntax.js';
import type { SourceChange } from './source.js';

/** Small lexical command check within known TeX, following mathTags' comment/verb rules. */
export function hasBoxedCommand(tex: string): boolean {
  return boxedCommandRanges(tex).length > 0;
}

function boxedCommandRanges(tex: string): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  for (let at = 0; at < tex.length; at++) {
    if (tex[at] === '%') {
      const end = tex.indexOf('\n', at); if (end < 0) break;
      at = end; continue;
    }
    if (tex[at] !== '\\') continue;
    const name = /^[A-Za-z]+/.exec(tex.slice(at + 1))?.[0];
    if (!name) { at++; continue; } // Consume escaped backslashes and percent signs as one token.
    const from = at;
    at += name.length;
    if (name === 'boxed') ranges.push({ from, to: at + 1 });
    if (name === 'verb') {
      let delimiter = at + 1;
      if (tex[delimiter] === '*') delimiter++;
      if (delimiter >= tex.length) break;
      const end = tex.indexOf(tex[delimiter], delimiter + 1);
      if (end < 0) break;
      at = end;
    }
  }
  return ranges;
}

/** Keep argument braces: they preserve TeX grouping after every real boxed command is removed. */
export function unboxEquation(model: MarkdownModel, from: number): SourceChange[] {
  const equation = equations(model).find(value => value.from === from);
  if (!equation) throw new Error('原公式已不存在');
  // Scan source coordinates, including quote prefixes, rather than projected TeX offsets.
  return boxedCommandRanges(model.text.slice(equation.bodyFrom, equation.bodyTo))
    .map(range => ({ from: equation.bodyFrom + range.from, to: equation.bodyFrom + range.to, insert: '' }));
}

const cache = new WeakMap<MarkdownModel, readonly Equation[]>();
/** A projection of the shared display-equation index, never another Markdown/TeX parser. */
export function boxedEquations(model: MarkdownModel): readonly Equation[] {
  let value = cache.get(model);
  if (!value) { value = equations(model).filter(equation => hasBoxedCommand(equation.tex)); cache.set(model, value); }
  return value;
}
