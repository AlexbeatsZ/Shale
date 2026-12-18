import { blockContainers } from './blocks.js';
import { htmlEmbeds, type ImageEmbed } from './images.js';
import { extractMetadata } from './metadata.js';
import { contentTargetName } from './numbering.js';
import type { MarkdownModel, SourceSpan } from './syntax.js';

export interface HtmlContent extends SourceSpan {
  representation: 'attachment' | 'code' | 'block';
  number: string;
  attachment?: ImageEmbed;
}
const cache = new WeakMap<MarkdownModel, HtmlContent[]>();

/** One source-ordered HTML counter, independent of figures/tables and UI mode. */
export function htmlContents(model: MarkdownModel): HtmlContent[] {
  const hit = cache.get(model); if (hit) return hit;
  const entries = [
    ...htmlEmbeds(model).map(attachment => ({ from: attachment.from, to: attachment.to, representation: 'attachment' as const, attachment })),
    ...blockContainers(model).filter(block => block.kind === 'code' && block.closed && block.language.toLowerCase() === 'html')
      .map(block => ({ from: block.from, to: block.to, representation: 'code' as const })),
    ...model.htmlBlocks.filter(block => !model.frontmatter || block.from >= model.frontmatter.to)
      .map(block => ({ from: model.text.lastIndexOf('\n', block.from - 1) + 1, to: block.to, representation: 'block' as const })),
  ].sort((a, b) => a.from - b.from);
  const headings = extractMetadata(model).headings.filter(heading => heading.level === 1);
  let section = -1, counter = model.numberingStart?.html ?? 0;
  const result = entries.map(entry => {
    while (section + 1 < headings.length && headings[section + 1].from < entry.from) { section++; counter = 0; }
    const number = `${(model.numberingStart?.chapter ?? 0) + section + 1}-${++counter}`;
    return { ...entry, number, ...('attachment' in entry ? { attachment: { ...entry.attachment, number } } : {}) };
  });
  cache.set(model, result); return result;
}

export function htmlCaption(content: HtmlContent): string {
  const embed = content.attachment;
  const title = embed?.alias?.trim() === '~' ? embed.id ? contentTargetName(embed.id) : '' : embed?.alias?.trim() ?? '';
  return `HTML ${content.number}${title ? ' ' + title : ''}`;
}
