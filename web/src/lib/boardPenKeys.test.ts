import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults, penController, readPenSettings } from './boardPenKeys';

const customToggle = { ...defaults, upper: { ...defaults.upper, single: 'lasso' as const } };
function setup(settings: typeof defaults = customToggle) {
  const change = vi.fn(), history = vi.fn(), secondary = vi.fn();
  const { signal, reset } = penController(settings, { tool: 'pencil', change, history, secondary });
  const send = (key: 'upper' | 'lower', down: boolean, time = Date.now()) => signal({ key, down, time });
  function tap(key: 'upper' | 'lower') {
    send(key, true);
    vi.advanceTimersByTime(30);
    send(key, false);
  }
  return { secondary, change, history, send, tap, reset };
}

describe('Xiaomi pen shortcuts', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('uses physical key times for immediate menu or lasso and cancels on blur', () => {
    expect(readPenSettings(customToggle)).toEqual(defaults);
    expect(readPenSettings({ ...customToggle, profileVersion: 2 })).toEqual(customToggle);
    const { secondary, change, send, reset } = setup(defaults);
    send('upper', true, 0); send('upper', true, 100);
    vi.advanceTimersByTime(1000);
    send('upper', false, 449);
    send('upper', true, 500); send('upper', false, 950);
    send('upper', true, 1000); reset(); send('upper', false, 1600);
    expect(secondary.mock.calls.flat()).toEqual(['begin','menu','begin','commit','begin','cancel']);
    expect(change).not.toHaveBeenCalled();
  });

  it('waits for a second press and toggles the lasso back on another single tap', () => {
    const { change, tap } = setup();
    tap('upper');
    vi.advanceTimersByTime(259);
    expect(change).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith('lasso');
    tap('upper');
    vi.advanceTimersByTime(260);
    expect(change).toHaveBeenLastCalledWith('pencil');
  });

  it('suppresses both singles on double press and keeps the two keys independent', () => {
    const { tap, change, history } = setup();
    tap('upper'); tap('lower'); tap('upper'); tap('lower');
    vi.advanceTimersByTime(500);
    expect(change.mock.calls).toEqual([['eraser']]);
    expect(history.mock.calls).toEqual([[true]]);
    tap('lower');
    vi.advanceTimersByTime(260);
    expect(history.mock.calls).toEqual([[true], [false]]);
  });

  it('ignores duplicate transitions and restores the tool on release', () => {
    const { send, change } = setup();
    send('upper', true);
    vi.advanceTimersByTime(449);
    send('upper', true);
    expect(change).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith('lasso');
    send('upper', false); send('upper', false);
    vi.advanceTimersByTime(1000);
    expect(change.mock.calls).toEqual([['lasso'], ['pencil']]);
  });

  it('restores the initial tool even if two held keys are released out of order', () => {
    const { send, change } = setup();
    send('upper', true);
    vi.advanceTimersByTime(450);
    send('lower', true);
    vi.advanceTimersByTime(450);
    send('upper', false); send('lower', false);
    expect(change.mock.calls).toEqual([['lasso'], ['eraser'], ['pencil']]);
  });

  it('restores on focus loss, cancels pending taps and ignores orphan key-up', () => {
    const { send, change, history, tap, reset } = setup();
    send('lower', true);
    vi.advanceTimersByTime(450);
    tap('upper');
    reset(); reset();
    send('lower', false);
    vi.advanceTimersByTime(500);
    expect(change.mock.calls).toEqual([['eraser'], ['pencil']]);
    expect(history).not.toHaveBeenCalled();
  });

  it('uses hardware event times for delayed messages and treats a second hold as a hold', () => {
    const { send, change } = setup();
    send('upper', true, 0); send('upper', false, 10);
    send('upper', true, 200); send('upper', false, 650);
    vi.advanceTimersByTime(700);
    expect(change.mock.calls).toEqual([['lasso'], ['pencil']]);
  });

  it('applies custom actions, skips the wait when double tap is disabled and clamps timing', () => {
    const custom = readPenSettings({ upper: { single: 'space', double: 'none', hold: 'invalid' },
      lower: { hold: 'undo' }, doubleMs: 13, holdMs: 2000 });
    expect(custom.upper.hold).toBe('lasso');
    expect(custom.doubleMs).toBe(150);
    expect(custom.holdMs).toBe(1200);
    expect(readPenSettings({})).toEqual(defaults);
    const { tap, send, change, history } = setup(custom);
    tap('upper');
    expect(change).toHaveBeenCalledWith('space');
    send('lower', true);
    vi.advanceTimersByTime(1200);
    send('lower', false);
    expect(history.mock.calls).toEqual([[false]]);
  });
});
