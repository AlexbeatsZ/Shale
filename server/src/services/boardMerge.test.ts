import { expect, it } from 'vitest';
import { decodeMergeSource, mergeBoard } from './boardMerge.js';

const header = '\uFEFF---\r\nshale-board: 1\r\n---\r\n\r\n';
const text = '<!-- block a 0 16 320 -->\r\n**复习**\r\n<!-- end a -->\r\n';
const ink = '<!-- ink b 0 AAAA/w== -->\r\n';
const annotation = '<!-- ink c 0 red AAAC/w== -->\r\n';

it('preserves exact source, merges changes to separate objects and respects deletion', () => {
  const base = header + text + ink;
  const moved = text.replace('0 16', '16 16');
  expect(mergeBoard(base, header + moved + ink, header + text + annotation)).toBe(header + moved + annotation);
  expect(mergeBoard(base, header + ink, header + moved + ink)).toBeNull();
  expect(mergeBoard(base, base + annotation, base + annotation)).toBe(base + annotation);
});
it('requires review for ambiguous IDs, malformed objects and board conversions', () => {
  for (const other of [header + ink + ink, header + text.slice(0,-6), header + 'unexpected', 'ordinary note']) {
    expect(mergeBoard(header, header + ink, other)).toBeNull();
  }
});
it('merges whiteboards above the ordinary line diff threshold', () => {
  const base = header + text.replace('复习', 'x'.repeat(8 * 1024 * 1024));
  expect(decodeMergeSource(Buffer.from(base))).toBe(base);
  expect(mergeBoard(base, base + ink, base + annotation)).toBe(base + ink + annotation);
});
