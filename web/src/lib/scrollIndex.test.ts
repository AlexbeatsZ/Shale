import { expect, it, vi } from 'vitest';
import { rowAtY } from './scrollIndex';

it('locates the last row at or above a probe without measuring every row', () => {
  const read = vi.fn((index: number) => ({ top: index * 12 }));
  const rows = Array.from({ length: 4096 }, (_, index) => ({
    getBoundingClientRect: () => read(index),
  } as Element));
  expect(rowAtY([], 0)).toBe(-1);
  expect(rowAtY(rows, 1200)).toBe(100);
  expect(read.mock.calls.length).toBeLessThanOrEqual(12);
  expect(rowAtY(rows, 1199.5)).toBe(99);
  expect(rowAtY(rows, -5)).toBe(0);
  expect(rowAtY(rows, 1e6)).toBe(4095);
});
