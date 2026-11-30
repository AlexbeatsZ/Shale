import { equations, type Equation } from './equations.js';
import type { MarkdownModel } from './syntax.js';

/** Small lexical command check within known TeX, following mathTags' comment/verb rules. */
export function hasBoxedCommand(tex: string): boolean {
  for (let at = 0; at < tex.length; at++) {
    if (tex[at] === '%') {
      const end = tex.indexOf('\n', at); if (end < 0) return false;
      at = end; continue;
    }
    if (tex[at] !== '\\') continue;
    const name = /^[A-Za-z]+/.exec(tex.slice(at + 1))?.[0];
    if (!name) { at++; continue; } // Consume escaped backslashes and percent signs as one token.
    at += name.length;
    if (name === 'boxed') return true;
    if (name === 'verb') {
      let delimiter = at + 1;
      if (tex[delimiter] === '*') delimiter++;
      if (delimiter >= tex.length) return false;
      const end = tex.indexOf(tex[delimiter], delimiter + 1);
      if (end < 0) return false;
      at = end;
    }
  }
  return false;
}

const cache = new WeakMap<MarkdownModel, readonly Equation[]>();
/** A projection of the shared display-equation index, never another Markdown/TeX parser. */
export function boxedEquations(model: MarkdownModel): readonly Equation[] {
  let value = cache.get(model);
  if (!value) { value = equations(model).filter(equation => hasBoxedCommand(equation.tex)); cache.set(model, value); }
  return value;
}
