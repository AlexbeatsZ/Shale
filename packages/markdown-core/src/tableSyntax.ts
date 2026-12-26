import { Table, type BlockContext, type Element, type LeafBlock, type LeafBlockParser, type Line, type MarkdownConfig } from '@lezer/markdown';

function escaped(text: string, at: number, start: number): boolean {
  let n = 0;
  while (at > start && text[--at] === '\\') n++;
  return n % 2 !== 0;
}

/** Find the end of a complete, single-line TeX pair; never carry a pending
 * opener into the next row. Match the native math delimiter conventions. */
function mathEnd(text: string, from: number, start: number, to: number, previousEnd: number): number | undefined {
  if (escaped(text, from, start)) return;
  const tex = text[from] === '\\' && (text[from + 1] === '(' || text[from + 1] === '[');
  if (tex) {
    const close = text[from + 1] === '(' ? '\\)' : '\\]';
    const open = text.slice(from, from + 2);
    for (let i = from + 2; i + 1 < to; i++) {
      if (text.startsWith(close, i) && !escaped(text, i, start)) return i + 2;
      if (text.startsWith(open, i) && !escaped(text, i, start)) return;
    }
    return;
  }
  if (text[from] !== '$') return;
  const display = text[from + 1] === '$', width = display ? 2 : 1;
  const empty = display && text.slice(from, from + 4) === '$$$$' && text[from + 4] !== '$';
  if ((text[from - 1] === '$' && previousEnd !== from) || (text[from + width] === '$' && !empty)) return;
  if (!display && /\s/.test(text[from + 1] ?? '')) return;
  let depth = 0, fallback: number | undefined;
  for (let i = from + width; i < to; i++) {
    if (text[i] === '{' || text[i] === '}') {
      if (!escaped(text, i, start)) depth = Math.max(0, depth + (text[i] === '{' ? 1 : -1));
    } else if (text[i] === '$' && !escaped(text, i, start) && (display
      ? i + 1 < to && text[i + 1] === '$'
      : text[i + 1] !== '$' && !/\d/.test(text[i + 1] ?? '') && !/\s/.test(text[i - 1] ?? ''))) {
      if (!depth) return i + width;
      fallback ??= i + width;
      if (display) i++;
    }
  }
  return fallback;
}

/** The one separator scanner used by both the GFM extension and source edits.
 * Only complete TeX pairs protect bare pipes; code spans still follow GFM. */
export function tablePipes(text: string, start = 0, to = text.length): number[] {
  if (!text.slice(start, to).includes('|')) return [];
  const pipes: number[] = [];
  const ticks = new Map<number, number>();
  const nextByWidth = new Map<number, number>();
  const matches = [...text.slice(start, to).matchAll(/`+/g)];
  for (let i = matches.length - 1; i >= 0; i--) {
    const m = matches[i], at = start + m.index!, width = m[0].length;
    const next = nextByWidth.get(width);
    if (next !== undefined) ticks.set(at, next + width);
    nextByWidth.set(width, at);
  }
  let codeUntil = -1, previousEnd = -1;
  for (let p = start; p < to; p++) {
    if (p >= codeUntil && text[p] === '`' && !escaped(text, p, start)) {
      codeUntil = ticks.get(p) ?? -1;
    }
    if (p >= codeUntil && (text[p] === '$' || text[p] === '\\')) {
      const end = mathEnd(text, p, start, to, previousEnd);
      if (end !== undefined) { previousEnd = end; p = end - 1; continue; }
    }
    if (text[p] === '|' && !escaped(text, p, start)) pipes.push(p);
  }
  return pipes;
}

// Keep the upstream Lezer GFM table nodes and leaf-block grammar. Its row
// scanner is the only semantic change (Lezer @lezer/markdown, MIT license).
function parseRow(cx: BlockContext, line: string, start = 0, elements?: Element[], offset = 0): number {
  const pipes = new Set(tablePipes(line, start));
  let count = 0, first = true, cellStart = -1, cellEnd = -1, esc = false;
  const parseCell = () => elements!.push(cx.elt('TableCell', offset + cellStart, offset + cellEnd,
    cx.parser.parseInline(line.slice(cellStart, cellEnd), offset + cellStart)));
  for (let i = start; i < line.length; i++) {
    const c = line[i];
    if (pipes.has(i)) {
      if (!first || cellStart > -1) count++;
      first = false;
      if (elements) {
        if (cellStart > -1) parseCell();
        elements.push(cx.elt('TableDelimiter', offset + i, offset + i + 1));
      }
      cellStart = cellEnd = -1;
    } else if (esc || c !== ' ' && c !== '\t') {
      if (cellStart < 0) cellStart = i;
      cellEnd = i + 1;
    }
    esc = !esc && c === '\\';
  }
  if (cellStart > -1) { count++; if (elements) parseCell(); }
  return count;
}
const delimiterLine = /^\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/;
class MathTableParser implements LeafBlockParser {
  rows: false | null | Element[] = null;
  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (this.rows === null) {
      this.rows = false;
      const lineText = line.text.slice(line.pos);
      if ([45, 58, 124].includes(line.next) && delimiterLine.test(lineText)) {
        const header: Element[] = [];
        if (parseRow(cx, leaf.content, 0, header, leaf.start) === parseRow(cx, lineText)) {
          this.rows = [cx.elt('TableHeader', leaf.start, leaf.start + leaf.content.length, header),
            cx.elt('TableDelimiter', cx.lineStart + line.pos, cx.lineStart + line.text.length)];
        }
      }
    } else if (this.rows) {
      const content: Element[] = [];
      parseRow(cx, line.text, line.pos, content, cx.lineStart);
      this.rows.push(cx.elt('TableRow', cx.lineStart + line.pos, cx.lineStart + line.text.length, content));
    }
    return false;
  }
  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    if (!this.rows) return false;
    cx.addLeafElement(leaf, cx.elt('Table', leaf.start, leaf.start + leaf.content.length, this.rows));
    return true;
  }
}
export const mathTableSyntax: MarkdownConfig = {
  defineNodes: Table.defineNodes,
  parseBlock: [{
    name: 'Table', before: 'SetextHeading',
    leaf: (_, leaf) => tablePipes(leaf.content).length ? new MathTableParser() : null,
    endLeaf(cx, line, leaf) {
      if (leaf.parsers.some(p => p instanceof MathTableParser) || !tablePipes(line.text, line.basePos).length) return false;
      const next = cx.peekLine();
      return delimiterLine.test(next) && parseRow(cx, line.text, line.basePos) === parseRow(cx, next, line.basePos);
    },
  }],
};
