import { scaleOutline, visitOutline } from './boardOutline';
import type { DocumentSession, DocumentSnapshot, SourceChange } from '@shale/markdown-core';
import { isBoard, inkRecord, type Brush, type InkColor } from '../../../server/src/contracts/board';
import { smoothPoint, type Point } from './boardInk';

export const boardHeader = '---\nshale-board: 1\n---\n\n';
export const cell = 16;
export const snap = (v: number) => Math.round(v / cell) * cell;
export { isBoard } from '../../../server/src/contracts/board';
interface Item { id: string; from: number; to: number; x: number; y: number; right: number; bottom: number }
export interface Block extends Item { kind: 'text'; width: number; start: number; source: string }
export interface Stroke extends Item { kind: 'ink'; points: Point[]; straight: boolean; color?: InkColor; brush?: Brush; outline?: string }
export type BoardItem = Block | Stroke;

// Delta-encoded coordinates in 1/16 px, quantized pressure, elapsed milliseconds.
// One line per stroke keeps unrelated objects independent in the Markdown diff.
export function inkLine(id: string, points: Point[], straight: boolean, color?: InkColor, brush?: Brush, outline?: string) {
  const bytes: string[] = [];
  let x = 0, y = 0, time = 0;
  function write(value: number) {
    if (!Number.isSafeInteger(2 * value)) throw Error('笔迹坐标超出可表示范围');
    let n = value < 0 ? -2 * value - 1 : 2 * value;
    while (n >= 128) { bytes.push(String.fromCharCode(128 + n % 128)); n = Math.floor(n / 128); }
    bytes.push(String.fromCharCode(n));
  }
  for (const p of points) {
    const a = Math.round(p.x * 16), b = Math.round(p.y * 16), t = Math.round(p.time - points[0].time);
    write(a - x); write(b - y); write(t - time);
    bytes.push(String.fromCharCode(Math.round(p.pressure * 255)));
    x = a; y = b; time = t;
  }
  const style = brush && [brush.preset, brush.width, brush.pressure, brush.flow, brush.stability].join(':');
  return ['<!-- ink', id, Number(straight), color, style, btoa(bytes.join('')), outline ? 'outline:' + outline : undefined, '-->\n'].filter(v => v !== undefined).join(' ');
}

function decode(data: string) {
  const raw = atob(data), points: Point[] = [];
  let i = 0, x = 0, y = 0, time = 0;
  function read() {
    let n = 0, scale = 1;
    while (i < raw.length && scale <= Number.MAX_SAFE_INTEGER) {
      const v = raw.charCodeAt(i++);
      n += (v & 127) * scale;
      if (v < 128) return n % 2 ? -(n + 1) / 2 : n / 2;
      scale *= 128;
    }
    throw Error('笔迹数据不完整');
  }
  while (i < raw.length) {
    x += read(); y += read(); time += read();
    if (i >= raw.length) throw Error('缺少压感');
    points.push({ x: x / 16, y: y / 16, pressure: raw.charCodeAt(i++) / 255, time });
  }
  return points;
}

export function blockLine(id: string, x: number, y: number, width: number, source: string) {
  const safeWidth = Math.max(cell, Math.round(width));
  return '<!-- block ' + id + ' ' + [Math.round(x), Math.round(y), safeWidth].join(' ') + ' -->\n' + source + '\n<!-- end ' + id + ' -->\n';
}

// Like Mojian's SceneOrderCache, retain the ordered text entries across ink
// appends. A shared token proves a prefix, even if React skipped snapshots.
// Never link to a previous array: that would retain every past page.
const pages = new WeakMap<BoardItem[], { series: symbol; blocks: Block[] }>();
const textBlocks = (items: BoardItem[]) => items.filter((item): item is Block => item.kind === 'text');
export function boardBlocks(items: BoardItem[]) {
  return pages.get(items)?.blocks ?? textBlocks(items);
}
export function appendedItems(before: BoardItem[], after: BoardItem[]) {
  const page = pages.get(before);
  if (page && after.length >= before.length && page.series === pages.get(after)?.series)
    return after.slice(before.length);
}

