import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
// Keep the Electron main bundle independent of editor and parser dependencies.
import { SourceDocument, type SourceChange } from '../../packages/markdown-core/dist/source.js';
import { z } from 'zod/v4';
import { blockLine, boardReader, cell, inkLine, isBoard, moved, snap, type BoardItem } from '../../web/src/lib/board';
import type { Context } from './agentTools';

const coordinate = z.number().refine(n => Number.isSafeInteger(Math.round(n * cell * 16)), '坐标超出笔迹精度');
const identifier = z.string().regex(/^[a-f0-9-]+$/).max(128);
export const boardEditSchema = z.strictObject({
  path: z.string().min(1).max(1024),
  action: z.enum(['state', 'insert', 'update', 'move', 'draw', 'erase']),
  base_revision: z.string().min(1).max(128).optional(),
  offset: z.int().nonnegative().optional(), limit: z.int().min(1).max(100).optional(),
  id: identifier.optional(), ids: z.array(identifier).min(1).optional(),
  x: coordinate.optional(), y: coordinate.optional(), width: z.number().min(5).optional(),
  markdown: z.string().min(1).optional(),
  shape: z.enum(['stroke', 'line', 'arrow', 'rectangle', 'ellipse', 'circle']).optional(),
  points: z.array(z.array(coordinate).length(2)).min(1).optional(),
  color: z.enum(['red', 'default']).optional(),
});
type Input = z.infer<typeof boardEditSchema>;

export const boardEditDescription = [
  '直接编辑当前仓库已有的白板 .board 或 .md，path 用完整仓库相对路径。先 state 读取 revision 和对象（用 next 作 offset 翻页）。写入必传 base_revision，成功后用新 revision。',
  '坐标单位为格，右下为正，1 格 = 16 世界单位。文本和图形自动吸附。insert 传左上角 x,y 和 markdown，width 默认 24 格、最小 5 格。update 传 id 和完整 markdown，可改 width。move 传 id 和目标左上角 x,y。',
  'draw 传 shape 和 points=[[x,y],...]。line/arrow 用起点和终点，rectangle/ellipse 用外框对角，circle 用圆心和圆周一点，stroke 为自由笔迹（可用小数格）。color 可选 red 或 default。例：红箭头用 shape="arrow",points=[[0,2],[6,2]],color="red"。erase 只擦除 ids 数组指定的整笔或图形，不擦文本。',
].join('');

const fields = {
  state: ['offset', 'limit'], insert: ['x', 'y', 'width', 'markdown'], update: ['id', 'markdown', 'width'],
  move: ['id', 'x', 'y'], draw: ['shape', 'points', 'color'], erase: ['ids'],
};
function validate(input: Input) {
  const allowed = ['path', 'action', ...fields[input.action]];
  if (input.action !== 'state') allowed.push('base_revision');
  if (Object.keys(input).some(key => !allowed.includes(key))) throw Error('请仅指定 ' + allowed.join('、'));
  if (input.markdown !== undefined && (input.markdown.includes('\0') || /^<!-- (block|ink|end) /m.test(input.markdown)))
    throw Error('Markdown 中不能包含白板控制标记或空字符。');
}

function describe(item: BoardItem) {
  const position = { id: item.id, kind: item.kind, x: item.x / cell, y: item.y / cell };
  return item.kind === 'text'
    ? { ...position, width: item.width / cell, preview: item.source.slice(0, 200), truncated: item.source.length > 200 }
    : { ...position, right: item.right / cell, bottom: item.bottom / cell, color: item.color ?? 'default', straight: item.straight };
}

// Keep a preset in one stroke so moving or erasing its ID also moves or removes the arrowhead.
// Repeat vertices to keep the renderer's three-sample smoothing from rounding sharp corners.
function draw(id: string, { shape, points, color }: Input) {
  if (!shape || !points || (shape !== 'stroke' && points.length !== 2)) throw Error('请指定 shape 和 points，预设图形需要两个点。');
  const xy = points.map(([x, y]) => shape === 'stroke' ? [x, y] : [Math.round(x), Math.round(y)]);
  let samples = xy;
  if (shape !== 'stroke') {
    const [[x, y], [u, v]] = xy, dx = u - x, dy = v - y, length = Math.hypot(dx, dy);
    if (!length || (['rectangle', 'ellipse'].includes(shape) && (!dx || !dy))) throw Error('吸附网格后图形尺寸为零，请调整端点。');
    if (shape === 'arrow') {
      const scale = Math.min(2, length * 0.35) / length;
      const wing = (s: number) => [u - (dx + s * dy * 0.55) * scale, v - (dy - s * dx * 0.55) * scale];
      samples = [xy[0], xy[1], wing(1), xy[1], wing(-1)].flatMap(p => [p, p]);
    } else if (shape === 'rectangle') {
      samples = [xy[0], [u, y], xy[1], [x, v], xy[0]].flatMap(p => [p, p]);
    } else if (shape === 'ellipse' || shape === 'circle') {
      const circle = shape === 'circle', cx = circle ? x : x + dx / 2, cy = circle ? y : y + dy / 2;
      const rx = circle ? Math.round(length) : dx / 2, ry = circle ? rx : dy / 2;
      samples = Array.from({ length: 97 }, (_, i) => {
        const a = i * Math.PI / 48;
        return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
      });
    }
  }
  return inkLine(id, samples.map(([x, y], i) => ({ x: x * cell, y: y * cell, time: i * 10, pressure: 1 })),
    shape === 'line', color === 'red' ? color : undefined);
}

