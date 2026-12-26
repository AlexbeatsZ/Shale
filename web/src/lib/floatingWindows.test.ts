import { describe, expect, it } from 'vitest';
import {
  clampFloatingBounds,
  DEFAULT_FLOATING_HEIGHT,
  DEFAULT_FLOATING_WIDTH,
  expandedFloatingBounds,
  floatingIdFromView,
  floatingViewId,
  isFloatingViewId,
  MIN_FLOATING_HEIGHT,
  MIN_FLOATING_WIDTH,
  placeNewFloatingWindow,
  resizeFloatingBounds,
  restoreFloatingWindows,
  type FloatingViewport,
  type FloatingWindow,
} from './floatingWindows';

const desktop: FloatingViewport = { width: 1280, height: 800, top: 32, bottom: 26 };

describe('floatingWindows geometry and persistence', () => {
  it('identifies floating view IDs cleanly', () => {
    expect(floatingViewId('abc')).toBe('float:abc');
    expect(isFloatingViewId('float:abc')).toBe(true);
    expect(isFloatingViewId('main')).toBe(false);
    expect(isFloatingViewId('sidebar:1')).toBe(false);
    expect(floatingIdFromView('float:abc')).toBe('abc');
  });

  it('clamps bounds within the workspace viewport', () => {
    const clamped = clampFloatingBounds({ x: -100, y: 0, width: 120, height: 100 }, desktop);
    expect(clamped.width).toBe(MIN_FLOATING_WIDTH);
    expect(clamped.height).toBe(MIN_FLOATING_HEIGHT);
    expect(clamped.x).toBe(12);
    expect(clamped.y).toBe(44);

    const overflow = clampFloatingBounds({ x: 5000, y: 5000, width: 2000, height: 2000 }, desktop);
    expect(overflow.width).toBe(desktop.width - 24);
    expect(overflow.height).toBe(desktop.height - desktop.top - desktop.bottom - 24);
    expect(overflow.x).toBe(12);
    expect(overflow.y).toBe(44);
  });

  it('cascades new default floating windows and places selection-anchored windows beside text', () => {
    const first = placeNewFloatingWindow([], desktop);
    expect(first.width).toBe(DEFAULT_FLOATING_WIDTH);
    expect(first.height).toBe(DEFAULT_FLOATING_HEIGHT);
    const existing: FloatingWindow[] = [{ id: 'w1', path: 'a.md', title: 'a.md', ...first }];
    const second = placeNewFloatingWindow(existing, desktop);
    expect(second.x).toBeLessThan(first.x);
    expect(second.y).toBeGreaterThan(first.y);

    // Selection on the left -> floating window opens to the right of the selection
    const besideRight = placeNewFloatingWindow([], desktop, { x: 120, y: 200, width: 260, height: 24 });
    expect(besideRight.x).toBeGreaterThanOrEqual(120 + 260 + 20);

    // Selection on the far right -> floating window opens to the left of the selection
    const besideLeft = placeNewFloatingWindow([], desktop, { x: 900, y: 200, width: 240, height: 24 });
    expect(besideLeft.x + besideLeft.width).toBeLessThanOrEqual(900 - 16);

    // Drop point with remembered dimensions keeps remembered width/height at drop cursor
    const remembered = { x: 40, y: 60, width: 520, height: 420 };
    const dropped = placeNewFloatingWindow([], desktop, { x: 640, y: 300 }, remembered);
    expect(dropped.width).toBe(520);
    expect(dropped.height).toBe(420);
    expect(dropped.x).toBe(Math.round(640 - 520 / 2));
  });

  it('supports 8-direction resizing while anchoring the opposite edge', () => {
    const start = { x: 300, y: 150, width: 420, height: 360 };
    const se = resizeFloatingBounds(start, 'se', 80, 60, desktop);
    expect(se).toEqual({ x: 300, y: 150, width: 500, height: 420 });

    const nw = resizeFloatingBounds(start, 'nw', -50, -40, desktop);
    expect(nw).toEqual({ x: 250, y: 110, width: 470, height: 400 });

    // Shrinking past minimum from west clamps left without shifting right edge
    const minW = resizeFloatingBounds(start, 'w', 500, 0, desktop);
    expect(minW.width).toBe(MIN_FLOATING_WIDTH);
    expect(minW.x + minW.width).toBe(start.x + start.width);

    // Shrinking past minimum from north clamps top without shifting bottom edge
    const minN = resizeFloatingBounds(start, 'n', 0, 500, desktop);
    expect(minN.height).toBe(MIN_FLOATING_HEIGHT);
    expect(minN.y + minN.height).toBe(start.y + start.height);
  });

  it('computes expanded bounds cleanly inside the viewport', () => {
    const expanded = expandedFloatingBounds(desktop);
    expect(expanded.width).toBe(820);
    expect(expanded.height).toBe(desktop.height - desktop.top - desktop.bottom - 48);
  });

  it('restores valid floating windows and filters malformed or disallowed entries', () => {
    const restored = restoreFloatingWindows([
      { id: 'w-1', path: 'Agent/chat.md', title: 'chat.md', x: 100.4, y: 80.6, width: 440, height: 500, groupColor: 'blue', groupOrder: 2 },
      { id: 'w-1', path: 'dup.md', title: 'dup.md', x: 0, y: 0, width: 400, height: 400 },
      { id: 'bad id!', path: 'x.md', title: 'x.md', x: 0, y: 0, width: 400, height: 400 },
      { id: 'web-1', path: 'webviewer://1', title: 'Web', webUrl: 'https://example.com', x: 50, y: 50, width: 400, height: 400 },
    ], false);
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      id: 'w-1',
      path: 'Agent/chat.md',
      title: 'chat.md',
      x: 100,
      y: 81,
      width: 440,
      height: 500,
      groupColor: 'blue',
      groupOrder: 2,
    });

    const withWeb = restoreFloatingWindows([
      { id: 'web-1', path: 'webviewer://1', title: 'Web', webUrl: 'https://example.com', x: 50, y: 50, width: 400, height: 400 },
    ], true);
    expect(withWeb).toHaveLength(1);
    expect(withWeb[0].webUrl).toBe('https://example.com');
  });
});
