import { describe, expect, it } from 'vitest';
import { boardHeader, boardReader, blockLine, inkLine } from './board';
import { growPaper, initialPaper, paperForItems, restoreBoardPapers } from './boardPaper';

describe('Mojian boundless paper', () => {
  it('starts at A4, grows at the exact margin and only in the required direction', () => {
    expect(initialPaper).toEqual({ width: 1260, height: 1782 });
    expect(growPaper(initialPaper, 1115.9, 1637.9)).toBe(initialPaper);
    expect(growPaper(initialPaper, 1116, 12)).toEqual({ width: 1860, height: 1782 });
    expect(growPaper(initialPaper, 12, 1638)).toEqual({ width: 1260, height: 2382 });
    const both = growPaper(initialPaper, 2316, 2238);
    expect(both).toEqual({ width: 3060, height: 2982 });
    expect(growPaper(both, 2316, 2238)).toBe(both);
    expect(paperForItems(both, [])).toBe(both);
  });

  it('ignores objects fully above or left, whitespace and invalid workspace extents', () => {
    const items = boardReader()(boardHeader + blockLine('a', -320, 5000, 160, 'left')
      + blockLine('b', 4000, -160, 160, 'above') + blockLine('c', 5000, 5000, 160, '   '));
    expect(paperForItems(initialPaper, items)).toBe(initialPaper);
    expect(restoreBoardPapers({ bad: { width: 6001, height: 1782 }, broken: null })).toEqual({});
    expect(growPaper(initialPaper, 1116, 0).width).toBe(1860);
  });

  it('uses the painted pen radius and a nonempty block’s far edge', () => {
    const dot = (x: number) => boardReader()(boardHeader + inkLine('a', [{ x, y: 200, pressure: .5, time: 0 }], false));
    expect(paperForItems(initialPaper, dot(1114))).toBe(initialPaper);
    expect(paperForItems(initialPaper, dot(1115)).width).toBe(1860);
    const text = boardReader()(boardHeader + blockLine('a', 960, 1616, 160, '![[image.png]]'));
    expect(paperForItems(initialPaper, text)).toEqual({ width: 1860, height: 2382 });
  });
});
