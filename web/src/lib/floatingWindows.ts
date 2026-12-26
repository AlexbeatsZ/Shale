import { isMacOS } from './platform';
import { restoreTabGrouping, type TabGrouping } from './tabGroups';
import { isWebViewerPath } from './workspaceContent';
import { parseWebViewerUrl } from '../../../desktop/src/webViewerAddress';

export interface FloatingBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FloatingWindow extends FloatingBounds, TabGrouping {
  id: string;
  path: string;
  title: string;
  webUrl?: string;
}

export interface FloatingViewport {
  width: number;
  height: number;
  top: number;
  bottom: number;
}

export interface FloatingAnchor {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const FLOAT_VIEW_PREFIX = 'float:';
export const MIN_FLOATING_WIDTH = 320;
export const MIN_FLOATING_HEIGHT = 260;
export const DEFAULT_FLOATING_WIDTH = 460;
export const DEFAULT_FLOATING_HEIGHT = 540;
export const FLOATING_MARGIN = 12;
export const FLOATING_CASCADE = 28;

export const floatingViewId = (id: string) => FLOAT_VIEW_PREFIX + id;
export const isFloatingViewId = (viewId: string) => viewId.startsWith(FLOAT_VIEW_PREFIX);
export const floatingIdFromView = (viewId: string) => viewId.slice(FLOAT_VIEW_PREFIX.length);

export const isFloatModifier = (event: { metaKey: boolean; ctrlKey: boolean }) =>
  isMacOS() ? event.metaKey : event.ctrlKey;

export function currentFloatingViewport(): FloatingViewport {
  const width = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const height = typeof window === 'undefined' ? 800 : window.innerHeight;
  const tabBar = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.tab-bar');
  const statusBar = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.status-bar');
  const top = tabBar ? Math.round(tabBar.getBoundingClientRect().bottom) : 32;
  const bottom = statusBar ? Math.round(statusBar.getBoundingClientRect().height) : 26;
  return { width, height, top, bottom };
}

export function clampFloatingBounds(bounds: FloatingBounds, viewport: FloatingViewport): FloatingBounds {
  const margin = viewport.width <= 640 ? 8 : FLOATING_MARGIN;
  const availW = Math.max(220, viewport.width - margin * 2);
  const availH = Math.max(200, viewport.height - viewport.top - viewport.bottom - margin * 2);
  const minW = Math.min(MIN_FLOATING_WIDTH, availW);
  const minH = Math.min(MIN_FLOATING_HEIGHT, availH);
  const width = Math.round(Math.max(minW, Math.min(availW, bounds.width)));
  const height = Math.round(Math.max(minH, Math.min(availH, bounds.height)));
  const minX = margin;
  const maxX = Math.max(minX, viewport.width - width - margin);
  const minY = viewport.top + margin;
  const maxY = Math.max(minY, viewport.height - viewport.bottom - height - margin);
  const x = Math.round(Math.max(minX, Math.min(maxX, bounds.x)));
  const y = Math.round(Math.max(minY, Math.min(maxY, bounds.y)));
  return { x, y, width, height };
}

export function placeNewFloatingWindow(
  existing: readonly FloatingWindow[],
  viewport: FloatingViewport,
  anchor?: FloatingAnchor,
  remembered?: FloatingBounds,
): FloatingBounds {
  const baseWidth = remembered?.width ?? Math.min(DEFAULT_FLOATING_WIDTH, Math.round(viewport.width * 0.44));
  const baseHeight = remembered?.height ?? Math.min(DEFAULT_FLOATING_HEIGHT, Math.round((viewport.height - viewport.top - viewport.bottom) * 0.78));

  let candidate: FloatingBounds;
  if (anchor) {
    if (anchor.width !== undefined && anchor.height !== undefined) {
      // Selection box: try placing beside it so the selected passage remains readable.
      const rightX = anchor.x + anchor.width + 20;
      const leftX = anchor.x - baseWidth - 20;
      const fitsRight = rightX + baseWidth + FLOATING_MARGIN <= viewport.width;
      const fitsLeft = leftX >= FLOATING_MARGIN;
      const x = fitsRight ? rightX : fitsLeft ? leftX : viewport.width - baseWidth - 24;
      const y = anchor.y - 24;
      candidate = { x, y, width: baseWidth, height: baseHeight };
    } else {
      // Pointer drop point: center header under the cursor.
      candidate = { x: anchor.x - baseWidth / 2, y: anchor.y - 18, width: baseWidth, height: baseHeight };
    }
  } else if (remembered) {
    candidate = { ...remembered };
  } else {
    candidate = {
      x: viewport.width - baseWidth - 28,
      y: viewport.top + 24,
      width: baseWidth,
      height: baseHeight,
    };
  }

  let placed = clampFloatingBounds(candidate, viewport);
  if (!anchor && !remembered) {
    for (let step = 0; step < 8; step++) {
      const collides = existing.some(win => Math.abs(win.x - placed.x) < 20 && Math.abs(win.y - placed.y) < 20);
      if (!collides) break;
      placed = clampFloatingBounds({
        ...placed,
        x: placed.x - FLOATING_CASCADE,
        y: placed.y + FLOATING_CASCADE,
      }, viewport);
    }
  }
  return placed;
}

export function resizeFloatingBounds(
  start: FloatingBounds,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  viewport: FloatingViewport,
): FloatingBounds {
  const margin = viewport.width <= 640 ? 8 : FLOATING_MARGIN;
  const minX = margin;
  const maxRight = viewport.width - margin;
  const minY = viewport.top + margin;
  const maxBottom = viewport.height - viewport.bottom - margin;
  const availW = Math.max(220, maxRight - minX);
  const availH = Math.max(200, maxBottom - minY);
  const minW = Math.min(MIN_FLOATING_WIDTH, availW);
  const minH = Math.min(MIN_FLOATING_HEIGHT, availH);

  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;

  if (edge.includes('e')) {
    right = Math.min(maxRight, Math.max(left + minW, right + dx));
  }
  if (edge.includes('w')) {
    left = Math.max(minX, Math.min(right - minW, left + dx));
  }
  if (edge.includes('s')) {
    bottom = Math.min(maxBottom, Math.max(top + minH, bottom + dy));
  }
  if (edge.includes('n')) {
    top = Math.max(minY, Math.min(bottom - minH, top + dy));
  }

  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
}

export function expandedFloatingBounds(viewport: FloatingViewport): FloatingBounds {
  const margin = viewport.width <= 640 ? 8 : 24;
  return clampFloatingBounds({
    x: margin,
    y: viewport.top + margin,
    width: Math.min(820, viewport.width - margin * 2),
    height: viewport.height - viewport.top - viewport.bottom - margin * 2,
  }, viewport);
}

export function restoreFloatingWindows(raw: unknown, allowWebViewer: boolean): FloatingWindow[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: FloatingWindow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Partial<FloatingWindow>;
    if (typeof entry.id !== 'string' || !/^[\w-]+$/.test(entry.id) || seen.has(entry.id)) continue;
    if (typeof entry.path !== 'string' || !entry.path) continue;
    if (isWebViewerPath(entry.path) && (!allowWebViewer || (entry.webUrl && !parseWebViewerUrl(entry.webUrl)))) continue;
    const x = typeof entry.x === 'number' && Number.isFinite(entry.x) ? Math.round(entry.x) : 80;
    const y = typeof entry.y === 'number' && Number.isFinite(entry.y) ? Math.round(entry.y) : 56;
    const width = typeof entry.width === 'number' && Number.isFinite(entry.width) ? Math.round(entry.width) : DEFAULT_FLOATING_WIDTH;
    const height = typeof entry.height === 'number' && Number.isFinite(entry.height) ? Math.round(entry.height) : DEFAULT_FLOATING_HEIGHT;
    seen.add(entry.id);
    result.push({
      id: entry.id,
      path: entry.path,
      title: typeof entry.title === 'string' && entry.title ? entry.title : entry.path.split('/').pop() ?? entry.path,
      x,
      y,
      width,
      height,
      ...(isWebViewerPath(entry.path) ? { webUrl: typeof entry.webUrl === 'string' ? entry.webUrl : '' } : {}),
      ...restoreTabGrouping(entry),
    });
  }
  return result;
}

