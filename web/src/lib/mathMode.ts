import { analyzeMarkdown, equations, mathRegions, sourceLinePrefix, type MarkdownModel, type SourceChange } from '@shale/markdown-core';
import { collapseInlineMath } from './writing/mathLayout';

/** Preserve the formula body; the existing model owns delimiters and identities. */
export function mathModeChange(model: MarkdownModel, from: number): SourceChange {
  const formula = mathRegions(model).find(region => region.from === from);
  if (!formula?.closed || formula.kind !== 'dollar') throw new Error('此公式暂不支持切换显示方式');
  const { text } = model;
  const inlineOpen = formula.delimiter ? '\\(' : '$', inlineClose = formula.delimiter ? '\\)' : '$';
  const displayOpen = formula.delimiter ? '\\[' : '$$', displayClose = formula.delimiter ? '\\]' : '$$';
  if (formula.display && equations(model).some(equation => equation.from === formula.from && equation.id))
    throw new Error('请先处理此公式的稳定引用，再切换为行内公式');
  const before = text.slice(text.lastIndexOf('\n', formula.openFrom - 1) + 1, formula.openFrom);
  const prefix = sourceLinePrefix(before);
  if (formula.display) {
    const wrapped = collapseInlineMath('$' + formula.tex.trim() + '$');
    const inline = mathRegions(analyzeMarkdown(wrapped), ['math'], { multilineInline: true })[0];
    if (!inline || inline.tex.includes('\n') || /(^|[^\\])\\tag\b/.test(inline.tex))
      throw new Error('此公式包含需要独立行保留的注释、原样文本或 tag，请先编辑源码');
    return { from: formula.from, to: formula.to, insert: (formula.from < formula.openFrom ? before : '') + inlineOpen + inline.tex + inlineClose };
  }
  const end = text.indexOf('\n', formula.to), after = text.slice(formula.to, end < 0 ? text.length : end);
  return { from: formula.from, to: formula.to, insert:
    (before.slice(prefix.length).trim() ? '\n' + prefix : '') + displayOpen + formula.tex + displayClose + (after.trim() ? '\n' + prefix : '') };
}

/** Remove the physical line break immediately before a standalone formula.
 * Structural quote/list prefixes on the formula line are consumed so the
 * formula joins the preceding prose without duplicating its container.
 */
export function joinMathToPreviousLine(model: MarkdownModel, from: number): SourceChange {
  const formula = mathRegions(model).find(region => region.from === from);
  if (!formula?.closed || formula.kind !== 'dollar' || !formula.block) throw new Error('当前公式不是独立行公式');
  const { text } = model;
  const lineFrom = text.lastIndexOf('\n', formula.openFrom - 1) + 1;
  if (lineFrom <= 0) throw new Error('公式前没有可合并的文本');
  const prefix = text.slice(lineFrom, formula.openFrom);
  if (sourceLinePrefix(prefix) !== prefix) throw new Error('公式前缀不是可合并的结构前缀');
  const previous = text.slice(text.lastIndexOf('\n', lineFrom - 2) + 1, lineFrom - 1);
  if (!previous.trim()) throw new Error('公式前没有可合并的文本');
  const before = text[lineFrom - 2] ?? '';
  const after = text[formula.openFrom] ?? '';
  const separator = /\s/.test(before) || /\s/.test(after) ? '' : ' ';
  return { from: lineFrom - 1, to: formula.openFrom, insert: separator };
}

/** Only an explicit single delimiter-character replacement opts into pair conversion. */
export function pairedMathDelimiterChange(model: MarkdownModel, from: number, to: number, insert: string): SourceChange | undefined {
  if (to !== from + 1 || !['(', ')', '[', ']'].includes(insert)) return;
  const formula = mathRegions(model).find(region => region.closed && region.delimiter &&
    (from === region.openFrom + 1 || from === region.bodyTo + 1));
  if (!formula) return;
  const opening = from === formula.openFrom + 1;
  if (opening ? !['(', '['].includes(insert) : ![')', ']'].includes(insert)) return;
  if (formula.display === ['[', ']'].includes(insert)) return;
  return mathModeChange(model, formula.from);
}
