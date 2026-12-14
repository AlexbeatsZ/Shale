import { describe, expect, it } from 'vitest';
import { InputMethodService, type InputMethodBackend } from './inputMethod';
import type { InputMethodState, InputSource } from './inputMethodTypes';

const sources: InputSource[] = [{ id: 'english', label: 'English', english: true },
  { id: 'pinyin', label: 'Pinyin', english: false }];
function fixture() {
  let current: InputMethodState = { source: 'pinyin', open: true, conversion: 1 };
  let foreground = true, editor = true, fail = false;
  const calls: InputMethodState[] = [];
  const backend: InputMethodBackend = {
    list: async () => sources,
    select: async state => {
      if (fail) throw new Error('switch failed');
      current = { ...state }; calls.push(current);
    },
  };
  return { service: new InputMethodService(backend, () => foreground, () => editor), backend, calls,
    current: () => current, manualChinese: () => { current = { source: 'pinyin', open: true, conversion: 1 }; },
    foreground: (value: boolean) => { foreground = value; }, editor: (value: boolean) => { editor = value; },
    fail: (value: boolean) => { fail = value; } };
}
function deferredSources(f: ReturnType<typeof fixture>) {
  let resolve!: (value: InputSource[]) => void;
  f.backend.list = () => new Promise(value => { resolve = value; });
  return () => resolve(sources);
}

