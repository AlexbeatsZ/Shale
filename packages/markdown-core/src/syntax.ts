import { parser, GFM, Table, Subscript, Superscript, Emoji } from '@lezer/markdown';
import { mathTableSyntax } from './tableSyntax.js';
import type { Tree } from '@lezer/common';
import { bodyHeadingSyntax } from './bodyHeadings.js';
import { blockEffectSyntax } from './blockEffectSyntax.js';
import { tableCaptionSyntax } from './tableCaptionSyntax.js';
import { footnoteSyntax } from './footnoteSyntax.js';

/**
 * Vault-level Markdown syntax switches (`.shale/markdown.jsonc`, PRD 1.88).
 * Views, metadata, server indexes and attachment references must all parse
 * with the same switches, so they live here as one process-wide setting.
 * Setext headings stay permanently disabled and are not a switch.
 */
export interface MarkdownSyntaxOptions { indentedCode: boolean }
export const defaultMarkdownSyntax: Readonly<MarkdownSyntaxOptions> = Object.freeze({ indentedCode: true });
let syntaxOptions: Readonly<MarkdownSyntaxOptions> = defaultMarkdownSyntax;
export const markdownSyntaxOptions = (): Readonly<MarkdownSyntaxOptions> => syntaxOptions;
/** Stable identity of the parse rules, for caches built from parsed notes. */
export const markdownSyntaxSignature = (options: MarkdownSyntaxOptions = syntaxOptions) => `indentedCode=${options.indentedCode ? 1 : 0}`;
/** Grammar extensions for the current switches; CodeMirror and the shared parser use the same list. */
export function nativeMarkdownExtensions(options: MarkdownSyntaxOptions = syntaxOptions) {
  return [{ remove: ['SetextHeading', ...(options.indentedCode ? [] : ['IndentedCode'])] }, GFM.filter(extension => extension !== Table), mathTableSyntax,
    bodyHeadingSyntax, blockEffectSyntax, tableCaptionSyntax, footnoteSyntax];
}
export const nativeEditorMarkdownExtras = [Subscript, Superscript, Emoji];
let markdownParser = parser.configure(nativeMarkdownExtensions());
/** Returns whether the parse rules changed. Existing models keep their tree; reparse them to adopt the change. */
export function configureMarkdownSyntax(options: MarkdownSyntaxOptions): boolean {
  if (markdownSyntaxSignature(options) === markdownSyntaxSignature()) return false;
  syntaxOptions = Object.freeze({ indentedCode: options.indentedCode });
  markdownParser = parser.configure(nativeMarkdownExtensions());
  return true;
}
export interface SourceSpan { from: number; to: number }
export interface SyntaxRange extends SourceSpan { name: string; parent: number | null }
export interface HtmlToken extends SourceSpan { raw: string; tag: string; closing: boolean }
export const simpleHtmlTags = new Set(['br', 'b', 'strong', 'i', 'em', 'kbd', 'mark', 'u', 's', 'del', 'sub', 'sup', 'small']);
export interface NumberingStart {
  chapter: number; count: number; html: number; academic: ReadonlyMap<string, number>;
}
export interface MarkdownModel {
  /** Only for a read-only continuation of an existing page. */
  numberingStart?: NumberingStart;
  id: string; version: number; text: string; tree: Tree;
  nodes: SyntaxRange[]; literal: SourceSpan[]; html: HtmlToken[]; htmlBlocks: SourceSpan[];
  entities: SourceSpan[]; frontmatter: SourceSpan | null;
}
const commentCache = new WeakMap<MarkdownModel, SourceSpan[]>();
/** Base source fact shared by metadata and formulas; neither depends on the other. */
export function markdownComments(model: MarkdownModel): SourceSpan[] {
  const cached = commentCache.get(model); if (cached) return cached;
  const forbidden = [...model.literal, ...model.html, ...model.htmlBlocks, ...(model.frontmatter ? [model.frontmatter] : [])];
  const comments = [...model.text.matchAll(/%%[\s\S]*?%%/g)].flatMap(match => {
    const from = match.index!, to = from + match[0].length;
    return forbidden.some(r => from < r.to && to > r.from) ? [] : [{ from, to }];
  });
  comments.push(...model.nodes.filter(node => ['Comment', 'CommentBlock'].includes(node.name)).map(({from, to}) => ({from, to})));
  comments.sort((a, b) => a.from - b.from);
  commentCache.set(model, comments); return comments;
}

