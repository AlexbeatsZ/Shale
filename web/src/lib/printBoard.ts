import { visitOutline } from './boardOutline';
import { mountMarkdownFragment } from '../components/MarkdownFragment';
import { boardReader, cell, type Block, type BoardItem } from './board';
import { forEachInkSegment, inkColorFor, isDarkCssColor } from './boardInk';
import { nonExecutingContext, type RenderContext } from './renderContext';
import type { RenderLifetime } from './shale/renderLifetime';
import '../styles/whiteboard.css';

const svgNS = 'http://www.w3.org/2000/svg';
const round = (n: number) => Math.round(n * 100) / 100;

export function mountPrintBoard(host: HTMLElement, source: string, context: RenderContext, lifetime: RenderLifetime) {
  const items = boardReader()(source);
  const blocks = items.filter((item): item is Block => item.kind === 'text');
  const doc = host.ownerDocument;
  const content = doc.createElement('div');
  content.className = 'board-content';
  host.classList.add('whiteboard', 'print-board');
  host.append(content);
  // Measure at the origin. Distant and negative coordinates would otherwise
  // leave virtualized lines outside the editor's measurement viewport.
  for (const block of blocks) {
    const el = doc.createElement('div');
    el.className = 'board-block';
    el.style.width = Math.max(cell * 5, block.width) + 'px';
    content.append(el);
    lifetime.register(mountMarkdownFragment(el, block.source, {
      id: block.id, context: nonExecutingContext(context),
    }));
  }
  return (frozen: HTMLElement) => layoutBoard(frozen, items);
}

function segmentPath(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): string {
  const maxR = Math.max(r0, r1);
  if (maxR <= 1e-4) return '';
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d <= Math.abs(r0 - r1) + 1e-5) {
    const cx = r0 >= r1 ? x0 : x1, cy = r0 >= r1 ? y0 : y1;
    return `M${round(cx - maxR)} ${round(cy)}A${round(maxR)} ${round(maxR)} 0 1 0 ${round(cx + maxR)} ${round(cy)}A${round(maxR)} ${round(maxR)} 0 1 0 ${round(cx - maxR)} ${round(cy)}Z`;
  }
  const base = Math.atan2(dy, dx);
  const cos = Math.max(-1, Math.min(1, (r0 - r1) / d));
  const offset = Math.acos(cos);
  const a1 = base + offset, a2 = base - offset;
  const p0x = x0 + Math.cos(a1) * r0, p0y = y0 + Math.sin(a1) * r0;
  const p1x = x0 + Math.cos(a2) * r0, p1y = y0 + Math.sin(a2) * r0;
  const q1x = x1 + Math.cos(a2) * r1, q1y = y1 + Math.sin(a2) * r1;
  const q0x = x1 + Math.cos(a1) * r1, q0y = y1 + Math.sin(a1) * r1;
  const large0 = offset <= Math.PI / 2 ? 1 : 0;
  const large1 = offset >= Math.PI / 2 ? 1 : 0;
  return `M${round(p0x)} ${round(p0y)}A${round(r0)} ${round(r0)} 0 ${large0} 1 ${round(p1x)} ${round(p1y)}L${round(q1x)} ${round(q1y)}A${round(r1)} ${round(r1)} 0 ${large1} 1 ${round(q0x)} ${round(q0y)}Z`;
}

function layoutBoard(host: HTMLElement, items: BoardItem[]) {
  const doc = host.ownerDocument;
  const dark = isDarkCssColor(getComputedStyle(host).backgroundColor);
  const svg = doc.createElementNS(svgNS, 'svg');
  const blocks = [...host.querySelectorAll<HTMLElement>('.board-content > .board-block')];
  let index = 0, left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  function include(x: number, y: number, endX: number, endY: number) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, endX);
    bottom = Math.max(bottom, endY);
  }
  for (const item of items) {
    if (item.kind === 'text') {
      const block = blocks[index++];
      include(item.x, item.y, item.x + block.scrollWidth, item.y + block.scrollHeight);
      continue;
    }
    const path = doc.createElementNS(svgNS, 'path');
    let d = '';
    if (item.outline) visitOutline(item.outline, item.points[0], (x, y, first, last) => {
      include(x, y, x, y);
      d += (first ? 'M' : 'L') + round(x) + ' ' + round(y) + (last ? 'Z' : '');
    });
    else forEachInkSegment(item.points, item.straight, item.brush, (x, y, u, v, r0, r1) => {
      const endR = r1 ?? r0;
      const r = Math.max(r0, endR);
      include(Math.min(x, u) - r, Math.min(y, v) - r, Math.max(x, u) + r, Math.max(y, v) + r);
      d += segmentPath(x, y, r0, u, v, endR);
    });
    path.setAttribute('d', d);
    path.setAttribute('fill', item.color ? inkColorFor(item.color, dark) : 'currentColor');
    svg.append(path);
  }

  if (left === Infinity) include(0, 0, 32 * cell, 24 * cell);
  const start = (n: number) => (Math.floor(n / cell) - 2) * cell;
  const end = (n: number) => (Math.ceil(n / cell) + 2) * cell;
  left = start(left);
  top = start(top);
  const width = end(right) - left, height = end(bottom) - top;
  host.style.width = width + 'px';
  host.style.height = height + 'px';
  host.style.backgroundSize = cell + 'px ' + cell + 'px';
  index = 0;
  for (const item of items) {
    if (item.kind !== 'text') continue;
    const block = blocks[index++];
    block.style.left = item.x - left + 'px';
    block.style.top = item.y - top + 'px';
  }
  svg.setAttribute('viewBox', [left, top, width, height].join(' '));
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.position = 'absolute';
  svg.style.inset = '0';
  host.append(svg);
  return { width, height };
}
