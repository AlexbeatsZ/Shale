import { visitOutline } from './boardOutline';
import type { Brush, InkColor } from '../../../server/src/contracts/board';
import type { BoardTools } from '../../../server/src/contracts/uiSettings';

export type Point = { x: number; y: number; pressure: number; time: number };

// The original Shale 2.4-unit pen corresponds to Mojian's 0.4 mm pen.
export const unitsPerMm = 6;
export const inkColorsLight = { red: '#D62839', blue: '#185ABD' } as const;
export const inkColorsDark = { red: '#FF6B6B', blue: '#5CA4FF' } as const;
export const inkColors = inkColorsLight;

export function inkColorFor(color: InkColor, dark: boolean): string {
  return (dark ? inkColorsDark : inkColorsLight)[color];
}

export function isDarkCssColor(css: string): boolean {
  const match = css.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (!match) return false;
  const r = Number(match[1]) / 255, g = Number(match[2]) / 255, b = Number(match[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.45;
}

export const penWidth = (brush?: Brush) => (brush?.width ?? 4) * unitsPerMm / 10;

export function maxPenRadius(brush?: Brush): number {
  const w = penWidth(brush);
  if (!brush) return Math.max(0.35, w * 1.16) / 2;
  if (brush.preset === 'onenote') return w * (1 + 0.75 * brush.pressure / 100) / 2;
  return w * 1.4 * 1.17 / 2;
}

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
  const a = points[i - 1], p = points[i], b = points[i + 1];
  if (!a || !b || brush?.stability === 0) return p;
  const weight = (brush?.stability ?? 50) * 0.004;
  return { ...p, x: p.x + (a.x + b.x - 2 * p.x) * weight, y: p.y + (a.y + b.y - 2 * p.y) * weight };
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

// Mojian FountainV2Contract: stability window mapping (0..50 -> 1..20ms, 50..100 -> 20..100ms).
function stabilityWindowMillis(stability: number): number {
  const s = Math.max(0, Math.min(100, stability));
  return s <= 50 ? 1 + (s / 50) * 19 : 20 + ((s - 50) / 50) * 80;
}

// Mojian FountainV2Model.cs: 16-segment piecewise linear evaluation of p^gamma.
function pressureCurve(pressure: number, gamma: number): number {
  const p = Math.max(0, Math.min(1, pressure));
  if (gamma <= 0) return 1;
  const steps = 16;
  const scaled = p * steps;
  const idx = Math.min(steps - 1, Math.floor(scaled));
  const frac = scaled - idx;
  const a = (idx / steps) ** gamma;
  const b = ((idx + 1) / steps) ** gamma;
  return a + (b - a) * frac;
}

// Mojian FountainV2Model.cs: upsample to ~180 Hz and apply centered trapezoidal time-window smoothing
// over both (x, y) and pressure.
function modelSamples(points: Point[], stability: number): Point[] {
  if (points.length <= 2) return points;
  const upsampled: Point[] = [points[0]];
  const stepMs = 1000 / 180;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dt = b.time - a.time;
    const divs = dt > stepMs ? Math.min(100, Math.ceil(dt / stepMs)) : 1;
    for (let k = 1; k <= divs; k++) {
      const t = k / divs;
      upsampled.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        pressure: a.pressure + (b.pressure - a.pressure) * t,
        time: a.time + dt * t,
      });
    }
  }
  const windowMs = stabilityWindowMillis(stability);
  if (windowMs <= 1) return upsampled;
  const half = windowMs / 2;
  const result: Point[] = new Array(upsampled.length);
  result[0] = upsampled[0];
  result[upsampled.length - 1] = upsampled[upsampled.length - 1];
  let lo = 0, hi = 0;
  for (let i = 1; i < upsampled.length - 1; i++) {
    const center = upsampled[i].time;
    while (lo < i && center - upsampled[lo].time > half) lo++;
    while (hi + 1 < upsampled.length && upsampled[hi + 1].time - center <= half) hi++;
    if (lo === hi) { result[i] = upsampled[i]; continue; }
    let wx = 0, wy = 0, wp = 0, wSum = 0;
    for (let j = lo; j < hi; j++) {
      const a = upsampled[j], b = upsampled[j + 1];
      const dt = Math.max(0.01, b.time - a.time);
      wx += (a.x + b.x) * 0.5 * dt;
      wy += (a.y + b.y) * 0.5 * dt;
      wp += (a.pressure + b.pressure) * 0.5 * dt;
      wSum += dt;
    }
    result[i] = wSum > 0
      ? { x: wx / wSum, y: wy / wSum, pressure: wp / wSum, time: center }
      : upsampled[i];
  }
  return result;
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

