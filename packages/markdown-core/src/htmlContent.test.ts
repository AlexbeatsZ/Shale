import { describe, expect, it } from 'vitest';
import { analyzeMarkdown, contentReferenceLabel, contentTargets, createContentTarget, htmlContents, imageEmbeds, rewriteHtmlAttributes } from './index.js';

const apply = (source: string, changes: readonly { from: number; to: number; insert: string }[]) =>
  [...changes].sort((a, b) => b.from - a.from).reduce((text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to), source);

describe('HTML content shares attachment grammar with independent identities and numbering', () => {
  it('numbers attachments, fences and raw blocks together without consuming figures', () => {
    const source = '![[a.html]]\n\n![[a.png]]\n\n# Empty chapter\n\n# Chapter\n\n```html\n<div>fenced</div>\n```\n\n<div>raw</div>\n\n![[b.html|Title#width=320]]\n';
    const model = analyzeMarkdown(source);
    expect(htmlContents(model).map(entry => [entry.representation, entry.number])).toEqual([
      ['attachment', '0-1'], ['code', '2-1'], ['block', '2-2'], ['attachment', '2-3'],
    ]);
    expect(imageEmbeds(model).map(image => image.number)).toEqual(['0-1']);
  });
  for (const source of ['![[a.html|Title#width=320]]', '![Title#width=320](a.html)', '```html\n<div>body</div>\n```', '<div>body</div>']) {
    it(`creates and reuses an HTML identity for ${source.split('\n')[0]}`, () => {
      const model = analyzeMarkdown(source), content = htmlContents(model)[0];
      const prepared = createContentTarget(model, content, 'html', 'html-example');
      const next = analyzeMarkdown(apply(source, prepared.changes));
      const target = contentTargets(next).targets.find(target => target.id === 'html-example')!;
      expect(target).toMatchObject({ kind: 'html', number: '0-1' });
      expect(contentReferenceLabel(target, null)).toBe('HTML 0-1');
      expect(contentReferenceLabel(target, '~')).toBe('example');
      expect(createContentTarget(next, target.focus, 'html').changes).toEqual([]);
      expect(contentTargets(next).issues).toEqual([]);
    });
  }
  it('edits only the HTML alias attributes, preserving unknown attributes and identity', () => {
    const source = '![[a.html|Title#width=320#custom]] ^html-example';
    const model = analyzeMarkdown(source);
    const next = apply(source, [rewriteHtmlAttributes(model, 0, { width: 440 })]);
    expect(next).toBe('![[a.html|Title#width=440#custom]] ^html-example');
    expect(contentTargets(analyzeMarkdown(next)).targets[0]).toMatchObject({ id: 'html-example', kind: 'html' });
  });
});
