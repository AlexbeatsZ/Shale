import { beforeEach, describe, expect, it } from 'vitest';
import { boardHeader, boardReader, blockLine, inkLine } from './board';
import { clearBoardClipboard, copyBoardItems, duplicateBoardItems, hasBoardClipboard, pasteBoardItems, pastePlainTextBlock } from './boardClipboard';

describe('boardClipboard', () => {
  beforeEach(() => clearBoardClipboard());

  it('duplicates items left and down by 1 cell (-16, +16) with fresh UUIDs', () => {
    const raw = boardHeader + blockLine('a', 100, 80, 200, '笔记') +
      inkLine('b', [{ x: 100, y: 80, pressure: 0.7, time: 0 }, { x: 140, y: 100, pressure: 0.7, time: 20 }], false, 'red');
    const items = boardReader()(raw);
    const dup = duplicateBoardItems(items);
    expect(dup.ids).toHaveLength(2);
    expect(dup.ids[0]).not.toBe('a');
    expect(dup.ids[1]).not.toBe('b');
    const parsed = boardReader()(boardHeader + dup.text);
    expect(parsed[0]).toMatchObject({ kind: 'text', x: 84, y: 96, width: 200, source: '笔记' });
    expect(parsed[1]).toMatchObject({ kind: 'ink', color: 'red', x: 84, y: 96 });
  });

  it('pastes top-left aligned to target click and steps (-16, +16) on repeated pastes at the same spot', () => {
    const raw = boardHeader + blockLine('a', 300, 200, 160, '内容');
    const items = boardReader()(raw);
    expect(hasBoardClipboard()).toBe(false);
    copyBoardItems(items, { x: 300, y: 200, right: 460, bottom: 232 });
    expect(hasBoardClipboard()).toBe(true);

    const first = pasteBoardItems({ x: 50, y: 40 })!;
    expect(boardReader()(boardHeader + first.text)[0]).toMatchObject({ x: 50, y: 40, width: 160, source: '内容' });

    const second = pasteBoardItems({ x: 50, y: 40 })!;
    expect(boardReader()(boardHeader + second.text)[0]).toMatchObject({ x: 34, y: 56, width: 160, source: '内容' });

    const elsewhere = pasteBoardItems({ x: 400, y: 500 })!;
    expect(boardReader()(boardHeader + elsewhere.text)[0]).toMatchObject({ x: 400, y: 500 });
  });

  it('creates a text block when pasting external plain text', () => {
    const pasted = pastePlainTextBlock('外部粘贴内容', { x: 120, y: 90 }, 300)!;
    expect(boardReader()(boardHeader + pasted.text)[0]).toMatchObject({ kind: 'text', x: 120, y: 90, source: '外部粘贴内容' });
    expect(pastePlainTextBlock('   ', { x: 0, y: 0 }, 300)).toBeNull();
  });
});