export function boardReader() {
  let previous = new Map<string, Stroke>();
  let source = '', records: BoardItem[] = [], ids = new Set<string>();
  return (text: string) => {
    if (source === text) return records;
    // A completed append has a known record boundary. Parse just its suffix.
    // Never mutate the previous snapshot, even on a corrupt/duplicate record.
    const append = !!source && source.endsWith('\n') && text.startsWith(source);
    const next = new Map<string, Stroke>(), items: BoardItem[] = [], seen = new Set<string>();
    const marker = /^<!-- (ink|block) ([\da-f-]+) (.+) -->\n/gm;
    marker.lastIndex = append ? source.length : text.indexOf('\n---\n', 4) + 5;
    for (let match; (match = marker.exec(text));) {
      const [line, kind, id, data] = match, from = match.index, start = marker.lastIndex;
      if (seen.has(id) || append && ids.has(id)) throw Error('白板对象编号重复');
      seen.add(id);
      if (kind === 'block') {
        const [x, y, width] = data.split(' ').map(Number);
        const close = '\n<!-- end ' + id + ' -->\n', end = text.indexOf(close, start);
        if (end < 0 || ![x, y, width].every(n => Number.isSafeInteger(n)) || width < cell)
          throw Error('文本块数据不完整');
        marker.lastIndex = end + close.length;
        items.push({ kind: 'text', id, x, y, width, right: x + width, bottom: y + cell * 2, from, start,
          source: text.slice(start, end), to: marker.lastIndex });
      } else {
        let stroke = previous.get(line);
        if (!stroke) {
          const record = inkRecord(data);
          if (!record) throw Error('笔迹数据不完整');
          const { color, straight, brush, encoded, outline } = record;
          const points = decode(encoded);
          let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
          for (const p of points) {
            x = Math.min(x, p.x); y = Math.min(y, p.y); right = Math.max(right, p.x); bottom = Math.max(bottom, p.y);
          }
          if (outline) visitOutline(outline, points[0], (u, v) => {
            x = Math.min(x, u); y = Math.min(y, v); right = Math.max(right, u); bottom = Math.max(bottom, v);
          });
          stroke = { kind: 'ink', id, points, color, straight, brush, outline, from, to: start, x, y, right, bottom };
        }
        if (stroke.from !== from) stroke = { ...stroke, from, to: start };
        next.set(line, stroke); items.push(stroke);
      }
    }
    const blocks = textBlocks(items);
    if (append) {
      const page = pages.get(records)!;
      for (const [line, stroke] of next) previous.set(line, stroke);
      for (const id of seen) ids.add(id);
      records = records.concat(items);
      pages.set(records, { series: page.series, blocks: blocks.length ? page.blocks.concat(blocks) : page.blocks });
    } else {
      previous = next;
      ids = seen;
      records = items;
      pages.set(records, { series: Symbol(), blocks });
    }
    source = text;
    return records;
  };
}

export function moved(item: BoardItem, dx: number, dy: number, dw = 0) {
  return item.kind === 'text'
    ? blockLine(item.id, item.x + dx, item.y + dy, Math.max(5 * cell, item.width + dw), item.source)
    : inkLine(item.id, item.points.map(p => ({ ...p, x: p.x + dx, y: p.y + dy })), item.straight, item.color, item.brush, item.outline);
}

/** Scale strokes geometrically, while resizing text blocks' layout box only
 * (preserving font size and embedded image sizes inside Markdown blocks). */
export function scaled(item: BoardItem, anchorX: number, anchorY: number, sx: number, sy: number) {
  if (item.kind === 'text') {
    const newX = anchorX + (item.x - anchorX) * sx;
    const newY = anchorY + (item.y - anchorY) * sy;
    const newWidth = Math.max(5 * cell, item.width * Math.abs(sx));
    return blockLine(item.id, newX, newY, newWidth, item.source);
  }
  const nextPoints = item.points.map(p => ({
    ...p,
    x: Math.round((anchorX + (p.x - anchorX) * sx) * 16) / 16,
    y: Math.round((anchorY + (p.y - anchorY) * sy) * 16) / 16,
  }));
  const scaleAvg = Math.sqrt(Math.abs(sx * sy));
  const nextBrush = item.brush
    ? { ...item.brush, width: Math.max(1, Math.min(20, Math.round(item.brush.width * scaleAvg))) }
    : undefined;
  const nextOutline = item.outline && item.points.length
    ? scaleOutline(item.outline, item.points[0], nextPoints[0], anchorX, anchorY, sx, sy)
    : undefined;
  return inkLine(item.id, nextPoints, item.straight, item.color, nextBrush, nextOutline);
}

