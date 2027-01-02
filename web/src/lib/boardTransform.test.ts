import { expect, it } from 'vitest';
import { boardTransform } from './boardTransform';

const point = (x: number) => ({ x, y: 10 });
it('rejects jitter, rebases on pan and on promotion, then scales incrementally', () => {
  const move = boardTransform(point(0), point(100));
  expect(move(point(6), point(102), true)).toBeUndefined();
  expect(move(point(10), point(112), true)).toBeUndefined();
  expect(move(point(30), point(135), true)?.factor).toBe(1);
  expect(move(point(24), point(144), true)?.factor).toBe(1);
  expect(move(point(9), point(159), true)?.factor).toBe(1.25);
  expect(move(point(24), point(144), true)?.factor).toBe(0.8);
});

it('reports pinchAttempted during locked pinch while allowing panning and discarding the first pinch threshold', () => {
  const move = boardTransform(point(0), point(100));
  expect(move(point(-10), point(110), false)).toMatchObject({ factor: 1, pinchAttempted: true });
  expect(move(point(-10), point(110), true)).toBeUndefined();
  expect(move(point(10), point(190), false)).toMatchObject({ from: { x: 50 }, to: { x: 100 }, factor: 1, pinchAttempted: true });
});
