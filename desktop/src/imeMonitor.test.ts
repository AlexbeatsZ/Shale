import { describe, expect, it } from 'vitest';
import type { WebContents } from 'electron';
import { ImeHistory } from './imeMonitor';

describe('local input diagnostics', () => {
  it('separates simultaneous page events by main-process guest ID', () => {
    const history = new ImeHistory();
    for (const id of [1, 1, 3]) history.record('web', 'focus', id);
    expect(history.snapshot()).toMatchObject([{ guest: 1, count: 2 }, { guest: 3, count: 1 }]);
  });
  it('bounds the snapshot and rejects arbitrary text and subframes', () => {
    const history = new ImeHistory();
    let emit!: (source: unknown, name: unknown) => void;
    const mainFrame = {};
    const contents = { id: 7, mainFrame, ipc: { handle() {}, on(_event: string, callback: typeof emit) { emit = callback; } } };
    history.attach(contents as unknown as WebContents, 'web',
      { inspect: () => 'ready', source: () => 'private-id', kind: () => 'layout', notification: '' }, () => true, () => {});
    emit({ senderFrame: mainFrame }, 'typed text');
    emit({ senderFrame: {} }, 'focus');
    expect(history.snapshot()).toEqual([]);
    for (let i = 0; i < 600; ++i) emit({ senderFrame: mainFrame }, i % 2 ? 'focus' : 'blur');
    expect(history.snapshot()).toHaveLength(512);
    expect(Object.keys(history.snapshot()[0]).sort()).toEqual(['area', 'count', 'event', 'guest', 'time']);
  });
});
