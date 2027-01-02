import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults, penController, readPenSettings } from './boardPenKeys';

const customToggle = { ...defaults, upper: { single: 'lasso' as const, double: 'eraser' as const, hold: 'lasso' as const } };
function setup(settings: typeof defaults = customToggle) {
  const change = vi.fn(), history = vi.fn(), secondary = vi.fn();
  const ctrl = penController(settings, { tool: 'pencil', change, history, secondary });
  const send = (key: 'upper' | 'lower', down: boolean, time = Date.now()) => ctrl.signal({ key, down, time });
  function tap(key: 'upper' | 'lower') {
    send(key, true);
    vi.advanceTimersByTime(30);
    send(key, false);
  }
  return { secondary, change, history, send, tap, reset: ctrl.reset, commitSecondaryOnTipUp: ctrl.commitSecondaryOnTipUp };
}

describe('Xiaomi pen shortcuts', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('uses physical key times for immediate menu/lasso, commits on tip-up after holdMs and cancels on blur', () => {
    expect(readPenSettings(customToggle)).toEqual(defaults);
    expect(readPenSettings({ ...customToggle, profileVersion: 3 })).toEqual(customToggle);
    expect(readPenSettings({ upper: { single: 'contextLasso', double: 'eraser', hold: 'lasso' }, profileVersion: 2 })).toEqual(defaults);
    const { secondary, change, send, reset, commitSecondaryOnTipUp } = setup(defaults);
    send('upper', true, 0); send('upper', true, 100);
    vi.advanceTimersByTime(1000);
    send('upper', false, 449);
    send('upper', true, 500);
    vi.advanceTimersByTime(400);
    expect(commitSecondaryOnTipUp()).toBe(false);
    vi.advanceTimersByTime(50);
    expect(commitSecondaryOnTipUp()).toBe(true);
    send('upper', false, 1000); // already committed on tip-up, should not double-fire
    send('upper', true, 1100); reset(); send('upper', false, 1600);
    expect(secondary.mock.calls.flat()).toEqual(['begin', 'menu', 'begin', 'commit', 'begin', 'cancel']);
    expect(change).not.toHaveBeenCalled();
  });

  it('waits for a second press (<= doubleMs) and toggles the lasso back on another single tap', () => {
    const { change, tap } = setup();
    tap('upper');
    vi.advanceTimersByTime(259);
    expect(change).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith('lasso', false);
    tap('upper');
    vi.advanceTimersByTime(260);
    expect(change).toHaveBeenLastCalledWith('pencil', false);
  });

  it('suppresses both singles on double press and keeps the two keys independent', () => {
    const { tap, change, history } = setup();
    tap('upper'); tap('lower'); tap('upper'); tap('lower');
    vi.advanceTimersByTime(500);
    expect(change.mock.calls).toEqual([['eraser', false]]);
    expect(history.mock.calls).toEqual([[true]]);
    tap('lower');
    vi.advanceTimersByTime(260);
    expect(history.mock.calls).toEqual([[true], [false]]);
  });

  it('falls back to single action when hold is none and passes releasingHold on release', () => {
    const noHold = { ...defaults, lower: { single: 'undo' as const, double: 'redo' as const, hold: 'none' as const } };
    const { send, history } = setup(noHold);
    send('lower', true, 0);
    vi.advanceTimersByTime(500);
    send('lower', false, 500);
    expect(history.mock.calls).toEqual([[false]]);
  });

  it('ignores duplicate transitions and restores the tool on release', () => {
    const { send, change } = setup();
    send('upper', true);
    vi.advanceTimersByTime(449);
    send('upper', true);
    expect(change).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(change).toHaveBeenLastCalledWith('lasso', false);
    send('upper', false); send('upper', false);
    vi.advanceTimersByTime(1000);
    expect(change.mock.calls).toEqual([['lasso', false], ['pencil', true]]);
  });

  it('restores the initial tool even if two held keys are released out of order', () => {
    const { send, change } = setup();
    send('upper', true);
    vi.advanceTimersByTime(450);
    send('lower', true);
    vi.advanceTimersByTime(450);
    send('upper', false); send('lower', false);
    expect(change.mock.calls).toEqual([['lasso', false], ['eraser', false], ['pencil', true]]);
  });

  it('restores on focus loss, cancels pending taps and ignores orphan key-up', () => {
    const { send, change, history, tap, reset } = setup();
    send('lower', true);
    vi.advanceTimersByTime(450);
    tap('upper');
    reset(); reset();
    send('lower', false);
    vi.advanceTimersByTime(500);
    expect(change.mock.calls).toEqual([['eraser', false], ['pencil', true]]);
    expect(history).not.toHaveBeenCalled();
  });

  it('uses hardware event times for delayed messages and treats a second hold as a hold', () => {
    const { send, change } = setup();
    send('upper', true, 0); send('upper', false, 10);
    send('upper', true, 200); send('upper', false, 650);
    vi.advanceTimersByTime(700);
    expect(change.mock.calls).toEqual([['lasso', false], ['pencil', true]]);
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
    expect(change).toHaveBeenCalledWith('space', false);
    send('lower', true);
    vi.advanceTimersByTime(1200);
    send('lower', false);
    expect(history.mock.calls).toEqual([[false]]);
  });
});
