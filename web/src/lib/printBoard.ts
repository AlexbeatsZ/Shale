import { visitOutline } from './boardOutline';
import { mountMarkdownFragment } from '../components/MarkdownFragment';
import { boardReader, cell, type Block, type BoardItem } from './board';
import { forEachInkSegment, inkColors } from './boardInk';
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

function layoutBoard(host: HTMLElement, items: BoardItem[]) {
  const doc = host.ownerDocument;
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
    // A filled capsule per segment, just like drawInk. Keep the whole stroke
    // in a single path, including dots, so zooming the PDF stays sharp.
    const path = doc.createElementNS(svgNS, 'path');
    let d = '';
    if (item.outline) visitOutline(item.outline,item.points[0],(x,y,first,last) => {
      include(x,y,x,y);
      d += (first ? 'M' : 'L') + round(x) + ' ' + round(y) + (last ? 'Z' : '');
    });
    else forEachInkSegment(item.points, item.straight, item.brush, (x, y, u, v, radius) => {
      include(Math.min(x, u) - radius, Math.min(y, v) - radius, Math.max(x, u) + radius, Math.max(y, v) + radius);
      const normal = Math.atan2(v - y, u - x) + Math.PI / 2;
      const dx = Math.cos(normal) * radius, dy = Math.sin(normal) * radius;
      const arc = 'A' + round(radius) + ' ' + round(radius) + ' 0 0 1 ';
      d += 'M' + round(x + dx) + ' ' + round(y + dy) + arc + round(x - dx) + ' ' + round(y - dy)
        + 'L' + round(u - dx) + ' ' + round(v - dy) + arc + round(u + dx) + ' ' + round(v + dy) + 'Z';
    });
    path.setAttribute('d', d);
    path.setAttribute('fill', item.color ? inkColors[item.color] : 'currentColor');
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