describe('native Vim English-only input-method policy', () => {
  it('keeps English when returning to Insert and does not restore on release', async () => {
    const f = fixture();
    await f.service.update({ owner: 'one', mode: 'normal' });
    await f.service.update({ owner: 'one', mode: 'insert' });
    await f.service.update({ owner: 'one', mode: 'release' });
    expect(f.calls).toEqual([{ source: 'english', open: false }]);
    expect(f.current().source).toBe('english');
  });
  it('allows manual Chinese in Insert and leaves it alone on blur, disable and shutdown', async () => {
    const f = fixture();
    await f.service.update({ owner: 'one', mode: 'normal' });
    await f.service.update({ owner: 'one', mode: 'insert' });
    f.manualChinese();
    await f.service.update({ owner: 'one', mode: 'insert' });
    await f.service.update({ owner: 'one', mode: 'release' });
    await f.service.releaseAll();
    expect(f.calls).toHaveLength(1);
    expect(f.current()).toEqual({ source: 'pinyin', open: true, conversion: 1 });
  });
  it('never selects Chinese across completed rapid mode transitions', async () => {
    const f = fixture();
    for (const mode of ['normal', 'insert', 'normal', 'insert']) {
      await f.service.update({ owner: 'one', mode });
    }
    expect(f.calls.map(state => state.source)).toEqual(['english', 'english']);
  });
  it('completes English switching across immediate Escape+i in the same editor', async () => {
    const f = fixture();
    await Promise.all(['normal', 'insert', 'normal', 'insert'].map(mode => f.service.update({ owner: 'one', mode })));
    expect(f.calls).toEqual([{ source: 'english', open: false }]);
  });
  it('preserves an in-flight English discovery when the same editor returns to Insert', async () => {
    const f = fixture(), resolve = deferredSources(f);
    const switching = f.service.update({ owner: 'one', mode: 'normal' });
    await Promise.resolve(); await Promise.resolve();
    const insert = f.service.update({ owner: 'one', mode: 'insert' });
    resolve(); await Promise.all([switching, insert]);
    expect(f.calls).toEqual([{ source: 'english', open: false }]);
  });
  it('reuses discovery until a native failure or explicit source refresh', async () => {
    const f = fixture(); let discoveries = 0;
    f.backend.list = async () => { discoveries++; return sources; };
    await f.service.update({ owner: 'one', mode: 'normal' });
    await f.service.update({ owner: 'one', mode: 'insert' });
    await f.service.update({ owner: 'one', mode: 'normal' });
    expect(discoveries).toBe(1);
    f.fail(true);
    await expect(f.service.update({ owner: 'one', mode: 'normal' })).rejects.toThrow('switch failed');
    f.fail(false);
    await f.service.update({ owner: 'one', mode: 'normal' });
    expect(discoveries).toBe(2);
    await f.service.list();
    expect(discoveries).toBe(3);
  });
  it('cancels source discovery when a different split is focused in Insert', async () => {
    const f = fixture(), resolve = deferredSources(f);
    const switching = f.service.update({ owner: 'one', mode: 'normal' });
    await Promise.resolve(); await Promise.resolve();
    const insert = f.service.update({ owner: 'two', mode: 'insert' });
    resolve(); await Promise.all([switching, insert]);
    expect(f.calls).toEqual([]);
  });
  it('transfers ownership without restoration and ignores a stale release', async () => {
    const f = fixture();
    await f.service.update({ owner: 'one', mode: 'normal' });
    const switching = f.service.update({ owner: 'two', mode: 'normal' });
    const release = f.service.update({ owner: 'one', mode: 'release' });
    await Promise.all([switching, release]);
    await f.service.update({ owner: 'two', mode: 'release' });
    expect(f.calls.map(state => state.source)).toEqual(['english', 'english']);
  });
  it('never changes another foreground app', async () => {
    const f = fixture();
    f.foreground(false);
    await f.service.update({ owner: 'one', mode: 'normal' });
    await f.service.update({ owner: 'one', mode: 'release' });
    f.foreground(true);
    await f.service.update({ owner: 'one', mode: 'insert' });
    expect(f.calls).toEqual([]);
  });
  it('rechecks foreground after asynchronous source discovery', async () => {
    const f = fixture(), resolve = deferredSources(f);
    const switching = f.service.update({ owner: 'one', mode: 'normal' });
    await Promise.resolve(); await Promise.resolve();
    f.foreground(false); resolve(); await switching;
    expect(f.calls).toEqual([]);
  });
  it('reports switch failure and allows the next English entry to retry', async () => {
    const f = fixture(); f.fail(true);
    await expect(f.service.update({ owner: 'one', mode: 'normal' })).rejects.toThrow('switch failed');
    await expect(f.service.update({ owner: 'one', mode: 'insert' })).resolves.toBeUndefined();
    await expect(f.service.releaseAll()).resolves.toBeUndefined();
    f.fail(false);
    await f.service.update({ owner: 'one', mode: 'normal' });
    expect(f.calls).toEqual([{ source: 'english', open: false }]);
  });
  it('drops a queued English switch after the browser guest takes focus', async () => {
    const f = fixture(), resolve = deferredSources(f);
    const switching = f.service.update({ owner: 'one', mode: 'normal' });
    await Promise.resolve(); await Promise.resolve();
    f.editor(false); resolve(); await switching;
    await f.service.releaseAll(() => true);
    expect(f.calls).toEqual([]);
  });
  it('awaits an asynchronous host focus check right before switching', async () => {
    let hostFocused = false;
    const calls: InputMethodState[] = [];
    const backend: InputMethodBackend = { list: async () => sources, select: async state => { calls.push(state); } };
    const service = new InputMethodService(backend, () => true, () => Promise.resolve(hostFocused));
    await service.update({ owner: 'one', mode: 'normal' });
    expect(calls).toEqual([]);
    hostFocused = true;
    await service.update({ owner: 'one', mode: 'normal' });
    expect(calls).toEqual([{ source: 'english', open: false }]);
  });
  it('releases a guest handoff without restoring Chinese and respects its focus guard', async () => {
    const f = fixture(), resolve = deferredSources(f);
    const switching = f.service.update({ owner: 'one', mode: 'normal' });
    await Promise.resolve(); await Promise.resolve();
    const release = f.service.releaseAll(() => false);
    resolve(); await Promise.all([switching, release]);
    expect(f.calls).toHaveLength(1);
    f.editor(false);
    await f.service.releaseAll(() => true);
    expect(f.calls).toEqual([{ source: 'english', open: false }]);
  });
  it('cancels pending English work before application shutdown without selecting an IME', async () => {
    const f = fixture();
    const switching = f.service.update({ owner: 'one', mode: 'normal' });
    const closing = f.service.releaseAll();
    await Promise.all([switching, closing]);
    expect(f.calls).toEqual([]);
  });
  it('validates explicit English layouts and rejects malformed requests', async () => {
    const f = fixture();
    await expect(f.service.update({ owner: 'one', mode: 'normal', englishSource: 'pinyin' })).rejects.toThrow('英文');
    await expect(f.service.update({ owner: '../shell', mode: 'normal' })).rejects.toThrow('Invalid');
    await expect(f.service.update({ owner: 'one', mode: 'command' })).rejects.toThrow('Invalid');
    expect(f.calls).toHaveLength(0);
  });
});

describe('macOS late switch protection', () => {
  for (const change of ['source', 'composition', 'marked', 'english', 'rapid-insert']) {
    it('rechecks ' + change + ' during discovery', async () => {
      const f = fixture(), resolve = deferredSources(f);
      let source = change === 'english' ? 'english' : 'pinyin', marked = false;
      const service = new InputMethodService(f.backend, () => true, () => true, {
        source: () => source, marked: () => marked, trace() {},
      });
      const normal = service.update({ owner: 'one', mode: 'normal' });
      await Promise.resolve(); await Promise.resolve();
      const insert = service.update({ owner: 'one', mode: 'insert' });
      if (change === 'source') source = 'other-chinese';
      if (change === 'composition') service.compositionStarted();
      if (change === 'marked') marked = true;
      resolve(); await Promise.all([normal, insert]);
      expect(f.calls).toHaveLength(change === 'rapid-insert' ? 1 : 0);
    });
  }
});
