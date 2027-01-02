import { describe, expect, it, vi } from 'vitest';
import { defaultBoardTools } from '../../../server/src/contracts/uiSettings';
import { brushFor, PressureDwell, drawInk, HoldToStraighten, intersectsInk, type Point } from './boardInk';

function point(x: number, y = 0, pressure = 0.5, time = 0): Point {
  return { x, y, pressure, time };
}

function render(points: Point[], straight = false, brush?: ReturnType<typeof brushFor>) {
  const ctx = {
    beginPath: vi.fn(), moveTo: vi.fn(), arc: vi.fn(), closePath: vi.fn(), fill: vi.fn(),
  };
  drawInk(ctx as unknown as CanvasRenderingContext2D, points, straight, brush);
  return ctx;
}

describe('board ink', () => {
  it('ignores empty strokes and paints a tap at nominal width', () => {
    expect(render([]).beginPath).not.toHaveBeenCalled();
    const ctx = render([point(-4, 5)]);
    expect(ctx.arc).toHaveBeenCalledWith(-4, 5, 1.2, 0, 2 * Math.PI);
    expect(ctx.fill).toHaveBeenCalledOnce();
  });

  it('smooths only interior positions and fills the entire stroke once', () => {
    const ctx = render([point(0), point(10, 10), point(30)]);
    expect(ctx.arc.mock.calls.map(call => call.slice(0, 2))).toEqual([[0, 0], [12, 6], [12, 6], [30, 0]]);
    expect(ctx.fill).toHaveBeenCalledOnce();
  });

  it('uses raw pressure and elapsed time, including repeated points and timestamps', () => {
    const radius = (pressure: number, time: number, x = 10) =>
      render([point(0, 0, pressure), point(x, 0, 0, time)]).arc.mock.calls[0][2];
    expect(radius(0.5, 10)).toBeCloseTo(1.2 * 0.77 * (0.72 + 0.28 / 1.14));
    expect(radius(1, 10)).toBeGreaterThan(radius(0.5, 10));
    expect(radius(0.5, 0)).toBeLessThan(radius(0.5, 10));
    expect(radius(0, 0, 0)).toBeCloseTo(1.2 * (0.38 + 0.03 * 0.78));
  });

  it('retains the taper of existing unstyled strokes', () => {
    const points = [point(0), point(4), point(8), point(12)];
    const tail = (samples: Point[]) => render(samples).arc.mock.calls.at(-1)![2];
    expect(tail(points)).toBeCloseTo(tail(points.slice(1)) * 0.24);
  });

  it('draws a straight stroke between its endpoints at fixed width', () => {
    const ctx = render([point(1, 0, 0), point(10, 8), point(15, 3, 1)], true);
    expect(ctx.arc.mock.calls.map(call => call.slice(0, 3))).toEqual([[1, 0, 1.2], [15, 3, 1.2]]);
  });
});

describe('hold to straighten', () => {
  it('ignores jitter, snaps without a new move and fires once per stroke', () => {
    const hold = new HoldToStraighten();
    expect(hold.trySnap(2000, 600)).toBe(false);
    hold.begin(point(0), 0);
    hold.move(point(100, 30), 100, 2.5);
    for (let i = 1; i <= 50; i++) hold.move(point(100 + i % 2, 30), 100 + i * 10, 2.5);
    expect(hold.trySnap(699, 600)).toBe(false);
    expect(hold.trySnap(700, 600)).toBe(true);
    hold.move(point(130, 30), 750, 2.5);
    expect(hold.trySnap(1400, 600)).toBe(false);
    expect(hold.snapped).toBe(true);
  });

  it('restarts the timer on movement and rejects backtracking even after a previous snap', () => {
    const hold = new HoldToStraighten();
    hold.begin(point(0), 0);
    hold.move(point(100), 10, 2);
    hold.move(point(130, 10), 550, 2);
    expect(hold.trySnap(1000, 600)).toBe(false);
    expect(hold.trySnap(1150, 600)).toBe(true);
    hold.begin(point(0), 1200);
    expect(hold.snapped).toBe(false);
    hold.move(point(100), 1300, 2);
    hold.move(point(10), 1400, 2);
    expect(hold.trySnap(2100, 600)).toBe(false);
  });

  it('requires an eight-unit chord and clamps dwell time to 200–2000 ms', () => {
    const hold = new HoldToStraighten();
    hold.begin(point(0), 0);
    hold.move(point(7), 10, 2);
    expect(hold.trySnap(1000, 1)).toBe(false);
    hold.move(point(10), 1010, 2);
    expect(hold.trySnap(1209, 1)).toBe(false);
    expect(hold.trySnap(1210, 1)).toBe(true);
    hold.begin(point(0), 0);
    hold.move(point(8), 10, 2);
    expect(hold.trySnap(2009, 5000)).toBe(false);
    expect(hold.trySnap(2010, 5000)).toBe(true);
  });
});

