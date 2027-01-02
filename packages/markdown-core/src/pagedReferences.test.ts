import { describe, expect, it } from 'vitest';
import { formatPagedReference, isPagedDocumentPath, parsePagedReference } from './pagedReferences';

describe('paged references', () => {
  it('parses pages and normalized rectangles for PDF', () => {
    expect(parsePagedReference('paper.pdf', 'page=3')).toEqual({ page: 3 });
    expect(parsePagedReference('deck.PDF', 'page=2&rect=0.1,0.2,0.5,0.6')).toEqual({ page: 2, rect: [0.1, 0.2, 0.5, 0.6] });
  });

  it('rejects unsafe or malformed regions', () => {
    expect(parsePagedReference('paper.pdf', 'page=0')).toBeUndefined();
    expect(parsePagedReference('paper.pdf', 'page=2&rect=0,0,1.1,1')).toBeUndefined();
    expect(parsePagedReference('paper.pdf', 'page=2&rect=0.5,0.5,0.6,0.2')).toBeUndefined();
    expect(parsePagedReference('paper.txt', 'page=2')).toBeUndefined();
  });

  it('formats references without attachment-specific state', () => {
    expect(formatPagedReference({ page: 4, rect: [0.1, 0.2, 0.5, 0.6] })).toBe('page=4&rect=0.1,0.2,0.5,0.6');
    expect(isPagedDocumentPath('slides.ppt')).toBe(false);
    expect(parsePagedReference('slides.PPTX', 'page=1')).toBeUndefined();
    expect(isPagedDocumentPath('notes.md')).toBe(false);
  });
});

it('distinguishes image objects from rectangles and rejects ambiguous fragments', () => {
  const ref = { page: 4, object: 'image-2' };
  expect(parsePagedReference('source.pdf', formatPagedReference(ref))).toEqual(ref);
  expect(parsePagedReference('source.ppt', formatPagedReference(ref))).toBeUndefined();
  for (const suffix of ['page=2','rect=,0,1,1','object=image-0','object=image-1&rect=0,0,1,1','other=1'])
    expect(parsePagedReference('x.pdf', 'page=1&' + suffix)).toBeUndefined();
});
