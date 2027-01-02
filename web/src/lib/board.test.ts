import { describe, it, expect } from 'vitest';
import { DocumentSession } from '@shale/markdown-core';
import { boardReader, boardHeader, enclosesInk, inkLine, blockLine, editBlock, moved, scaled, isBoard, pointerAction } from './board';
const pts = (...xy: number[][]) => xy.map(([x, y], time) => ({ x, y, pressure: 1, time }));

describe('board', () => {
  it('keeps pen tools independent of direct mouse/touch actions and blocks right-click in reading mode', () => {
    for (const tool of ['pencil', 'eraser', 'hand', 'lasso', 'type'] as const) {
      expect(pointerAction('mouse', 0, 1, tool, false, false)).toBe('direct');
      expect(pointerAction('touch', 0, 1, tool, false, false)).toBe('direct');
      expect(pointerAction('pen', 0, 1, tool, false, false)).toBe(tool);
      expect(pointerAction('mouse', 2, 2, tool, false, false)).toBe('lasso');
      expect(pointerAction('mouse', 1, 4, tool, false, false)).toBe('hand');
      expect(pointerAction('pen', 5, 32, tool, false, false)).toBe('eraser');
    }
    for (const pointer of ['touch', 'mouse', 'pen']) {
      expect(pointerAction(pointer, 0, 1, 'space', false, false)).toBe('space');
      expect(pointerAction(pointer, 0, 1, 'pencil', true, false)).toBe('hand');
      expect(pointerAction(pointer, 2, 2, 'pencil', true, false)).toBe('none');
    }
  });

  it('lassos the entire stroke without requiring the corners of its bounding box', () => {
    const ring = pts([-1, 0], [0, -1], [11, 10], [10, 11]);
    expect(enclosesInk(pts([0, 0], [5, 5], [10, 10]), ring)).toBe(true);
    expect(enclosesInk(pts([0, 0], [5, 5], [12, 12]), ring)).toBe(false);
    expect(enclosesInk(pts([0, 0]), ring)).toBe(true);
    expect(enclosesInk(pts([0, 10]), ring)).toBe(false);
  });

  it('rejects a line that crosses a notch even if both tips are inside', () => {
    const ring = pts([0, 0], [10, 0], [10, 10], [6, 10], [6, 4], [4, 4], [4, 10], [0, 10]);
    expect(enclosesInk(pts([2, 7], [8, 7]), ring)).toBe(false);
    expect(enclosesInk(pts([2, 2], [8, 2]), ring)).toBe(true);
    expect(enclosesInk(pts([0, 0], [10, 0]), ring)).toBe(true);
  });

  it('keeps a red annotation red after moving and reopening the board', () => {
    const points = pts([0, 0], [16, 16]);
    const line = inkLine('12', points, true, 'red');
    expect(line).toContain('<!-- ink 12 1 red ');
    const [stroke] = boardReader()(boardHeader + line);
    expect(stroke).toMatchObject({ color: 'red', points, straight: true });
    expect(boardReader()(boardHeader + moved(stroke, 16, 0))[0]).toMatchObject({ color: 'red', x: 16 });
  });

  it('keeps markdown and compressed ink independent across smooth moves, scaling and undo', () => {
    const ink = pts([-32, -1.125], [1, 4], [82, 144]);
    const raw = boardHeader + blockLine('a', -31, 19, 200, '[[note]]') + inkLine('b', ink, false);
    const doc = new DocumentSession('x.md', raw, undefined, async () => ({}));
    const parse = boardReader();
    const [block, stroke] = parse(raw);
    expect(isBoard(raw)).toBe(true);
    expect(isBoard('\uFEFF' + raw.replaceAll('\n', '\r\n'))).toBe(true);
    expect(isBoard('---\nother: true\n---\nshale-board: 1\n')).toBe(false);
    expect(isBoard('ordinary note')).toBe(false);
    expect(block).toMatchObject({ x: -31, y: 19, width: 200 });
    expect(stroke).toMatchObject({ points: ink });
    if (block.kind !== 'text') throw Error();
    editBlock(doc, block, [{ from: 0, to: 0, insert: '# 标题\n' }], doc.snapshot.version, 'edit');
    const [next, other] = parse(doc.snapshot.text);
    expect(other).toMatchObject({ points: ink });
    expect(next).toMatchObject({ source: '# 标题\n[[note]]' });
    doc.edit(doc.snapshot.version, [next, other].map(i => ({ from: i.from, to: i.to, insert: moved(i, 7, 11) })));
    expect(parse(doc.snapshot.text).map(i => i.x)).toEqual([-24, -25]);
    // Scaling scales ink geometry and resizes text box width/position only.
    const [scaledBlock, scaledStroke] = parse(
      boardHeader + scaled(next, 0, 0, 1.5, 2) + scaled(other, 0, 0, 1.5, 2),
    );
    expect(scaledBlock).toMatchObject({ kind: 'text', x: -46, y: 38, width: 300, source: '# 标题\n[[note]]' });
    expect(scaledStroke.kind === 'ink' && scaledStroke.points[0]).toMatchObject({ x: -48, y: -2.25 });
    doc.undo(); doc.undo(); expect(doc.snapshot.text).toBe(raw);
  });
});

it('retains the brush snapshot across moving and reopening, independent of the active pen', () => {
  const brush = { preset: 'notein' as const, width: 7, pressure: 78, flow: 20, stability: 0 };
  const ink = inkLine('abcd', pts([1, 2], [4, 5]), false, 'blue', brush);
  const [item] = boardReader()(boardHeader + ink);
  expect(item).toMatchObject({ brush, color: 'blue' });
  const shifted = moved(item, 0, 32);
  expect(boardReader()(boardHeader + shifted)[0]).toMatchObject({ brush, color: 'blue', y: 34 });
  expect(() => boardReader()(boardHeader + ink.replace('notein:7', 'notein:99'))).toThrow();
});

it('maps an edit after another block changes length but refuses an edit to a changed target', () => {
  const raw = boardHeader + blockLine('a', 0, 0, 160, 'a') + blockLine('b', 160, 0, 160, 'b');
  const doc = new DocumentSession('x.board', raw, undefined, async () => ({}));
  const [a, b] = boardReader()(raw);
  if (a.kind !== 'text' || b.kind !== 'text') throw Error();
  const v = doc.snapshot.version;
  const edit = [{ from: 1, to: 1, insert: ' new' }];
  editBlock(doc, a, edit, v, 'edit');
  editBlock(doc, b, edit, v, 'edit');
  expect(boardReader()(doc.snapshot.text)).toMatchObject([{ source: 'a new' }, { source: 'b new' }]);
  expect(() => editBlock(doc, b, edit, v, 'edit')).toThrow(/文本块/);
});
