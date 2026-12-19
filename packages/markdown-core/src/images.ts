import { contentTargetName } from './numbering.js';
import { extractMetadata } from './metadata.js';
import { wikiLinkParts } from './links.js';
import { isTableCellRange } from './tables.js';
import type { SourceChange } from './source.js';
import type { MarkdownModel, SourceSpan } from './syntax.js';

export type ImageAlignment = 'left' | 'center' | 'right';
export type ImageFit = 'contain' | 'cover' | 'fill';
export interface ImageAttributes {
  dark?: boolean;
  full?: boolean;
  width?: number;
  height?: number;
  scale?: number;
  align?: ImageAlignment;
  fit?: ImageFit;
}
export interface ImagePropertyDefinition {
  name: keyof ImageAttributes;
  label: string;
  type: 'boolean' | 'number' | 'enum';
  choices?: readonly string[];
  min?: number;
  integer?: boolean;
}
export const imagePropertyDefinitions: readonly ImagePropertyDefinition[] = [
  { name: 'dark', label: '深色背景适配', type: 'boolean' },
  { name: 'width', label: '宽度', type: 'number', min: 1, integer: true },
  { name: 'height', label: '高度', type: 'number', min: 1, integer: true },
  { name: 'scale', label: '倍率', type: 'number', min: Number.MIN_VALUE },
  { name: 'align', label: '对齐', type: 'enum', choices: ['left', 'center', 'right'] },
  { name: 'full', label: '允许超出正文宽度', type: 'boolean' },
  { name: 'fit', label: '图片适应方式', type: 'enum', choices: ['contain', 'cover', 'fill'] },
];

interface AttributeToken { name?: string; value?: string | true; raw: string }
export interface ImageParameters extends ImageAttributes {
  /** The loadable target. */
  target: string;
  /** Null means that the source has no alias. */
  alias: string | null;
  attributes: Readonly<Record<string, string | true>>;
  dark: boolean;
  full: boolean;
  scale: number;
  align: ImageAlignment;
  fit: ImageFit;
}
export interface ImageEmbed extends SourceSpan {
  id?: string; anchor?: SourceSpan;
  kind: 'wiki' | 'markdown' | 'reference';
  target: string;
  alias: string | null;
  parameters: ImageParameters;
  number: string;
  heading: string;
  /** Zero-based source line, used by figure-reference navigation. */
  line: number;
  /** Original image payload, before presentation normalization. */
  rawTarget: string;
  rawAlias: string | null;
  tableCell: boolean;
  /** Editable alt/alias content, including reference-image alt text. */
  aliasRange?: SourceSpan;
}

export const isImageTarget = (target: string): boolean =>
  /^data:image\//i.test(target) || /\.(?:bmp|png|jpe?g|gif|svg|webp|avif|ico)(?:[?#]|$)/i.test(target);
