import { useEffect, useRef } from 'react';
import { host, type PenSignal } from './host';
import { isAndroid } from './platform';

type Tool = 'pencil' | 'hand' | 'type' | 'eraser' | 'lasso' | 'space';
type Key = 'upper' | 'lower';
type Action = Tool | 'contextLasso' | 'undo' | 'redo' | 'none';
type Bindings = Record<'single' | 'double' | 'hold', Action>;
export type PenSettings = Record<Key, Bindings> & { doubleMs: number; holdMs: number };
export const actions: Record<Action, string> = {
  contextLasso: '短按右键，长按套索', pencil: '钢笔', hand: '抓手', type: '插入文本块', eraser: '橡皮', lasso: '套索', space: '插入空白空间',
  undo: '撤销', redo: '重做', none: '无操作',
};
export const defaults: PenSettings = {
  upper: { single: 'contextLasso', double: 'eraser', hold: 'lasso' },
  lower: { single: 'undo', double: 'redo', hold: 'eraser' },
  doubleMs: 260, holdMs: 450,
};

export function readPenSettings(value: unknown): PenSettings {
  const input = (value ?? {}) as Partial<PenSettings>;
  const bindings = (key: Key) => {
    const result = { ...defaults[key] };
    for (const kind of ['single', 'double', 'hold'] as const) {
      const action = input[key]?.[kind];
      if ((kind === 'single' || action !== 'contextLasso') && typeof action === 'string' && Object.hasOwn(actions, action)) result[kind] = action;
    }
    // Upgrade the shipped profile only. An explicit tool switch remains a separate binding.
    if (key === 'upper' && !('profileVersion' in Object(input)) && result.single === 'lasso'
        && result.double === 'eraser' && result.hold === 'lasso') result.single = 'contextLasso';
    return result;
  };
  const clamp = (n: unknown, fallback: number, min: number, max: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
  return {
    upper: bindings('upper'), lower: bindings('lower'),
    doubleMs: clamp(input.doubleMs, defaults.doubleMs, 150, 600),
    holdMs: clamp(input.holdMs, defaults.holdMs, 200, 1200),
  };
}

export type PenPhase = 'begin' | 'menu' | 'commit' | 'cancel';
type Controls = { secondary: (phase: PenPhase) => void; tool: Tool; change: (tool: Tool) => void; history: (redo: boolean) => void };
type State = { down?: number; pending?: number; second?: boolean; held?: boolean; timer?: ReturnType<typeof setTimeout> };

// Android event times decide boundary cases even when WebView delivers a burst of events together.
export function penController(settings: PenSettings, controls: Controls) {
  const states: Record<Key, State> = { upper: {}, lower: {} };
  const holds = new Map<Key, Tool>();
  let secondaryKey: Key | undefined;
  let base: Tool | undefined;
  let toggle: { target: Tool; previous: Tool } | undefined;

  function select(tool: Tool) {
    if (tool === controls.tool) return;
    controls.tool = tool;
    controls.change(tool);
  }

  function perform(action: Action, holding?: Key) {
    if (action === 'none' || action === 'contextLasso') return;
    if (action === 'undo' || action === 'redo') return controls.history(action === 'redo');
    if (holding) {
      base ??= controls.tool;
      holds.set(holding, action);
      select(action);
    } else {
      const current = base ?? controls.tool;
      const restore = toggle?.target === action && current === action;
      const target = restore ? toggle!.previous : action;
      toggle = restore ? undefined : { target: action, previous: current };
      if (holds.size) base = target;
      else select(target);
    }
  }

  function release(key: Key) {
    if (!holds.delete(key)) return;
    select([...holds.values()].at(-1) ?? base!);
    if (!holds.size) base = undefined;
  }

  function reset() {
    if (secondaryKey) controls.secondary('cancel');
    secondaryKey = undefined;
    for (const key of ['upper', 'lower'] as const) {
      clearTimeout(states[key].timer);
      states[key] = {};
    }
    holds.clear();
    if (base) select(base);
    base = undefined;
    toggle = undefined;
  }

  function signal({ key, down, time }: PenSignal) {
    if (key === 'reset') return reset();
    const state = states[key], binding = settings[key];
    if (down === (state.down !== undefined)) return;
    if (binding.single === 'contextLasso') {
      if (down) {
        if (secondaryKey) return;
        secondaryKey = key;
        state.down = time;
        controls.secondary('begin');
      } else if (secondaryKey === key) {
        secondaryKey = undefined;
        const elapsed = time - state.down!;
        state.down = undefined;
        controls.secondary(elapsed >= settings.holdMs ? 'commit' : 'menu');
      }
      return;
    }
    clearTimeout(state.timer);
    if (down) {
      if (state.pending !== undefined) {
        state.second = time - state.pending < settings.doubleMs;
        if (!state.second) perform(binding.single);
        state.pending = undefined;
      }
      state.down = time;
      state.timer = setTimeout(() => {
        state.held = true;
        perform(binding.hold, key);
      }, settings.holdMs);
    } else {
      if (state.held || time - state.down! >= settings.holdMs) {
        if (!state.held) perform(binding.hold, key);
        release(key);
      } else if (state.second) perform(binding.double);
      else if (binding.double === 'none') perform(binding.single);
      else {
        state.pending = time;
        state.timer = setTimeout(() => {
          state.pending = undefined;
          perform(binding.single);
        }, settings.doubleMs);
      }
      state.down = undefined;
      state.held = state.second = false;
    }
  }
  return { signal, reset };
}

export function useBoardPenKeys(enabled: boolean, tool: Tool, change: Controls['change'], history: Controls['history'], secondary: Controls['secondary']): void {
  const controls = useRef({ tool, change, history, secondary });
  Object.assign(controls.current, { tool, change, history, secondary });
  useEffect(() => {
    if (!isAndroid() || !enabled) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void host.penSettings().then(value => {
      if (disposed) return;
      const controller = penController(readPenSettings(value), controls.current);
      const detach = host.listenPenKeys(controller.signal);
      window.addEventListener('blur', controller.reset);
      window.addEventListener('shale-background', controller.reset);
      stop = () => {
        detach();
        window.removeEventListener('blur', controller.reset);
        window.removeEventListener('shale-background', controller.reset);
        controller.reset();
      };
    }).catch(error => console.warn('读取触控笔快捷键失败', error));
    return () => { disposed = true; stop?.(); };
  }, [enabled]);
}