function change(doc: SourceDocument, items: BoardItem[], input: Input, patch: SourceChange[]) {
  const { action, x, y, markdown, width } = input;
  if (action === 'erase') {
    const ids = new Set(input.ids);
    const targets = items.filter(item => item.kind === 'ink' && ids.has(item.id));
    if (!ids.size || targets.length !== ids.size) throw Error('ids 必须全部为当前白板的笔迹编号。');
    patch.push(...targets.map(({ from, to }) => ({ from, to, insert: '' })));
    return;
  }
  if (action === 'insert' || action === 'move') {
    if (x === undefined || y === undefined) throw Error('请指定 x 和 y 格坐标。');
  }
  if (action === 'insert' || action === 'update') {
    if (markdown === undefined) throw Error('请指定 markdown。');
  }
  if (action === 'insert' || action === 'draw') {
    const id = randomUUID(), end = doc.text.length;
    const line = action === 'draw' ? draw(id, input) : blockLine(id, snap(x! * cell), snap(y! * cell), snap((width ?? 24) * cell), markdown!);
    patch.push({ from: end, to: end, insert: (doc.text.endsWith('\n') ? '' : '\n') + line });
    return id;
  }
  const target = items.find(item => item.id === input.id);
  if (!target) throw Error('请指定当前白板的对象 id。');
  const { from, to, id } = target;
  if (target.kind === 'ink') {
    if (action !== 'move') throw Error('update 只支持文本块。');
    patch.push({ from, to, insert: moved(target, snap(x! * cell - target.x), snap(y! * cell - target.y)) });
  } else {
    const left = action === 'move' ? snap(x! * cell) : target.x, top = action === 'move' ? snap(y! * cell) : target.y;
    const header = blockLine(id, left, top, width === undefined ? target.width : snap(width * cell), '').split('\n')[0];
    const changes = [{ from, to: target.start - 1, insert: header }];
    if (markdown !== undefined) changes.push({ from: target.start, to: target.start + target.source.length, insert: markdown });
    patch.push(...changes);
  }
  return id;
}

export async function editBoard(ctx: Context, input: Input, authorize: (detail: string) => Promise<void>) {
  validate(input);
  const { operationsUrl, vaultId, signal } = ctx;
  if (!vaultId || !operationsUrl || !/^http:\/\/127\.0\.0\.1:\d+\/api\/operations\/call$/.test(operationsUrl))
    throw Error('白板编辑需要当前仓库的本地服务。');
  const file = input.path.replaceAll('\\', '/');
  if (!/\.(?:md|board)$/i.test(file) || file.split('/').some(part => !part || part.startsWith('.') || /[\x00-\x1f:*?"<>|]|[. ]$/.test(part)))
    throw Error('请使用当前仓库中可见白板的相对路径。');
  const absolute = path.join(ctx.root, file);
  if (await fs.realpath(absolute) !== absolute || (await fs.stat(absolute)).nlink !== 1)
    throw Error('请使用白板的原始路径，不支持链接。');
  async function request(url: URL, method: string, body?: object) {
    await ctx.check?.();
    signal.throwIfAborted();
    const response = await fetch(url, { method, signal, redirect: 'error',
      headers: { 'Content-Type': 'application/vnd.shale.board+json', 'X-Vault-Identity': vaultId! }, body: JSON.stringify(body) });
    const data = await response.json() as { error?: string; path?: string; vault?: string; content?: string; revision?: string; ok?: boolean };
    if (!response.ok) throw Error(data.error || '白板请求失败，请重新读取状态。');
    return data;
  }
  const url = new URL('/api/files/content', operationsUrl);
  url.searchParams.set('path', file);
  url.searchParams.set('board', '1');
  const disk = await request(url, 'GET');
  if (disk.vault !== vaultId || disk.path !== file || !disk.revision || typeof disk.content !== 'string')
    throw Error('白板路径或仓库已更改。');
  const { revision } = disk;
  const doc = new SourceDocument(disk.content);
  if (!isBoard(doc.text)) throw Error('目标不是 Shale 白板。');
  const parse = boardReader(), items = parse(doc.text);
  const { action, offset = 0, limit = 30 } = input;
  if (action !== 'state' && input.base_revision !== revision) throw Error('请重新读取 state 并使用最新 revision 作为 base_revision。');
  const boardChanges: SourceChange[] = [];
  const id = action === 'state' ? undefined : change(doc, items, input, boardChanges);
  if (boardChanges.length) doc.apply(boardChanges);
  const object = id && parse(doc.text).find(item => item.id === id);
  if (id && !object) throw Error('白板对象格式无效，未写入。');
  if (action !== 'state') await authorize('编辑白板 ' + file + '\n' + JSON.stringify(input, null, 2));

  if (action === 'state') {
    const page = items.slice(offset, offset + limit);
    return { path: file, revision, cell, total: items.length, objects: page.map(describe),
      next: offset + page.length < items.length ? offset + page.length : null };
  }
  const saved = await request(new URL('/api/files/content', operationsUrl), 'PUT', { path: file, boardChanges, baseRevision: revision });
  if (!saved.ok || saved.path !== file || !saved.revision) throw Error('未确认白板保存结果，请重新读取 state。');
  return { path: file, revision: saved.revision, action, object: object ? describe(object) : undefined, erased: input.ids };
}
