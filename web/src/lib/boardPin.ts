import type { Pin } from './agentPins';
import type { BoardItem } from './board';

/** A whole-board reference points at the saved board. Including encoded
 * outlines here would copy megabytes into every subsequent model request. */
export function boardPagePin(path: string, version: number): Pin {
  const title = path.split('/').at(-1)!.replace(/\.(?:board|md|markdown)$/i, '');
  return {
    path, version, kind: 'board', selection: false, label: '白板：' + title,
    text: '白板引用：' + JSON.stringify(path) +
      '\n请用 view_document 查看这份白板的已保存内容。手写笔迹请用 render，pages=[1]，需要时用 rect 放大局部。文本块可用 read 或 search。'
  };
}

/**
 * Create an Agent pin containing only the currently selected board objects.
 * The board path remains available to the Agent's board tools, while this
 * payload gives the model the exact selected text and ink geometry without
 * attaching the whole board or creating an extra vault file.
 */
export function boardPin(path: string, version: number, items: BoardItem[]): Pin {
  const objects = items.map(item => item.kind === 'text'
    ? { id: item.id, kind: item.kind, x: item.x, y: item.y, width: item.width, markdown: item.source }
    : {
      id: item.id,
      kind: item.kind,
      x: item.x,
      y: item.y,
      right: item.right,
      bottom: item.bottom,
      straight: item.straight,
      ...(item.brush ? { brush: item.brush } : {}),
      ...(item.color ? { color: item.color } : {}),
      points: item.points.map(point => ({
        x: point.x,
        y: point.y,
        pressure: point.pressure,
        time: point.time,
      })),
    });
  const payload = {
    schema: 'shale-board-selection-v1',
    file: path,
    version,
    grid: 16,
    objects,
  };
  const text = [
    '白板选区引用。下面的 JSON 只包含用户选中的对象。',
    '需要完整上下文时，请使用 view_document 读取 file，需要修改时请使用 edit_board，并保留未选中的对象。',
    JSON.stringify(payload),
  ].join('\n');
  return {
    path,
    label: '白板选区（' + items.length + ' 个对象）',
    text,
    selection: true,
    version,
    kind: 'board',
  };
}

// Active whiteboard selection pin registry so AgentPage's pin candidate reflects
// the selected whiteboard objects live without a separate pin button on the canvas.
const activeSelections = new Map<string, Pin>();
const selectionListeners = new Set<() => void>();

export function setBoardSelectionPin(path: string, pin: Pin | undefined) {
  const previous = activeSelections.get(path);
  if (pin) activeSelections.set(path, pin);
  else activeSelections.delete(path);
  if (previous !== pin) selectionListeners.forEach(listener => listener());
}

export function getBoardSelectionPin(path: string, version?: number): Pin | undefined {
  const pin = activeSelections.get(path);
  if (!pin) return undefined;
  if (version !== undefined && pin.version !== version) return undefined;
  return pin;
}

export function subscribeBoardSelectionPin(listener: () => void): () => void {
  selectionListeners.add(listener);
  return () => { selectionListeners.delete(listener); };
}
