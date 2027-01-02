import { boardReader, cell, isBoard, type Block, type Stroke } from '../../web/src/lib/board';
import type { DocumentRequest } from './agentVisual';
import { renderBoard } from './agentBoardRender';

export type BoardText = Pick<Block, 'x' | 'y' | 'width'> & { lines: string[] };
export type Bounds = { x: number; y: number; width: number; height: number };

// The preview shows literal Markdown in a fixed grid, including links and HTML.
// Keep layout independent of the display so info/search and render agree on rect.
function wrap(block: Block) {
  const lines: string[] = [];
  for (const paragraph of block.source.split('\n')) {
    let line = '', width = 0;
    for (const ch of paragraph.replaceAll('\t', '    ')) {
      const advance = ch.codePointAt(0)! < 128 ? cell / 2 : cell;
      if (width + advance > block.width) {
        lines.push(line);
        line = '';
        width = 0;
      }
      line += ch;
      width += advance;
    }
    lines.push(line);
  }
  return lines;
}

export async function viewBoard(raw: string, input: DocumentRequest, signal: AbortSignal) {
  const source = raw.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
  if (!isBoard(source)) throw Error('不是 Shale 白板，请用 read_file 读取普通 Markdown。');
  if ((input.start_page ?? 1) !== 1 || input.pages?.some(page => page !== 1) || (input.pages?.length ?? 0) > 1)
    throw Error('整张白板只有第 1 页，请使用 pages: [1]。');

  const strokes: Stroke[] = [], blocks: (Block & BoardText)[] = [];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const item of boardReader()(source)) {
    if (item.kind === 'ink') {
      if (!item.points.length) throw Error('白板笔迹缺少采样点。');
      strokes.push(item);
    } else {
      const lines = wrap(item);
      blocks.push({ ...item, lines });
      bottom = Math.max(bottom, item.y + lines.length * 2 * cell);
    }
    left = Math.min(left, item.x);
    top = Math.min(top, item.y);
    right = Math.max(right, item.right);
    bottom = Math.max(bottom, item.bottom);
  }
  const bounds = left === Infinity ? { x: 0, y: 0, width: 40 * cell, height: 24 * cell }
    : { x: left - cell, y: top - cell, width: right - left + 2 * cell, height: bottom - top + 2 * cell };
  const base = { path: input.path, format: 'shale-board', page_count: 1, text_source: 'markdown', ocr: false,
    text_blocks: blocks.length, strokes: strokes.length, units: 'grid', cell_size: cell,
    bounds: { x: bounds.x / cell, y: bounds.y / cell, width: bounds.width / cell, height: bounds.height / cell } };
  const output = (value: object, images?: string[]) => ({ text: JSON.stringify({ ...base, ...value }), images });
  const position = (block: Block & BoardText) => ({
    id: block.id, x: block.x / cell, y: block.y / cell, width: block.width / cell,
    rect: [(block.x - bounds.x) / bounds.width, (block.y - bounds.y) / bounds.height,
      block.width / bounds.width, block.lines.length * 2 * cell / bounds.height],
  });
  blocks.sort((a, b) => a.y - b.y || a.x - b.x);
  if (input.action === 'info') {
    const outline = blocks.slice(0, 100).map(block => ({
      page: 1, title: block.source.slice(0, 100).split('\n')[0], ...position(block),
    }));
    return output({ pages: [{ page: 1, width: base.bounds.width, height: base.bounds.height }],
      outline, outline_truncated: blocks.length > outline.length, next_page: null });
  }
  if (input.action === 'read') {
    const limit = input.max_chars_per_page ?? 6000;
    let text = '', total = 0;
    const locations = [];
    for (const block of blocks) {
      if (total) {
        if (total < limit) text += '\n\n'.slice(0, limit - total);
        total += 2;
      }
      if (total < limit) {
        if (locations.length < 100) locations.push({ ...position(block), offset: total });
        text += block.source.slice(0, limit - total);
      }
      total += block.source.length;
    }
    return output({ pages: [{ page: 1, text, total_chars: total, truncated: total > limit, blocks: locations }] });
  }
  if (input.action === 'search') {
    const query = input.query;
    if (!query) throw Error('搜索白板时请提供 query。');
    const normalize = (s: string) => input.case_sensitive ? s : s.toLowerCase();
    const needle = normalize(query), excerpts: string[] = [], locations = [];
    let count = 0;
    for (const block of blocks) {
      const haystack = normalize(block.source);
      let cursor = 0, hits = 0;
      while ((cursor = haystack.indexOf(needle, cursor)) !== -1) {
        if (excerpts.length < 3) excerpts.push(block.source.slice(Math.max(0, cursor - 80), cursor + needle.length + 120));
        hits++;
        cursor += needle.length;
      }
      if (hits && locations.length < 100) locations.push({ ...position(block), count: hits });
      count += hits;
    }
    return output({ query, matches: count ? [{ page: 1, count, excerpts, blocks: locations }] : [],
      scanned_from: 1, scanned_to: 1, next_page: null });
  }
  if (input.action !== 'render') throw Error('仅 PDF 支持图片对象。');
  const { width, height, image } = await renderBoard(bounds, strokes, blocks, input, signal);
  signal.throwIfAborted();
  return output({ pages: [{ page: 1, rect: input.rect, width, height, mime_type: 'image/jpeg' }] }, [image]);
}
