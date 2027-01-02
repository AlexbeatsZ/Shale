import { describe, expect, it } from 'vitest';
import { boardPagePin, boardPin, getBoardSelectionPin, setBoardSelectionPin } from './boardPin';

describe('boardPin', () => {
  it.each(['Mojian/练习.md', '练习.board'])('pins a saved board by source without copying ink: %s', path => {
    const pin = boardPagePin(path, 9);
    expect(pin).toMatchObject({ path, label: '白板：练习', kind: 'board', version: 9, selection: false });
    expect(pin.text).toContain('view_document');
    expect(pin.text).toContain(path);
  });

  it('keeps only selected text and ink objects in the Agent reference and exposes active selection to AgentPage', () => {
    const pin = boardPin('复习/白板.md', 7, [
      { kind: 'text', id: 'text-1', x: 32, y: 48, right: 160, bottom: 80, width: 128, start: 0, from: 0, to: 0, source: '# 重点' },
      { kind: 'ink', id: 'ink-1', x: 0, y: 0, right: 20, bottom: 10, straight: true, color: 'red', from: 0, to: 0,
        points: [{ x: 0, y: 0, pressure: 0.5, time: 0 }, { x: 20, y: 10, pressure: 0.7, time: 120 }] },
    ]);
    expect(pin).toMatchObject({ path: '复习/白板.md', selection: true, version: 7, label: '白板选区（2 个对象）' });
    setBoardSelectionPin('复习/白板.md', pin);
    expect(getBoardSelectionPin('复习/白板.md', 7)).toBe(pin);
    expect(getBoardSelectionPin('复习/白板.md', 8)).toBeUndefined();
    setBoardSelectionPin('复习/白板.md', undefined);
    expect(getBoardSelectionPin('复习/白板.md')).toBeUndefined();
    const payload = JSON.parse(pin.text.split('\n').at(-1)!);
    expect(payload).toMatchObject({ schema: 'shale-board-selection-v1', file: '复习/白板.md', version: 7, grid: 16 });
    expect(payload.objects).toEqual([
      { id: 'text-1', kind: 'text', x: 32, y: 48, width: 128, markdown: '# 重点' },
      { id: 'ink-1', kind: 'ink', x: 0, y: 0, right: 20, bottom: 10, straight: true, color: 'red',
        points: [{ x: 0, y: 0, pressure: 0.5, time: 0 }, { x: 20, y: 10, pressure: 0.7, time: 120 }] },
    ]);
  });
});
