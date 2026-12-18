import { clampPdfZoom } from './pdf/zoom';

export interface TextContext {
  text: string;
  offset: number;
}

export interface TextTabPosition {
  kind: 'text';
  scrollAnchor: number;
  scrollOffset: number;
  scrollLeft?: number;
  context?: TextContext;
}

export interface AgentTabPosition {
  kind: 'agent';
  atBottom?: boolean;
  messageId?: string;
  charOffset?: number;
  offset?: number;
  scrollTop?: number;
}

export interface PagedTabPosition {
  kind: 'paged';
  page: number;
  pageRatio: number;
  zoom?: number;
  scrollLeft?: number;
}

export interface VirtualTabPosition {
  kind: 'virtual';
  stream: string;
  pdfZoom?: number;
  sourcePath?: string;
  top?: number;
  page?: number;
  pageRatio?: number;
  line?: number;
  charOffset?: number;
  lineOffset?: number;
  context?: TextContext;
}

export type TabReadingPosition =
  | TextTabPosition
  | AgentTabPosition
  | PagedTabPosition
  | VirtualTabPosition;

const flushers = new Set<() => void>();

export function registerTabPositionFlusher(flusher: () => void): () => void {
  flushers.add(flusher);
  return () => { flushers.delete(flusher); };
}

export function flushTabPositions(): void {
  for (const flush of [...flushers]) {
    try { flush(); } catch { /* ignore detached view errors during flush */ }
  }
}

const nonNegativeInt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;

const clampedRatio = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000 : undefined;

function sanitizeContext(raw: unknown): TextContext | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const { text, offset } = raw as { text?: unknown; offset?: unknown };
  if (typeof text !== 'string' || !text.length || text.length > 256) return undefined;
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0 || offset > text.length) return undefined;
  return { text, offset };
}

export function sanitizeTabPosition(raw: unknown): TabReadingPosition | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const item = raw as Record<string, unknown>;
  if (item.kind === 'text') {
    const scrollAnchor = nonNegativeInt(item.scrollAnchor);
    const scrollOffset = nonNegativeInt(item.scrollOffset);
    if (scrollAnchor === undefined || scrollOffset === undefined) return undefined;
    const scrollLeft = nonNegativeInt(item.scrollLeft);
    const context = sanitizeContext(item.context);
    return {
      kind: 'text',
      scrollAnchor,
      scrollOffset,
      ...(scrollLeft ? { scrollLeft } : {}),
      ...(context ? { context } : {}),
    };
  }
  if (item.kind === 'agent') {
    if (item.atBottom === true) return { kind: 'agent', atBottom: true };
    const messageId = typeof item.messageId === 'string' && item.messageId ? item.messageId : undefined;
    const charOffset = nonNegativeInt(item.charOffset);
    const offset = nonNegativeInt(item.offset);
    const scrollTop = nonNegativeInt(item.scrollTop);
    if (!messageId && scrollTop === undefined) return undefined;
    return {
      kind: 'agent',
      ...(messageId ? { messageId } : {}),
      ...(charOffset !== undefined ? { charOffset } : {}),
      ...(offset !== undefined ? { offset } : {}),
      ...(scrollTop !== undefined ? { scrollTop } : {}),
    };
  }
  if (item.kind === 'paged') {
    const page = typeof item.page === 'number' && Number.isInteger(item.page) && item.page >= 1 ? item.page : undefined;
    const pageRatio = clampedRatio(item.pageRatio ?? 0);
    if (page === undefined || pageRatio === undefined) return undefined;
    const zoom = typeof item.zoom === 'number' && Number.isFinite(item.zoom) ? clampPdfZoom(item.zoom) : undefined;
    const scrollLeft = nonNegativeInt(item.scrollLeft);
    return {
      kind: 'paged',
      page,
      pageRatio,
      ...(zoom !== undefined && zoom !== 1 ? { zoom } : {}),
      ...(scrollLeft ? { scrollLeft } : {}),
    };
  }
  if (item.kind === 'virtual') {
    if (typeof item.stream !== 'string' || !item.stream) return undefined;
    const pdfZoom = typeof item.pdfZoom === 'number' && Number.isFinite(item.pdfZoom) ? clampPdfZoom(item.pdfZoom) : undefined;
    const sourcePath = typeof item.sourcePath === 'string' && item.sourcePath ? item.sourcePath : undefined;
    const top = nonNegativeInt(item.top);
    const page = typeof item.page === 'number' && Number.isInteger(item.page) && item.page >= 1 ? item.page : undefined;
    const pageRatio = page !== undefined ? clampedRatio(item.pageRatio ?? 0) : undefined;
    const line = nonNegativeInt(item.line);
    const charOffset = nonNegativeInt(item.charOffset);
    const lineOffset = nonNegativeInt(item.lineOffset);
    const context = sanitizeContext(item.context);
    return {
      kind: 'virtual',
      stream: item.stream,
      ...(pdfZoom !== undefined && pdfZoom !== 1 ? { pdfZoom } : {}),
      ...(sourcePath ? { sourcePath } : {}),
      ...(top !== undefined ? { top } : {}),
      ...(page !== undefined ? { page, pageRatio: pageRatio ?? 0 } : {}),
      ...(line !== undefined ? { line } : {}),
      ...(charOffset !== undefined ? { charOffset } : {}),
      ...(lineOffset !== undefined ? { lineOffset } : {}),
      ...(context ? { context } : {}),
    };
  }
  return undefined;
}

export function restoreTabPositions(raw: unknown, allowedKeys: Iterable<string>): Record<string, TabReadingPosition> {
  const result: Record<string, TabReadingPosition> = Object.create(null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  const source = raw as Record<string, unknown>;
  for (const key of allowedKeys) {
    if (!Object.hasOwn(source, key)) continue;
    const position = sanitizeTabPosition(source[key]);
    if (position) result[key] = position;
  }
  return result;
}

export function remapTabPosition(position: TabReadingPosition, mapPath: (path: string) => string | null): TabReadingPosition {
  if (position.kind !== 'virtual' || !position.sourcePath) return position;
  const next = mapPath(position.sourcePath);
  if (next === position.sourcePath) return position;
  if (!next) {
    return {
      kind: 'virtual',
      stream: position.stream,
      ...(position.pdfZoom !== undefined ? { pdfZoom: position.pdfZoom } : {}),
    };
  }
  return { ...position, sourcePath: next };
}

export function tabPositionsEqual(a: TabReadingPosition | undefined, b: TabReadingPosition | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function resolveTextAnchor(docText: string, scrollAnchor: number, context?: TextContext): number {
  const clamped = Math.max(0, Math.min(docText.length, scrollAnchor));
  if (!context?.text) return clamped;
  const start = clamped - context.offset;
  if (start >= 0 && docText.slice(start, start + context.text.length) === context.text) return clamped;
  const at = docText.indexOf(context.text);
  if (at >= 0 && docText.indexOf(context.text, at + 1) < 0) {
    return Math.max(0, Math.min(docText.length, at + context.offset));
  }
  return clamped;
}

export function captureTextContext(doc: { length: number; sliceString(from: number, to: number): string }, pos: number): TextContext | undefined {
  if (!doc.length) return undefined;
  const clamped = Math.max(0, Math.min(doc.length, pos));
  const from = Math.max(0, clamped - 24);
  const to = Math.min(doc.length, clamped + 40);
  const text = doc.sliceString(from, to);
  return text ? { text, offset: clamped - from } : undefined;
}
