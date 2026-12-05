import { analyzeMarkdown, equations, mathRegions, sourceLinePrefix, type MarkdownModel, type SourceChange } from '@shale/markdown-core';
import { collapseInlineMath } from './writing/mathLayout';

/** Preserve the formula body; the existing model owns delimiters and identities. */
export function mathModeChange(model: MarkdownModel, from: number): SourceChange {
  const formula = mathRegions(model).find(region => region.from === from);
  if (!formula?.closed || formula.kind !== 'dollar') throw new Error('此公式暂不支持切换显示方式');
  const { text } = model;
  if (formula.display && equations(model).some(equation => equation.from === formula.from && equation.id))
    throw new Error('请先处理此公式的稳定引用，再切换为行内公式');
  const before = text.slice(text.lastIndexOf('\n', formula.openFrom - 1) + 1, formula.openFrom);
  const prefix = sourceLinePrefix(before);
  if (formula.display) {
    const wrapped = collapseInlineMath('$' + formula.tex.trim() + '$');
    const inline = mathRegions(analyzeMarkdown(wrapped), ['math'], { multilineInline: true })[0];
    if (!inline || inline.tex.includes('\n') || /(^|[^\\])\\tag\b/.test(inline.tex))
      throw new Error('此公式包含需要独立行保留的注释、原样文本或 tag，请先编辑源码');
    return { from: formula.from, to: formula.to, insert: (formula.from < formula.openFrom ? before : '') + wrapped };
  }
  const end = text.indexOf('\n', formula.to), after = text.slice(formula.to, end < 0 ? text.length : end);
  return { from: formula.from, to: formula.to, insert:
    (before.slice(prefix.length).trim() ? '\n' + prefix : '') + '$$' + formula.tex + '$$' + (after.trim() ? '\n' + prefix : '') };
}
