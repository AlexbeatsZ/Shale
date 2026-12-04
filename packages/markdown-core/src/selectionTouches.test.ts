import { describe, expect, it } from 'vitest';
import { selectionTouches } from './syntax';

describe('source selection overlap', () => {
  const span = { from: 5, to: 10 };
  it('includes both caret boundaries', () => {
    for (const pos of [5, 7, 10]) expect(selectionTouches(span, [{ from: pos, to: pos }])).toBe(true);
    for (const pos of [4, 11]) expect(selectionTouches(span, [{ from: pos, to: pos }])).toBe(false);
  });
  it('reveals partial and enclosing selections without revealing adjacent tokens', () => {
    for (const selection of [{ from: 6, to: 7 }, { from: 0, to: 6 }, { from: 9, to: 20 }, { from: 0, to: 20 }])
      expect(selectionTouches(span, [selection])).toBe(true);
    for (const selection of [{ from: 0, to: 5 }, { from: 10, to: 20 }])
      expect(selectionTouches(span, [selection])).toBe(false);
  });
  it('honors secondary selections and read-only rendering', () => {
    const selections = [{ from: 0, to: 1 }, { from: 6, to: 7 }];
    expect(selectionTouches(span, selections)).toBe(true);
    expect(selectionTouches(span, selections, true)).toBe(false);
  });
});
