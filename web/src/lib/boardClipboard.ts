import { blockLine, cell, inkLine, type BoardItem } from './board';

export type BoardBounds = { x: number; y: number; right: number; bottom: number };

type ClipboardPayload = {
  items: BoardItem[];
  bounds: BoardBounds;
  lastTarget?: { x: number; y: number };
  repeatCount: number;
};

let clipboard: ClipboardPayload | null = null;

export function hasBoardClipboard(): boolean {
  return !!clipboard && clipboard.items.length > 0;
}

export function clearBoardClipboard(): void {
  clipboard = null;
}

export function copyBoardItems(items: BoardItem[], bounds: BoardBounds): void {
  if (!items.length) return;
  // Snapshot immutable copies so later edits or deletes never mutate clipboard data.
  const clonedItems: BoardItem[] = items.map(item => item.kind === 'text'
    ? { ...item }
    : { ...item, points: item.points.map(p => ({ ...p })), brush: item.brush ? { ...item.brush } : undefined });
  clipboard = { items: clonedItems, bounds: { ...bounds }, repeatCount: 0 };

  const textSummary = items.filter(item => item.kind === 'text').map(item => item.source).join('\n\n').trim();
  if (textSummary && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(textSummary).catch(() => {});
  }
}

export function materializeItems(items: BoardItem[], dx: number, dy: number): { ids: string[]; text: string } {
  const ids: string[] = [];
  const lines: string[] = [];
  for (const item of items) {
    const id = crypto.randomUUID();
    ids.push(id);
    if (item.kind === 'text') {
      lines.push(blockLine(id, item.x + dx, item.y + dy, item.width, item.source));
    } else {
      lines.push(inkLine(
        id,
        item.points.map(p => ({ ...p, x: p.x + dx, y: p.y + dy })),
        item.straight,
        item.color,
        item.brush,
        item.outline,
      ));
    }
  }
  return { ids, text: lines.join('') };
}

/** Duplicate in place, shifted left by 1 cell and down by 1 cell (-16, +16). */
export function duplicateBoardItems(items: BoardItem[]): { ids: string[]; text: string } {
  return materializeItems(items, -cell, cell);
}

/** Paste clipboard items with top-left aligned to target (x, y). Repeated pastes at the
 * same location step left and down by 1 cell each time so copies remain distinct. */
export function pasteBoardItems(target: { x: number; y: number }): { ids: string[]; text: string } | null {
  if (!clipboard || !clipboard.items.length) return null;
  const sameSpot = clipboard.lastTarget &&
    Math.abs(clipboard.lastTarget.x - target.x) < 2 &&
    Math.abs(clipboard.lastTarget.y - target.y) < 2;
  const step = sameSpot ? clipboard.repeatCount + 1 : 0;
  clipboard.lastTarget = { x: target.x, y: target.y };
  clipboard.repeatCount = step;
  const dx = target.x - clipboard.bounds.x - step * cell;
  const dy = target.y - clipboard.bounds.y + step * cell;
  return materializeItems(clipboard.items, dx, dy);
}

export function pastePlainTextBlock(text: string, target: { x: number; y: number }, maxWidth: number): { ids: string[]; text: string } | null {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return null;
  const id = crypto.randomUUID();
  const width = Math.max(8 * cell, Math.min(24 * cell, Math.round(maxWidth)));
  return { ids: [id], text: blockLine(id, target.x, target.y, width, normalized) };
}