// Mojian fountain-v2.json speed & direction curves.
const thinning = [0, 0.08, 0.15, 0.23, 0.46, 0.69, 0.85];
function speedTarget(speedCmPerSec: number, flow: number): number {
  const speed = Math.max(1, Math.min(64, speedCmPerSec));
  const i = Math.min(5, Math.floor(Math.log2(speed)));
  const drop = thinning[i] + (thinning[i + 1] - thinning[i]) * (speed / 2 ** i - 1);
  return 1 - Math.min(0.95, 0.0085 * flow) * drop / 0.85;
}

function directionTarget(dx: number, dy: number): number {
  const len = Math.hypot(dx, dy);
  if (len <= 1e-6) return 1;
  const down = dy / len;
  const ramp = Math.max(0, Math.min(1, (down - 0.45) / (0.65 - 0.45)));
  return 1 + 0.17 * ramp;
}

function singlePointRadius(p: Point, brush?: Brush): number {
  const width = penWidth(brush);
  if (!brush) return Math.max(0.35, width) / 2;
  if (brush.preset === 'onenote') {
    return Math.max(0, width * (1 + (brush.pressure / 100) * (1.5 * p.pressure - 0.75))) / 2;
  }
  return Math.max(0, width * 1.4 * pressureCurve(p.pressure, brush.pressure / 100)) / 2;
}

// Variable-radius outer-tangent hull between (x0, y0, r0) and (x1, y1, r1),
// matching Mojian FountainV2Model.cs continuous taper without beaded steps.
function addVariableSegment(ctx: CanvasPath, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) {
  const maxR = Math.max(r0, r1);
  if (maxR <= 1e-4) return;
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d <= Math.abs(r0 - r1) + 1e-5) {
    const cx = r0 >= r1 ? x0 : x1, cy = r0 >= r1 ? y0 : y1;
    ctx.moveTo(cx + maxR, cy);
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  const base = Math.atan2(dy, dx);
  const cos = Math.max(-1, Math.min(1, (r0 - r1) / d));
  const offset = Math.acos(cos);
  const a1 = base + offset, a2 = base - offset;
  ctx.moveTo(x0 + Math.cos(a1) * r0, y0 + Math.sin(a1) * r0);
  ctx.arc(x0, y0, r0, a1, a2 + Math.PI * 2);
  ctx.lineTo(x1 + Math.cos(a2) * r1, y1 + Math.sin(a2) * r1);
  ctx.arc(x1, y1, r1, a2, a1);
  ctx.closePath();
}

export type InkSegment = (x: number, y: number, u: number, v: number, radius: number, endRadius?: number) => void;

// Canvas and vector output must use the same pressure, taper and smoothing.
export function forEachInkSegment(points: Point[], straight: boolean, brush: Brush | undefined, segment: InkSegment): void {
  if (!points.length) return;
  const width = penWidth(brush);
  const first = points[0], last = points[points.length - 1];
  if (points.length === 1) {
    const r = singlePointRadius(first, brush);
    if (r > 1e-4) segment(first.x, first.y, first.x, first.y, r, r);
    return;
  }
  if (straight) {
    segment(first.x, first.y, last.x, last.y, width / 2, width / 2);
    return;
  }
  if (!brush) {
    let x = first.x, y = first.y;
    for (let i = 1; i < points.length; i++) {
      const tip = smoothPoint(points, i, brush);
      const r = originalWidth(points, i) / 2;
      segment(x, y, tip.x, tip.y, r, r);
      x = tip.x; y = tip.y;
    }
    return;
  }
  const modeled = modelSamples(points, brush.stability);
  const radii: number[] = new Array(modeled.length);
  if (brush.preset === 'onenote') {
    const gamma = brush.pressure / 100;
    for (let i = 0; i < modeled.length; i++) {
      radii[i] = Math.max(0, width * (1 + gamma * (1.5 * modeled[i].pressure - 0.75))) / 2;
    }
  } else {
    const gamma = brush.pressure / 100;
    let speedResp = 1, dirResp = 1;
    for (let i = 0; i < modeled.length; i++) {
      if (i > 0) {
        const prev = modeled[Math.max(0, i - 2)];
        const next = modeled[Math.min(modeled.length - 1, i + 2)];
        const dt = Math.max(1, next.time - prev.time);
        const dx = next.x - prev.x, dy = next.y - prev.y;
        const speedCm = Math.hypot(dx, dy) * 100 / unitsPerMm / dt;
        const stepDt = Math.max(0, modeled[i].time - modeled[i - 1].time);
        const alpha = i === 1 ? 1 : (stepDt > 0 ? 1 - Math.exp(-stepDt / 25) : 0);
        speedResp += (speedTarget(speedCm, brush.flow) - speedResp) * alpha;
        dirResp += (directionTarget(dx, dy) - dirResp) * alpha;
      }
      radii[i] = Math.max(0, width * 1.4 * pressureCurve(modeled[i].pressure, gamma) * speedResp * dirResp) / 2;
    }
  }
  for (let i = 1; i < modeled.length; i++) {
    const a = modeled[i - 1], b = modeled[i];
    segment(a.x, a.y, b.x, b.y, radii[i - 1], radii[i]);
  }
}