/** One full-source grammar for views, fragments and metadata; never serializes Markdown. */
export function analyzeMarkdown(text: string, id = '', version = 0): MarkdownModel {
  return modelFromTree(text, id, version, markdownParser.parse(text));
}

/** Derive grammar and source ranges from the current document. */
export function updateMarkdown(previous: MarkdownModel, text: string, version = previous.version + 1): MarkdownModel {
  return analyzeMarkdown(text, previous.id, version);
}

function modelFromTree(text: string, id: string, version: number, tree: Tree): MarkdownModel {
  const nodes: SyntaxRange[] = [], literal: SourceSpan[] = [], html: HtmlToken[] = [], htmlBlocks: SourceSpan[] = [], entities: SourceSpan[] = [];
  const parents: number[] = [];
  const fm = text.match(/^---\n[\s\S]*?\n---[ \t]*(?:\n|$)/);
  const frontmatter = fm ? { from: 0, to: fm[0].length } : null;
  const readToken = (from: number, to: number): HtmlToken | null => {
    const raw = text.slice(from, to);
    const match = raw.match(/^<(\/?)\s*([A-Za-z][\w:-]*)\b/);
    return match ? { from, to, raw, tag: match[2].toLowerCase(), closing: match[1] === '/' } : null;
  };
  tree.iterate({
    enter(node) {
      const index = nodes.length;
      nodes.push({ name: node.name, from: node.from, to: node.to, parent: parents.at(-1) ?? null });
      parents.push(index);
      if (frontmatter && node.from < frontmatter.to && node.name !== 'Document') return;
      if (['FencedCode', 'CodeBlock', 'InlineCode'].includes(node.name)) literal.push({ from: node.from, to: node.to });
      if (node.name === 'Entity') entities.push({ from: node.from, to: node.to });
      if (node.name === 'HTMLTag') {
        const token = readToken(node.from, node.to);
        if (token) html.push(token);
      }
      if (node.name === 'HTMLBlock') {
        const tokens: HtmlToken[] = [];
        const value = text.slice(node.from, node.to);
        for (const match of value.matchAll(/<\/?[A-Za-z][^>]*>/g)) {
          const token = readToken(node.from + match.index!, node.from + match.index! + match[0].length);
          if (token) tokens.push(token);
        }
        if (tokens.length && tokens.every((token) => simpleHtmlTags.has(token.tag)) && !value.includes('<!--')) html.push(...tokens);
        else htmlBlocks.push({ from: node.from, to: node.to });
      }
    },
    leave() { parents.pop(); },
  });
  const isLiteral = (span: SourceSpan) =>
    (frontmatter && span.from < frontmatter.to) || literal.some((range) => span.from >= range.from && span.to <= range.to);
  return { id, version, text, tree, nodes, literal, html: html.filter((token) => !isLiteral(token)),
    entities: entities.filter((token) => !isLiteral(token)), htmlBlocks, frontmatter };
}

export function caretTouches(span: SourceSpan, selections: readonly { from: number; to: number }[], readonly = false): boolean {
  return !readonly && selections.some((selection) => selection.from === selection.to && selection.from >= span.from && selection.from <= span.to);
}

/** A caret includes token boundaries; a selection reveals only text it actually covers. */
export function selectionTouches(span: SourceSpan, selections: readonly { from: number; to: number }[], readonly = false): boolean {
  return !readonly && selections.some(selection => selection.from === selection.to
    ? selection.from >= span.from && selection.from <= span.to
    : selection.from < span.to && selection.to > span.from);
}

/**
 * Like `selectionTouches`, except a non-empty selection that completely covers `span`
 * (`selection.from <= span.from && selection.to >= span.to`) keeps the rendered block intact.
 * Empty carets and partial overlaps still reveal source for editing.
 */
export function selectionPartiallyTouches(span: SourceSpan, selections: readonly { from: number; to: number }[], readonly = false): boolean {
  return !readonly && selections.some(selection => selection.from === selection.to
    ? selection.from >= span.from && selection.from <= span.to
    : selection.from < span.to && selection.to > span.from && !(selection.from <= span.from && selection.to >= span.to));
}
