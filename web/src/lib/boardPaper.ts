import { cell, type BoardItem, type Stroke } from './board';
import { forEachInkSegment, penWidth, unitsPerMm } from './boardInk';

export type BoardPaper = { width: number; height: number };
export const initialPaper: BoardPaper = { width: 210 * unitsPerMm, height: 297 * unitsPerMm };
const margin = 24 * unitsPerMm;
const step = 100 * unitsPerMm;

// Mojian BoundlessPageLayout.requiredExtent. Exactly on the margin also grows.
function extent(current: number, edge: number) {
  if (!Number.isFinite(edge) || edge < current - margin) return current;
  return current + (Math.floor((edge + margin - current) / step) + 1) * step;
}

export function growPaper(paper: BoardPaper, right: number, bottom: number): BoardPaper {
  if (right < 0 || bottom < 0) return paper;
  const width = extent(paper.width, right), height = extent(paper.height, bottom);
  return width === paper.width && height === paper.height ? paper : { width, height };
}

export function restoreBoardPapers(raw: unknown): Record<string, BoardPaper> {
  const papers: Record<string, BoardPaper> = Object.create(null);
  if (raw && typeof raw === 'object') for (const [path, value] of Object.entries(raw)) {
    const { width, height } = value ?? {};
    if (Number.isSafeInteger(width) && width >= initialPaper.width && (width - initialPaper.width) % step === 0 &&
        Number.isSafeInteger(height) && height >= initialPaper.height && (height - initialPaper.height) % step === 0)
      papers[path] = { width, height };
  }
  return papers;
}

// The reader reuses the points even when edits ahead of a stroke shift its source range.
const inkEdges = new WeakMap<Stroke['points'], { right: number; bottom: number }>();
function strokeEdge(item: Stroke) {
  const cached = inkEdges.get(item.points);
  if (cached) return cached;
  let right = -Infinity, bottom = -Infinity;
  forEachInkSegment(item.points, item.straight, item.brush, (x, y, u, v, radius) => {
    right = Math.max(right, Math.max(x, u) + radius);
    bottom = Math.max(bottom, Math.max(y, v) + radius);
  });
  const edge = { right, bottom };
  inkEdges.set(item.points, edge);
  return edge;
}

export function paperForItems(paper: BoardPaper, items: readonly BoardItem[]) {
  for (const item of items) {
    if (item.kind === 'text') {
      // The mounted Markdown block supplies any extra height after layout.
      if (item.source.trim()) paper = growPaper(paper, item.x + Math.max(5 * cell, item.width), item.bottom);
    } else {
      // Most strokes cannot reach the margin even at maximum pressure.
      const pad = penWidth(item.brush);
      if (item.right + pad < paper.width - margin && item.bottom + pad < paper.height - margin) continue;
      const edge = item.outline ? item : strokeEdge(item);
      paper = growPaper(paper, edge.right, edge.bottom);
    }
  }
  return paper;
}
