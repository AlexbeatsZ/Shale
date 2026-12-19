import { mathRegions, type MarkdownModel, type SourceChange } from '@shale/markdown-core';
import type { EditorView } from '@codemirror/view';
import { autoBracketPairs } from './autoBrackets';
import { parser } from './writing/latex/parser/mathjax/latex-parser';
import { EquationText } from './writing/latex/utils/tokenizer';
import { findFormulaBrackets } from './writing/latex/utils/bracketPairs';
import { sourceOf } from './syntaxModel';
import { nativeVimStates } from './vimState';
import { contextOf } from './renderContext';

type Token = { from: number; to: number };
type Pair = { open: Token; close: Token; kind: 'math' | 'tex' | 'plain' | 'escaped' };
export type BracketTarget = '[' | '(' | '{' | null;
const closing = { '[': ']', '(': ')', '{': '}' };

const bracketCharacters = new Set(autoBracketPairs.join(''));

/** Reuse the formula parser's pairing rules; prose uses the editor's bracket set. */
export function bracketPairChanges(model: MarkdownModel, from: number, to: number, target: BracketTarget, blockCursor = false): SourceChange[] {
  const atCursor = from === to;
  if (atCursor) {
    // A TeX token may also cover a backslash, command name or whitespace.
    if (!blockCursor) from--;
    if (!bracketCharacters.has(model.text[from])) return [];
    to = from + 1;
  }
  const { text } = model, pairs: Pair[] = [], errors: Token[] = [];
  const regions = mathRegions(model);
  for (const region of regions) {
    if (region.delimiter && region.closed) pairs.push({ kind: 'math',
      open: { from: region.openFrom, to: region.bodyFrom }, close: { from: region.bodyTo, to: region.to } });
    const chars = text.slice(region.bodyFrom, region.bodyTo).split('');
    let next = region.bodyFrom;
    for (const segment of region.segments) {
      for (let p = next; p < segment.from; p++) if (chars[p - region.bodyFrom] !== '\n') chars[p - region.bodyFrom] = ' ';
      next = segment.to;
    }
    for (let p = next; p < region.bodyTo; p++) if (chars[p - region.bodyFrom] !== '\n') chars[p - region.bodyFrom] = ' ';
    const body = chars.join(''), offset = (token: Token) => ({ from: token.from + region.bodyFrom, to: token.to + region.bodyFrom });
    for (const bracket of findFormulaBrackets(parser.parse(body).topNode.firstChild, new EquationText(body, 0, body.length))) {
      if (bracket.kind === 'pair') pairs.push({ kind: 'tex', open: offset(bracket.open), close: offset(bracket.close) });
      else errors.push(offset(bracket.range));
    }
  }
  const prosePairs = new Map(autoBracketPairs.map(pair => [pair[0], pair[1]]));
  const proseCloses = new Set(prosePairs.values());
  const stack: (Token & { symbol: string; escaped: boolean })[] = [];
  let regionIndex = 0;
  for (let p = 0; p < text.length; p++) {
    while (regionIndex < regions.length && regions[regionIndex].to <= p) regionIndex++;
    if (regions[regionIndex]?.from <= p) { p = regions[regionIndex].to - 1; continue; }
    const start = p, escaped = text[p] === '\\';
    if (escaped) p++;
    const symbol = text[p];
    if (prosePairs.has(symbol)) stack.push({ from: start, to: p + 1, symbol, escaped });
    else if (proseCloses.has(symbol)) {
      const open = stack.pop(), close = { from: start, to: p + 1 };
      if (open && prosePairs.get(open.symbol) === symbol && open.escaped === escaped)
        pairs.push({ open, close, kind: escaped ? 'escaped' : 'plain' });
      else { if (open) errors.push(open); errors.push(close); }
    }
  }
  errors.push(...stack);
  const selected = [...pairs.flatMap(pair => [pair.open, pair.close].map(token => ({ token, pair }))),
    ...errors.map(token => ({ token, pair: undefined }))]
    .filter(({ token }) => token.from < to && from < token.to).sort((a, b) => a.token.from - b.token.from)[0];
  if (!selected) return [];
  if (!selected.pair) throw new Error(!atCursor ? '选区最左侧的括号没有匹配项' :
    blockCursor ? '当前括号没有匹配项' : '光标左侧的括号没有匹配项');
  const { pair } = selected;
  const replace = (token: Token, symbol: string) => {
    if (target === null) return '';
    const raw = text.slice(token.from, token.to);
    if (pair.kind === 'math' || pair.kind === 'escaped') return '\\' + symbol;
    if (pair.kind === 'tex') {
      const prefix = /^\\(?:left|right)\s*/.exec(raw)?.[0] ?? '';
      return prefix + ((prefix || raw.startsWith('\\')) && target === '{' ? '\\' : '') + symbol;
    }
    return symbol;
  };
  return [pair.open, pair.close].map((token, side) => ({ ...token,
    insert: replace(token, target === null ? '' : side ? closing[target] : target) }));
}

export function changeSelectedBracketPair(view: EditorView, target: BracketTarget): boolean {
  if (view.state.readOnly || view.composing) return false;
  const selection = view.state.selection.main;
  const mode = nativeVimStates.get(view)?.mode;
  const blockCursor = mode === 'normal' || mode === 'replace' || mode === 'visual';
  if (selection.empty && selection.head === (blockCursor ? view.state.doc.length : 0)) return false;
  const source = sourceOf(view.state);
  try {
    const edits = bracketPairChanges(source.model, source.from + selection.from, source.from + selection.to, target, blockCursor);
    if (!edits.length) return false;
    if (edits.some(edit => edit.from < source.from || edit.to > source.from + view.state.doc.length))
      throw new Error('匹配括号位于当前可编辑范围之外');
    const changes = view.state.changes(edits.map(edit => ({ ...edit, from: edit.from - source.from, to: edit.to - source.from })));
    view.dispatch({ changes, selection: view.state.selection.map(changes), userEvent: 'input.bracket-pair' });
    view.focus();
    return true;
  } catch (error) { contextOf(view).reportError?.(String(error)); return false; }
}