export function inside(x: number, y: number, polygon: Point[]) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (x >= Math.min(a.x, b.x) && x <= Math.max(a.x, b.x) && y >= Math.min(a.y, b.y) && y <= Math.max(a.y, b.y)
        && Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) < 1e-7) return true;
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}

export function fragment(snapshot: DocumentSnapshot, source: string) {
  return { ...snapshot, raw: source, text: source, historyState: undefined };
}
export function editBlock(doc: DocumentSession, block: Block, changes: SourceChange[], version: number, origin: string) {
  const latest = doc.snapshot;
  if (latest.conflict || !isBoard(latest.text)) throw Error('请先检查白板的磁盘版本');
  if (latest.version !== version) {
    const current = boardBlocks(boardReader()(latest.text)).find(item => item.id === block.id);
    if (!current || current.source !== block.source) throw Error('这个文本块已被修改，请检查内容后重新编辑');
    block = current;
  }
  const mapped = changes.map(({ from, to, insert }) => {
    if (from < 0 || to > block.source.length || from > to) throw Error('编辑超出文本块范围');
    return { from: block.start + from, to: block.start + to, insert: insert.replace(/\r\n?/g, '\n') };
  });
  doc.edit(latest.version, mapped, origin + ':' + block.id);
  const end = doc.snapshot.text.indexOf('\n<!-- end ' + block.id + ' -->', block.start);
  return fragment(doc.snapshot, doc.snapshot.text.slice(block.start, end));
}

// Test the rendered centreline. Check the intervals between intersections too:
// even a two-point straight line can leave a concave lasso and come back in.
export function enclosesInk(points: Point[], polygon: Point[], brush?: Brush) {
  if (!points.length || polygon.length < 3) return false;
  let prev = points[0];
  if (!inside(prev.x, prev.y, polygon)) return false;
  for (let k = 1; k < points.length; k++) {
    const current = smoothPoint(points, k, brush);
    if (!inside(current.x, current.y, polygon)) return false;
    const dx = current.x - prev.x, dy = current.y - prev.y;
    const cuts = [0, 1];
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const u = polygon[j], v = polygon[i], ex = v.x - u.x, ey = v.y - u.y;
      const cross = dx * ey - dy * ex;
      if (!cross) continue;
      const x = u.x - prev.x, y = u.y - prev.y;
      const t = (x * ey - y * ex) / cross, s = (x * dy - y * dx) / cross;
      if (t > 0 && t < 1 && s >= 0 && s <= 1) cuts.push(t);
    }
    cuts.sort((a, b) => a - b);
    for (let j = 1; j < cuts.length; j++) {
      const t = (cuts[j - 1] + cuts[j]) / 2;
      if (!inside(prev.x + t * dx, prev.y + t * dy, polygon)) return false;
    }
    prev = current;
  }
  return true;
}

export type PenTool = 'pencil' | 'hand' | 'type' | 'eraser' | 'lasso' | 'space';
export function pointerAction(pointer: string, button: number, buttons: number, pen: PenTool, readOnly: boolean, pan: boolean) {
  if (readOnly) return button === 2 ? 'none' : 'hand';
  if (button === 1 || pan && pointer === 'mouse') return 'hand';
  if (button === 2) return 'lasso';
  if (pointer === 'pen') return button === 5 || buttons & 32 ? 'eraser' : pen;
  return pen === 'space' ? 'space' : 'direct';
}

export function rectangle(a: Point, b: Point) {
  return [a, { ...a, x: b.x }, b, { ...b, x: a.x }];
}