// ---- Shared live drag coordination between FloatingLayer and WorkspaceTabs ----

export interface FloatingDockHover {
  windowId: string;
  title: string;
  beforeKey: string | null;
}

export interface TabFloatPreview {
  key: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface FloatingDragSnapshot {
  dockHover: FloatingDockHover | null;
  tabFloatPreview: TabFloatPreview | null;
}

let dragSnapshot: FloatingDragSnapshot = { dockHover: null, tabFloatPreview: null };
const dragListeners = new Set<() => void>();

function emitDrag() {
  dragListeners.forEach(listener => listener());
}

export function subscribeFloatingDrag(listener: () => void) {
  dragListeners.add(listener);
  return () => { dragListeners.delete(listener); };
}

export function getFloatingDragSnapshot(): FloatingDragSnapshot {
  return dragSnapshot;
}

export function setFloatingDockHover(next: FloatingDockHover | null) {
  const prev = dragSnapshot.dockHover;
  if (prev === next || (prev && next && prev.windowId === next.windowId && prev.beforeKey === next.beforeKey && prev.title === next.title)) {
    return;
  }
  dragSnapshot = { ...dragSnapshot, dockHover: next };
  emitDrag();
}

export function setTabFloatPreview(next: TabFloatPreview | null) {
  const prev = dragSnapshot.tabFloatPreview;
  if (prev === next || (prev && next && prev.key === next.key && prev.x === next.x && prev.y === next.y && prev.width === next.width && prev.height === next.height)) {
    return;
  }
  dragSnapshot = { ...dragSnapshot, tabFloatPreview: next };
  emitDrag();
}
