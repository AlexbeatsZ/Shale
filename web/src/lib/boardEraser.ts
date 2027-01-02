import type { BoardItem, Stroke } from './board';
import { drawStoredInk, inkColorFor, intersectsInk, maxPenRadius, type Point } from './boardInk';

export type Bounds = { left: number; top: number; right: number; bottom: number };
type Entry = Bounds & { stroke: Stroke };
const cell = 64, maxCells = 128;
function cells(rect: Bounds, visit: (key: string) => void) {
  const left = Math.floor(rect.left / cell), top = Math.floor(rect.top / cell);
  const right = Math.floor(rect.right / cell), bottom = Math.floor(rect.bottom / cell);
  if ((right - left + 1) * (bottom - top + 1) > maxCells) return false;
  for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) visit(x + ',' + y);
  return true;
}

// Port of Mojian EraseGesture.cs. Share the index with the visible scene, never undo history.
// Cache padded bounds and invalidate only hits, as in DryInkView.eraseAtDocument.
export class StrokeGrid {
  private grid = new Map<string, Entry[]>();
  private large: Entry[] = [];
  private all: Entry[] = [];
  constructor(items: BoardItem[]) { this.add(items); }
  add(items: BoardItem[]) {
    for (const stroke of items) {
      if (stroke.kind !== 'ink') continue;
      const pad = Math.max(0.35, maxPenRadius(stroke.brush) * 2);
      const entry = { stroke, left: stroke.x - pad, top: stroke.y - pad, right: stroke.right + pad, bottom: stroke.bottom + pad };
      this.all.push(entry);
      if (!cells(entry, key => {
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, list = []);
        list.push(entry);
      })) this.large.push(entry);
    }
  }
  candidates(rect: Bounds, visit: (entry: Entry) => void, removed?: Set<string>) {
    const seen = new Set<Entry>();
    const scan = (list?: Entry[]) => {
      if (!list) return;
      for (const entry of list) {
        if (entry.right < rect.left || entry.bottom < rect.top || entry.left > rect.right || entry.top > rect.bottom ||
          removed?.has(entry.stroke.id) || seen.has(entry)) continue;
        seen.add(entry);
        visit(entry);
      }
    };
    if (cells(rect, key => scan(this.grid.get(key)))) scan(this.large);
    else scan(this.all);
  }
  visible(bounds: Bounds, removed?: Set<string>) {
    const result: Stroke[] = [];
    this.candidates(bounds, ({ stroke }) => result.push(stroke), removed);
    return result.sort((a, b) => a.from - b.from);
  }
}

export class BoardEraser {
  private dirty?: Bounds;
  constructor(private grid: StrokeGrid, private removed: Set<string>) {}
  erase(a: Point, b: Point, r: number) {
    this.grid.candidates({ left: Math.min(a.x, b.x) - r, top: Math.min(a.y, b.y) - r,
      right: Math.max(a.x, b.x) + r, bottom: Math.max(a.y, b.y) + r }, entry => {
      const { stroke } = entry;
      if (!intersectsInk(stroke.points, a, b, r, stroke.brush, stroke.outline)) return;
      this.removed.add(stroke.id);
      const d = this.dirty;
      this.dirty = d ? { left: Math.min(d.left, entry.left), top: Math.min(d.top, entry.top),
        right: Math.max(d.right, entry.right), bottom: Math.max(d.bottom, entry.bottom) } : entry;
    }, this.removed);
  }
  repaint(ctx: CanvasRenderingContext2D, dark = false) {
    const d = this.dirty;
    if (!d) return;
    this.dirty = undefined;
    // Snap clipping edges outward to physical pixels, including antialiasing.
    const t = ctx.getTransform();
    const x = Math.max(0, Math.floor(d.left * t.a + t.e) - 2), y = Math.max(0, Math.floor(d.top * t.d + t.f) - 2);
    const w = Math.min(ctx.canvas.width, Math.ceil(d.right * t.a + t.e) + 2) - x;
    const h = Math.min(ctx.canvas.height, Math.ceil(d.bottom * t.d + t.f) + 2) - y;
    if (w <= 0 || h <= 0) return;
    const visible = this.grid.visible({ left: (x - t.e - 1) / t.a, top: (y - t.f - 1) / t.d,
      right: (x + w - t.e + 1) / t.a, bottom: (y + h - t.f + 1) / t.d }, this.removed);
    ctx.save();
    ctx.resetTransform();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.clearRect(x, y, w, h);
    ctx.setTransform(t);
    const color = ctx.fillStyle;
    for (const stroke of visible) {
      ctx.fillStyle = stroke.color ? inkColorFor(stroke.color, dark) : color;
      drawStoredInk(ctx, stroke);
    }
    ctx.restore();
  }
}