export const isHtmlTarget = (target: string): boolean => /\.html?(?:[?#]|$)/i.test(target);

const propertyName = /^[a-z][a-z0-9-]*$/;
const unescape = (text: string) => text.replace(/\\([#|\\])/g, '$1');
const escapeValue = (text: string) => text.replace(/[\\#|]/g, '\\$&');
const keyOf = (raw: string) => raw.match(/^([a-z][a-z0-9-]*)(?:=|$)/)?.[1];

function tokens(raw: string): AttributeToken[] {
  return raw.split(/(?<!\\)#/).slice(1).map(value => {
    const name = keyOf(value), equal = value.indexOf('=');
    return { raw: '#' + value, name, value: name ? equal < 0 ? true : unescape(value.slice(equal + 1)) : undefined };
  });
}
function aliasParts(raw: string | null) {
  if (raw === null) return { alias: null, prefix: '', tokens: [] as AttributeToken[] };
  const prefix = raw.split(/(?<!\\)#/, 1)[0];
  return { alias: unescape(prefix).trim(), prefix, tokens: tokens(raw) };
}

/** Reject invalid edits while retaining unsupported existing source parameters verbatim. */
export function validateImageAttribute(name: string, value: string | number | boolean | undefined): boolean {
  if (!propertyName.test(name)) return false;
  if (value === undefined) return true;
  const definition = imagePropertyDefinitions.find(item => item.name === name);
  if (!definition) return typeof value === 'boolean' || typeof value === 'string' && !/[\r\n\]]/.test(value);
  if (definition.type === 'boolean') return typeof value === 'boolean';
  if (definition.type === 'enum') return typeof value === 'string' && !!definition.choices?.includes(value);
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number > 0 && (!definition.integer || Number.isSafeInteger(number));
}

/** Wiki aliases and Markdown alt text share `alias#name=value#flag` presentation. */
export function parseImageParameters(target: string, alias: string | null = null): ImageParameters {
  const parts = aliasParts(alias);
  const attributes: Record<string, string | true> = {};
  for (const token of parts.tokens) if (token.name && token.value !== undefined) attributes[token.name] = token.value;
  const number = (key: 'width' | 'height' | 'scale') => {
    const value = attributes[key];
    return typeof value === 'string' && validateImageAttribute(key, value) ? Number(value) : undefined;
  };
  const align = attributes.align;
  const fit = attributes.fit;
  return { target, alias: parts.alias, attributes,
    dark: attributes.dark === true, full: attributes.full === true,
    width: number('width'), height: number('height'), scale: number('scale') ?? 1,
    align: align === 'center' || align === 'right' ? align : 'left', fit: fit === 'cover' || fit === 'fill' ? fit : 'contain' };
}

const cache = new WeakMap<MarkdownModel, ImageEmbed[]>();
const htmlCache = new WeakMap<MarkdownModel, ImageEmbed[]>();
/** Full-note image instances, cached independently of selection and visible editor windows. */
export function imageEmbeds(model: MarkdownModel): ImageEmbed[] {
  return mediaEmbeds(model, false);
}

/** HTML shares the attachment grammar and attributes, with a separate identity/count. */
export function htmlEmbeds(model: MarkdownModel): ImageEmbed[] {
  return mediaEmbeds(model, true);
}

function mediaEmbeds(model: MarkdownModel, html: boolean): ImageEmbed[] {
  const owner = html ? htmlCache : cache, hit = owner.get(model);
  if (hit) return hit;
  const metadata = extractMetadata(model), headings = metadata.headings.filter(heading => heading.level === 1);
  const result: ImageEmbed[] = [];
  let section = -1, chapter = 0, counter = 0, line = 0, lineFrom = 0;
  for (const link of metadata.linkOccurrences) {
    if (!link.embed || !(html ? isHtmlTarget : isImageTarget)(link.target)) continue;
    const tableCell = isTableCellRange(model, link.from, link.to);
    let rawTarget = link.target, rawAlias: string | null = link.kind === 'wiki' ? null : link.label;
    let aliasRange: SourceSpan | undefined;
    if (link.kind === 'wiki') {
      const inner = model.text.slice(link.from + 3, link.to - 2), parts = wikiLinkParts(inner, tableCell);
      rawTarget = parts.destination;
      rawAlias = parts.alias;
      aliasRange = { from: link.from + 3 + (parts.dividerTo < 0 ? inner.length : parts.dividerTo), to: link.to - 2 };
    } else {
      const node = model.tree.resolveInner(link.from + 1, 1);
      let image = node;
      while (image.name !== 'Image' && image.parent) image = image.parent;
      const close = image.name === 'Image' ? image.getChildren('LinkMark')[1] : undefined;
      if (close) aliasRange = { from: link.from + 2, to: close.from };
      else {
        const alt = model.text.slice(link.from, link.to).match(/^!\[([^\]]*)\]\(/);
        if (alt) aliasRange = { from: link.from + 2, to: link.from + 2 + alt[1].length };
      }
    }
    const parameters = parseImageParameters(rawTarget, rawAlias);
    for (let next = model.text.indexOf('\n', lineFrom); next >= 0 && next < link.from; next = model.text.indexOf('\n', lineFrom)) {
      line++; lineFrom = next + 1;
    }
    while (section + 1 < headings.length && headings[section + 1].from < link.from) { section++; counter = 0; }
    chapter = section + 1;
    counter++;
    const anchor = metadata.blockIds.find(anchor => anchor.id.startsWith(html ? 'html-' : 'fig-') && anchor.from >= link.to &&
      /^[\t ]*$/.test(model.text.slice(link.to, anchor.from)));
    result.push({ ...(anchor ? { id: anchor.id, anchor } : {}), from: link.from, to: link.to, kind: link.kind === 'wiki' ? 'wiki' : link.kind === 'reference' ? 'reference' : 'markdown',
      target: parameters.target, alias: parameters.alias, parameters, rawTarget, rawAlias, aliasRange, tableCell,
      number: `${chapter}-${counter}`, heading: headings[section]?.text ?? '', line });
  }
  owner.set(model, result);
  return result;
}

export function imageAt(model: MarkdownModel, from: number): ImageEmbed | undefined {
  const images = imageEmbeds(model);
  let low = 0, high = images.length;
  while (low < high) { const middle = (low + high) >>> 1; if (images[middle].from < from) low = middle + 1; else high = middle; }
  return images[low]?.from === from ? images[low] : undefined;
}

export function imageName(target: string): string {
  if (/^data:/i.test(target)) return '图片';
  const filename = target.split(/[?#]/, 1)[0].split('/').at(-1) ?? target;
  try { return decodeURIComponent(filename); } catch { return filename; }
}
export function imageCaption(image: ImageEmbed): string {
  const title = image.alias?.trim() === '~' ? image.id ? contentTargetName(image.id) : '' : image.alias?.trim() ?? '';
  return `Fig. ${image.number}${title ? ' ' + title : ''}`;
}
/** Link aliases use the stable ID name; captions have a distinct empty-alias rule. */
export function imageReferenceText(image: ImageEmbed | undefined, alias: string | null, target?: string, sourceName?: string): string | undefined {
  if (alias !== null) return alias.trim() === '~' || !alias.trim() ? image?.id ? contentTargetName(image.id) : '' : alias.trim();
  if (!image) return;
  const number = `Fig. ${image.number}`;
  return number;
}

/** Only this image's source is patched. The editor owns transaction/history and stale-state checks. */
export function rewriteImageAttribute(model: MarkdownModel, from: number, name: string, value: string | number | boolean | undefined): SourceChange {
  return rewriteImageAttributes(model, from, { [name]: value });
}

/** Resize width/height/full together, without intermediate source states or history steps. */
export function rewriteImageAttributes(model: MarkdownModel, from: number, values: Readonly<Record<string, string | number | boolean | undefined>>): SourceChange {
  return rewriteMediaAttributes(model, from, values, imageAt(model, from));
}

export function rewriteHtmlAttributes(model: MarkdownModel, from: number, values: Readonly<Record<string, string | number | boolean | undefined>>): SourceChange {
  return rewriteMediaAttributes(model, from, values, htmlEmbeds(model).find(embed => embed.from === from));
}

function rewriteMediaAttributes(model: MarkdownModel, from: number, values: Readonly<Record<string, string | number | boolean | undefined>>, image?: ImageEmbed): SourceChange {
  for (const [name, value] of Object.entries(values))
    if (!validateImageAttribute(name, value)) throw new Error(`图片属性 ${name} 的值无效`);
  if (!image || !image.aliasRange) throw new Error('图片已改变，请重新打开菜单');
  const parts = aliasParts(image.rawAlias), recognized = new Set(imagePropertyDefinitions.map(item => item.name));
  const attributes = { ...image.parameters.attributes };
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined || value === false) delete attributes[name];
    else attributes[name] = value === true ? true : String(value);
  }
  const preserved = parts.tokens.filter(token => (!token.name || !Object.hasOwn(values, token.name)) &&
    (!token.name || !recognized.has(token.name as keyof ImageAttributes) || !validateImageAttribute(token.name, token.value === true ? true : token.value))).map(token => token.raw);
  const normalized = imagePropertyDefinitions.flatMap(definition => {
    const current = attributes[definition.name];
    return current !== undefined && validateImageAttribute(definition.name, current === true ? true : current)
      ? ['#' + definition.name + (current === true ? '' : '=' + escapeValue(current))] : [];
  });
  for (const [name, value] of Object.entries(values))
    if (!recognized.has(name as keyof ImageAttributes) && value !== undefined && value !== false)
      preserved.push('#' + name + (value === true ? '' : '=' + escapeValue(String(value))));
  const alias = parts.prefix + normalized.join('') + preserved.join('');
  if (image.kind === 'wiki') return { from: image.from + 3, to: image.to - 2,
    insert: image.parameters.target + (image.tableCell ? '\\|' : '|') + alias };
  return { ...image.aliasRange, insert: alias };
}

export function embedHeadingRequest(alias: string | null) {
  const value = parseImageParameters('', alias).attributes.heading;
  return typeof value === 'string' && /^[+-]\d+$/.test(value) ? Number(value) : 0;
}

/** Replace only this instance's heading property, retaining unknown and escaped tokens. */
export function rewriteEmbedHeading(raw: string, offset: number, tableCell = false) {
  if (!Number.isInteger(offset) || Math.abs(offset) > 5) throw Error('无效标题级别');
  const parts = wikiLinkParts(raw.slice(3, -2), tableCell);
  const alias = aliasParts(parts.alias);
  const next = alias.prefix + alias.tokens.filter(item => item.name !== 'heading').map(item => item.raw).join('') +
    (offset ? '#heading=' + (offset > 0 ? '+' : '') + offset : '');
  return '![[' + parts.destination + (next ? (tableCell ? '\\|' : '|') + next : '') + ']]';
}