describe('whole-stroke eraser', () => {
  it('detects a crossing between samples on a later segment in either direction', () => {
    const stroke = [point(-100), point(0), point(100, 100)];
    const a = point(20, 80), b = point(80, 20);
    expect(intersectsInk(stroke, a, b, 0)).toBe(true);
    expect(intersectsInk(stroke, b, a, 0)).toBe(true);
    expect(intersectsInk(stroke, point(20, 80), point(30, 70), 2)).toBe(false);
  });

  it('handles missing, single and coincident samples with pen and eraser radii', () => {
    const a = point(-50), b = point(50);
    expect(intersectsInk([], a, b, 5)).toBe(false);
    expect(intersectsInk([point(0, 3.2)], a, b, 2)).toBe(true);
    expect(intersectsInk([point(0, 3.21)], a, b, 2)).toBe(false);
    expect(intersectsInk([a, a], a, a, 0)).toBe(true);
    expect(intersectsInk([a, b], point(0, 2), point(0, 2), 1)).toBe(true);
  });

  it('distinguishes parallel, collinear and separated endpoints', () => {
    const stroke = [point(0), point(100)];
    expect(intersectsInk(stroke, point(15, 5), point(80, 5), 3)).toBe(false);
    expect(intersectsInk(stroke, point(15, 5), point(80, 5), 4)).toBe(true);
    expect(intersectsInk(stroke, point(90), point(110), 0)).toBe(true);
    expect(intersectsInk(stroke, point(102), point(110), 0)).toBe(false);
  });
});

describe('brush controls',()=>{
  it('changes the tip, speed response and smoothing independently',()=>{
    const brush = brushFor(defaultBoardTools);
    const line = [point(0,0,.7),point(8,8,.8,12),point(16,0,.6,24)];
    const sample = (patch: Partial<typeof brush>)=>render(line,false,{...brush,...patch}).arc.mock.calls[1];
    expect(sample({width:8})[2]).toBeCloseTo(2*sample({})[2]);
    expect(sample({pressure:0})[2]).toBeGreaterThan(sample({})[2]);
    expect(sample({flow:0})[2]).toBeGreaterThan(sample({})[2]);
    expect(sample({stability:0})[1]).toBe(8);
    expect(sample({stability:100})[1]).toBeLessThan(sample({})[1]);
    expect(sample({preset:'onenote',pressure:0})[2]).toBeCloseTo(1.2);
    expect(sample({preset:'onenote',pressure:100})[2]).toBeGreaterThan(1.2);
  });
});

describe('pressure eraser',()=>{
  it('begins after pressure rises and restarts on pressure loss or movement beyond screen slop',()=>{
    const dwell = new PressureDwell(defaultBoardTools, 2);
    expect(dwell.sample(point(0,0,.2,0))).toBeUndefined();
    expect(dwell.sample(point(0,0,.9,50))).toBe(140);
    expect(dwell.sample(point(.5,0,.9,90))).toBe(100);
    expect(dwell.sample(point(2,0,.9,120))).toBe(140);
    expect(dwell.sample(point(2,0,.6,175))).toBeUndefined();
    expect(dwell.sample(point(2,0,.9,200))).toBe(140);
    expect(dwell.sample(point(2,0,.9,340))).toBe(0);
  });
  it('locks out a long stroke including the low pressure approach and return, independent of zoom',()=>{
    for (const zoom of [.5,6]) {
      const dwell = new PressureDwell(defaultBoardTools,zoom);
      dwell.sample(point(0,0,.2,0));
      dwell.sample(point(4,0,.2,20));
      expect(dwell.sample(point(0,0,.98,40))).toBeUndefined();
      expect(dwell.sample(point(0,0,.98,1000))).toBeUndefined();
    }
  });
});
