import { WebContentsView } from 'electron';
import { cell, type Stroke } from '../../web/src/lib/board';
import { drawInk } from '../../web/src/lib/boardInk';
import type { BoardText, Bounds } from './agentBoard';
import type { DocumentRequest } from './agentVisual';

// Record the shared ink painter's numeric canvas operations. This preserves
// pressure, taper, straight lines and dots without importing the editor.
function recordInk(stroke: Stroke, ops: number[]) {
  const pen = {
    beginPath() { ops.push(0, stroke.color === 'red' ? 1 : stroke.color === 'blue' ? 2 : 0); },
    moveTo(x: number, y: number) { ops.push(1, x, y); },
    arc(x: number, y: number, r: number, from: number, to: number) { ops.push(2, x, y, r, from, to); },
    lineTo(x: number, y: number) { ops.push(5, x, y); },
    closePath() { ops.push(3); },
    fill() { ops.push(4); },
  };
  drawInk(pen as CanvasRenderingContext2D, stroke.points, stroke.straight, stroke.brush, stroke.outline);
}

// Serialized into a fresh sandboxed, detached view. Only this function runs
// there. Note text is passed as data to fillText, never parsed as HTML.
function paint(cell: number, batch: { ops: number[]; blocks?: BoardText[]; start?: Bounds & { scale: number } }) {
  const canvas = document.querySelector('canvas')!;
  const ctx = canvas.getContext('2d')!;
  if (batch.start) {
    const { width, height, scale, x, y } = batch.start;
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
    if (cell * scale >= 6) {
      ctx.fillStyle = '#ededed';
      for (let i = 0; i <= width / (cell * scale) + 1; i++)
        ctx.fillRect((Math.floor(x / cell) + i) * cell, y, 1 / scale, height / scale);
      for (let i = 0; i <= height / (cell * scale) + 1; i++)
        ctx.fillRect(x, (Math.floor(y / cell) + i) * cell, width / scale, 1 / scale);
    }
    ctx.fillStyle = '#202124';
    ctx.font = cell + 'px monospace';
    ctx.textBaseline = 'middle';
  }
  const { ops } = batch;
  for (let i = 0; i < ops.length;) {
    switch (ops[i++]) {
      case 0: ctx.fillStyle = ['#202124', '#df3846', '#185abd'][ops[i++]]; ctx.beginPath(); break;
      case 1: ctx.moveTo(ops[i++], ops[i++]); break;
      case 2: ctx.arc(ops[i++], ops[i++], ops[i++], ops[i++], ops[i++]); break;
      case 3: ctx.closePath(); break;
      case 4: ctx.fill(); break;
      case 5: ctx.lineTo(ops[i++], ops[i++]); break;
    }
  }
  if (batch.blocks) {
    ctx.fillStyle = '#202124';
    for (const { lines, x, y, width } of batch.blocks) {
      for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], x, y + (2 * i + 1) * cell, width);
    }
    return canvas.toDataURL('image/jpeg', 0.85);
  }
}

export async function renderBoard(bounds: Bounds, strokes: Stroke[], blocks: BoardText[],
  input: Pick<DocumentRequest, 'rect' | 'width'>, signal: AbortSignal) {
  signal.throwIfAborted();
  const [u, v, w, h] = input.rect ?? [0, 0, 1, 1];
  const x = bounds.x + u * bounds.width, y = bounds.y + v * bounds.height;
  const dx = w * bounds.width, dy = h * bounds.height;
  const scale = Math.min((input.width ?? 1200) / dx, 2400 / dy);
  if (!Number.isFinite(scale) || scale > 1e6) throw Error('白板区域过小，请扩大 rect。');
  const width = Math.max(1, Math.round(dx * scale)), height = Math.max(1, Math.round(dy * scale));
  const view = new WebContentsView({ webPreferences: {
    sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'shale-board-preview',
  } });
  const contents = view.webContents;
  const close = () => { if (!contents.isDestroyed()) contents.close(); };
  signal.addEventListener('abort', close, { once: true });
  const timeout = setTimeout(close, 30000);
  try {
    const html = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><canvas></canvas>';
    await contents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const send = (batch: Parameters<typeof paint>[1]) => {
      signal.throwIfAborted();
      const code = '(' + paint.toString() + ')(' + cell + ',' + JSON.stringify(batch) + ')';
      return contents.executeJavaScriptInIsolatedWorld(1, [{ code }]);
    };
    const ops: number[] = [];
    await send({ start: { x, y, width, height, scale }, ops });
    for (const stroke of strokes) {
      if (stroke.right < x - 2 || stroke.bottom < y - 2 || stroke.x > x + dx + 2 || stroke.y > y + dy + 2) continue;
      recordInk(stroke, ops);
      if (ops.length >= 64000) {
        await send({ ops });
        ops.length = 0;
      }
    }
    const visible = blocks.filter(b => b.x + b.width >= x && b.x <= x + dx && b.y <= y + dy && b.y + b.lines.length * cell * 2 >= y)
      .map(({ x, y, width, lines }) => ({ x, y, width, lines }));
    const image: unknown = await send({ ops, blocks: visible });
    if (typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,/9j/')) throw Error('白板图片生成失败。');
    return { width, height, image };
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', close);
    close();
  }
}