function traceInk(ctx: CanvasPath, points: Point[], straight: boolean, brush?: Brush, outline?: string) {
  if (outline) {
    visitOutline(outline, points[0], (x, y, first, last) => {
      if (first) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      if (last) ctx.closePath();
    });
  } else if (points.length === 1) {
    const r = singlePointRadius(points[0], brush);
    if (r > 1e-4) ctx.arc(points[0].x, points[0].y, r, 0, Math.PI * 2);
  } else {
    forEachInkSegment(points, straight, brush, (x, y, u, v, r0, r1) => addVariableSegment(ctx, x, y, r0, u, v, r1 ?? r0));
  }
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

function nearSegment(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }, limitSquared: number): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const px = p.x - a.x, py = p.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared)) : 0;
  return (px - t * dx) ** 2 + (py - t * dy) ** 2 <= limitSquared;
}

function side(a: { x: number; y: number }, b: { x: number; y: number }, p: { x: number; y: number }): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

// Swept segment-to-stroke hit test using expanded brush radius (and outline contours when present)
// so fast sweeps never tunnel and heavy-pressure outer edges are hit reliably.
export function intersectsInk(points: Point[], a: Point, b: Point, radius: number, brush?: Brush, outline?: string): boolean {
  if (!points.length) return false;
  const expanded = Math.max(penWidth(brush) / 2, maxPenRadius(brush));
  const limitSquared = (radius + expanded) ** 2;
  if (nearSegment(points[0], a, b, limitSquared)) return true;
  let p = points[0];
  for (let i = 1; i < points.length; i++) {
    const q = smoothPoint(points, i, brush);
    if (nearSegment(q, a, b, limitSquared) || nearSegment(a, p, q, limitSquared) ||
        nearSegment(b, p, q, limitSquared)) return true;
    if (side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0) return true;
    p = q;
  }
  if (outline) {
    let hit = false;
    const rSq = radius * radius;
    let firstPt = { x: 0, y: 0 }, prevPt = { x: 0, y: 0 };
    visitOutline(outline, points[0], (x, y, first, last) => {
      if (hit) return;
      const curr = { x, y };
      if (nearSegment(curr, a, b, rSq)) { hit = true; return; }
      if (first) { firstPt = curr; prevPt = curr; return; }
      if (nearSegment(a, prevPt, curr, rSq) || nearSegment(b, prevPt, curr, rSq) ||
          (side(a, b, prevPt) * side(a, b, curr) < 0 && side(prevPt, curr, a) * side(prevPt, curr, b) < 0)) {
        hit = true; return;
      }
      if (last && (nearSegment(a, curr, firstPt, rSq) || nearSegment(b, curr, firstPt, rSq))) hit = true;
      prevPt = curr;
    });
    if (hit) return true;
  }
  return false;
}

// One instance per contact. Travel includes low-pressure and coalesced points,
// even if the tip returns to its starting position. Dwell slop is screen-space.
export class PressureDwell {
  private anchor?: Point;
  private previous?: Point;
  private travel = 0;
  private exceeded = false;
  constructor(private tools: BoardTools, private zoom: number) {}
  sample(p: Point): number | undefined {
    if (this.previous) this.travel += distance(this.previous, p);
    this.previous = p;
    if (this.travel > this.tools.travel * unitsPerMm) {
      this.exceeded = true;
      this.anchor = undefined;
      return;
    }
    if (p.pressure < this.tools.threshold / 100) {
      this.anchor = undefined;
      return;
    }
    if (!this.anchor || distance(this.anchor, p) * this.zoom > 2) this.anchor = p;
    return Math.max(0, this.tools.dwell - (p.time - this.anchor.time));
  }
  isCandidate(): boolean {
    return !this.exceeded && this.anchor !== undefined;
  }
  shouldActivate(nowMs?: number): boolean {
    if (this.exceeded || !this.anchor) return false;
    if (nowMs === undefined) return true;
    return nowMs - this.anchor.time >= this.tools.dwell;
  }
}
