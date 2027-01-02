import { visitOutline } from './boardOutline';
import type { Brush } from '../../../server/src/contracts/board';
import type { BoardTools } from '../../../server/src/contracts/uiSettings';

export type Point = { x: number; y: number; pressure: number; time: number };

// The original Shale 2.4-unit pen corresponds to Mojian's 0.4 mm pen.
export const unitsPerMm = 6;
export const inkColors = { red: '#df3846', blue: '#185abd' };
export const penWidth = (brush?: Brush) => (brush?.width ?? 4) * unitsPerMm / 10;
export function brushFor(tools: BoardTools): Brush {
  const { preset, width } = tools;
  return { preset, width, flow: 0, ...tools[preset] };
}

// Use exactly the stored coordinates, pressure and time while the tip is down.
export function quantize(p: Point, start: number): Point {
  return { x: Math.round(p.x * 16) / 16, y: Math.round(p.y * 16) / 16,
    pressure: Math.round(p.pressure * 255) / 255, time: Math.round(p.time - start) };
}

export function smoothPoint(points: Point[], i: number, brush?: Brush): Point {
  const a = points[i-1], p = points[i], b = points[i+1];
  if (!a || !b || brush?.stability === 0) return p;
  const weight = (brush?.stability ?? 50) * .004;
  return { ...p, x: p.x + (a.x + b.x - 2*p.x) * weight, y: p.y + (a.y + b.y - 2*p.y) * weight };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// Unspecialized Shale strokes carry their original fixed pressure and taper model.
function originalWidth(points: Point[], i: number): number {
  const a = points[i - 1], b = points[i];
  const progress = i / (points.length - 1);
  const taper = points.length >= 4
    ? 0.24 + 0.76 * Math.min(1, progress / 0.12, (1 - progress) / 0.16)
    : 1;
  const pressure = Math.max(0.03, Math.min(1, a.pressure));
  const speed = distance(a, b) / Math.max(1, b.time - a.time);
  const flow = 1 / (1 + speed * 0.14);
  return Math.max(0.35, penWidth() * (0.38 + pressure * 0.78) * (0.72 + flow * 0.28) * taper);
}

// Mojian's built-in Notein speed curve, sampled at 1, 2, 4, …, 64 cm/s.
const thinning = [0, .08, .15, .23, .46, .69, .85];
function inkFactor(a: Point, b: Point, brush: Brush) {
  const speed = Math.max(1, Math.min(64, distance(a,b) * 100 / unitsPerMm / Math.max(1, b.time - a.time)));
  const i = Math.min(5, Math.floor(Math.log2(speed)));
  const drop = thinning[i] + (thinning[i+1] - thinning[i]) * (speed / 2**i - 1);
  const direction = Math.max(0, (b.y - a.y) / (distance(a,b) || 1));
  return (1 - Math.min(.95, .0085 * brush.flow) * drop / .85) * (1 + .17 * direction);
}

// Two semicircles joined by their tangents, wound consistently even on reversals.
// Fill all segments together so overlapping ink doesn't accumulate opacity.
function addSegment(ctx: CanvasPath, x: number, y: number, u: number, v: number, r: number) {
  const angle = Math.atan2(v - y, u - x);
  const normal = angle + Math.PI / 2;
  ctx.moveTo(x + Math.cos(normal) * r, y + Math.sin(normal) * r);
  ctx.arc(x, y, r, normal, normal + Math.PI);
  ctx.arc(u, v, r, normal - Math.PI, normal);
  ctx.closePath();
}

type InkSegment = (x: number, y: number, u: number, v: number, radius: number) => void;

// Canvas and vector output must use the same pressure, taper and smoothing.
export function forEachInkSegment(points: Point[], straight: boolean, brush: Brush | undefined, segment: InkSegment): void {
  if (!points.length) return;
  const width = penWidth(brush);
  const first = points[0], last = points[points.length - 1];
  if (points.length === 1 || straight) {
    segment(first.x, first.y, last.x, last.y, width / 2);
  } else {
    let x = first.x, y = first.y, factor = 1;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const tip = smoothPoint(points, i, brush);
      let size: number;
      if (!brush) size = originalWidth(points, i);
      else if (brush.preset === 'onenote') {
        size = width * (1 + brush.pressure / 100 * (1.5 * a.pressure - .75));
      } else {
        const target = inkFactor(a, b, brush);
        factor += (target - factor) * (i === 1 ? 1 : 1 - Math.exp(-Math.max(1, b.time-a.time) / 25));
        size = width * 1.4 * a.pressure ** (brush.pressure / 100) * factor;
      }
      segment(x, y, tip.x, tip.y, Math.max(.35, size) / 2);
      x = tip.x;
      y = tip.y;
    }
  }
}

function traceInk(ctx: CanvasPath, points: Point[], straight: boolean, brush?: Brush, outline?: string) {
  if (outline) {
    visitOutline(outline,points[0],(x,y,first,last) => {
      if (first) ctx.moveTo(x,y); else ctx.lineTo(x,y);
      if (last) ctx.closePath();
    });
  } else if (points.length === 1) ctx.arc(points[0].x, points[0].y, penWidth(brush) / 2, 0, Math.PI * 2);
  else forEachInkSegment(points, straight, brush, (x, y, u, v, radius) => addSegment(ctx, x, y, u, v, radius));
}

// Only immutable board records enter this cache. A live stroke mutates its points in place.
type StoredStroke = { points: Point[]; straight: boolean; brush?: Brush; outline?: string };
const paths = new WeakMap<Point[], Path2D>();
export function drawStoredInk(ctx: CanvasRenderingContext2D, stroke: StoredStroke) {
  let path = paths.get(stroke.points);
  if (!path) {
    path = new Path2D();
    traceInk(path, stroke.points, stroke.straight, stroke.brush, stroke.outline);
    paths.set(stroke.points, path);
  }
  ctx.fill(path);
}

export function drawInk(ctx: CanvasRenderingContext2D, points: Point[], straight: boolean, brush?: Brush, outline?: string): void {
  if (!points.length) return;
  ctx.beginPath();
  traceInk(ctx, points, straight, brush, outline);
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
export function intersectsInk(points: Point[], a: Point, b: Point, radius: number, brush?: Brush): boolean {
  if (!points.length) return false;
  const limitSquared = (radius + penWidth(brush) / 2) ** 2;
  if (nearSegment(points[0], a, b, limitSquared)) return true;
  let p = points[0];
  for (let i = 1; i < points.length; i++) {
    const q = smoothPoint(points, i, brush);
    if (nearSegment(q, a, b, limitSquared) || nearSegment(a, p, q, limitSquared) ||
        nearSegment(b, p, q, limitSquared)) return true;
    if (side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0) return true;
    p = q;
  }
  return false;
}

// One instance per contact. Travel includes low-pressure and coalesced points,
// even if the tip returns to its starting position. Dwell slop is screen-space.
export class PressureDwell {
  private anchor?: Point;
  private previous?: Point;
  private travel = 0;
  constructor(private tools: BoardTools, private zoom: number) {}
  sample(p: Point): number | undefined {
    if (this.previous) this.travel += distance(this.previous, p);
    this.previous = p;
    if (this.travel > this.tools.travel * unitsPerMm || p.pressure < this.tools.threshold / 100) {
      this.anchor = undefined;
      return;
    }
    if (!this.anchor || distance(this.anchor, p) * this.zoom > 2) this.anchor = p;
    return Math.max(0, this.tools.dwell - (p.time - this.anchor.time));
  }
}
