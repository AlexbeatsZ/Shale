export type Point = { x: number; y: number; pressure: number; time: number };

const width = 2.4; // World pixels at 16 px per grid cell.

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// Mojian Geometry.segmentWidth with the default pressure (200%) and flow (100%).
function segmentWidth(points: Point[], i: number, completed: boolean): number {
  const a = points[i - 1], b = points[i];
  const progress = i / (points.length - 1);
  const taper = completed && points.length >= 4
    ? 0.24 + 0.76 * Math.min(1, progress / 0.12, (1 - progress) / 0.16)
    : 1;
  const pressure = Math.max(0.03, Math.min(1, a.pressure));
  const speed = distance(a, b) / Math.max(1, b.time - a.time);
  const flow = 1 / (1 + speed * 0.14);
  return Math.max(0.35, width * (0.38 + pressure * 0.78) * (0.72 + flow * 0.28) * taper);
}

// Two semicircles joined by their tangents, wound consistently even on reversals.
// Fill all segments together so overlapping ink doesn't accumulate opacity.
function addSegment(ctx: CanvasRenderingContext2D, x: number, y: number, u: number, v: number, r: number) {
  const angle = Math.atan2(v - y, u - x);
  const normal = angle + Math.PI / 2;
  ctx.moveTo(x + Math.cos(normal) * r, y + Math.sin(normal) * r);
  ctx.arc(x, y, r, normal, normal + Math.PI);
  ctx.arc(u, v, r, normal - Math.PI, normal);
  ctx.closePath();
}

export function drawInk(ctx: CanvasRenderingContext2D, points: Point[], completed: boolean, straight: boolean): void {
  if (!points.length) return;
  const first = points[0], last = points[points.length - 1];
  ctx.beginPath();
  if (points.length === 1) {
    ctx.arc(first.x, first.y, width / 2, 0, Math.PI * 2);
  } else if (straight) {
    addSegment(ctx, first.x, first.y, last.x, last.y, width / 2);
  } else {
    let x = first.x, y = first.y;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], c = points[i + 1];
      // Only smooth interior positions. Pressure and speed use the original samples.
      const u = c ? a.x * 0.2 + b.x * 0.6 + c.x * 0.2 : b.x;
      const v = c ? a.y * 0.2 + b.y * 0.6 + c.y * 0.2 : b.y;
      addSegment(ctx, x, y, u, v, segmentWidth(points, i, completed) / 2);
      x = u;
      y = v;
    }
  }
  ctx.fill();
}

export class HoldToStraighten {
  private start?: Point;
  private anchor?: Point;
  private last?: Point;
  private since = 0;
  private length = 0;
  snapped = false;

  begin(p: Point, now: number): void {
    this.start = this.anchor = this.last = p;
    this.since = now;
    this.length = 0;
    this.snapped = false;
  }

  move(p: Point, now: number, slop: number): void {
    if (!this.anchor) return;
    this.last = p;
    const step = distance(this.anchor, p);
    if (step > slop) {
      this.length += step;
      this.anchor = p;
      this.since = now;
    }
  }

  trySnap(now: number, delay: number): boolean {
    if (!this.start || !this.last || this.snapped || now - this.since < Math.max(200, Math.min(2000, delay))) {
      return false;
    }
    const chord = distance(this.start, this.last);
    if (chord < 8 || chord < this.length * 0.65) return false;
    this.snapped = true;
    return true;
  }
}

function nearSegment(p: Point, a: Point, b: Point, limitSquared: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const px = p.x - a.x, py = p.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared)) : 0;
  return (px - t * dx) ** 2 + (py - t * dy) ** 2 <= limitSquared;
}

function side(a: Point, b: Point, p: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// As in Mojian, hit-test stored samples with half the nominal pen width added.
// A swept eraser can cross a long segment without approaching either endpoint.
export function intersectsInk(points: Point[], a: Point, b: Point, radius: number): boolean {
  if (!points.length) return false;
  const limitSquared = (radius + width / 2) ** 2;
  if (nearSegment(points[0], a, b, limitSquared)) return true;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i];
    if (nearSegment(q, a, b, limitSquared) || nearSegment(a, p, q, limitSquared) ||
        nearSegment(b, p, q, limitSquared)) return true;
    if (side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0) return true;
  }
  return false;
}
