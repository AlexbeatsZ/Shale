import { useEffect, useRef } from 'react';
import { host, type PenSignal } from './host';
import { isAndroid } from './platform';

type Tool = 'pencil' | 'hand' | 'type' | 'eraser' | 'lasso' | 'space';
type Key = 'upper' | 'lower';
export type PenAction = Tool | 'contextMenu' | 'undo' | 'redo' | 'none';
type Bindings = Record<'single' | 'double' | 'hold', PenAction>;
export type PenSettings = Record<Key, Bindings> & { doubleMs: number; holdMs: number };
export const actions: Record<PenAction, string> = {
  contextMenu: '右键菜单', pencil: '钢笔', hand: '抓手', type: '插入文本块', eraser: '橡皮', lasso: '套索', space: '插入空白空间',
  undo: '撤销', redo: '重做', none: '无操作',
};
export const defaults: PenSettings = {
  upper: { single: 'contextMenu', double: 'none', hold: 'lasso' },
  lower: { single: 'undo', double: 'redo', hold: 'eraser' },
  doubleMs: 260, holdMs: 450,
};

export function readPenSettings(value: unknown): PenSettings {
  const input = (value ?? {}) as Partial<Record<Key, Partial<Record<'single' | 'double' | 'hold', string>>>> & {
    doubleMs?: unknown; holdMs?: unknown; profileVersion?: unknown;
  };
  const bindings = (key: Key) => {
    const result = { ...defaults[key] };
    const raw = input[key];
    for (const kind of ['single', 'double', 'hold'] as const) {
      const action = raw?.[kind];
      if (action === 'contextLasso') {
        if (kind === 'single') {
          result.single = 'contextMenu';
          if (!raw?.hold || raw.hold === 'lasso') result.hold = 'lasso';
        }
        continue;
      }
      if (typeof action === 'string' && Object.hasOwn(actions, action)) {
        result[kind] = action as PenAction;
      }
    }
    // Upgrade legacy default profiles cleanly.
    if (key === 'upper' && !('profileVersion' in Object(input)) && result.single === 'lasso'
        && result.double === 'eraser' && result.hold === 'lasso') {
      result.single = 'contextMenu';
      result.double = 'none';
      result.hold = 'lasso';
    }
    if (key === 'upper' && input.profileVersion === 2 && raw?.single === 'contextLasso') {
      result.single = 'contextMenu';
      result.double = 'none';
      result.hold = 'lasso';
    }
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
type Controls = {
  secondary: (phase: PenPhase) => void;
  tool: Tool;
  change: (tool: Tool, releasingHold?: boolean) => void;
  history: (redo: boolean) => void;
};
type State = { down?: number; pending?: number; second?: boolean; held?: boolean; timer?: ReturnType<typeof setTimeout> };

// Android event times decide boundary cases even when WebView delivers a burst of events together.
export function penController(settings: PenSettings, controls: Controls) {
  const states: Record<Key, State> = { upper: {}, lower: {} };
  const holds = new Map<Key, Tool>();
  let secondaryKey: Key | undefined;
  let secondaryDownPerf = 0;
  let secondaryCommitted = false;
  let base: Tool | undefined;
  let toggle: { target: Tool; previous: Tool } | undefined;

  function select(tool: Tool, releasingHold = false) {
    if (tool === controls.tool) return;
    controls.tool = tool;
    controls.change(tool, releasingHold);
  }

  function perform(action: PenAction, holding?: Key) {
    if (action === 'none') return;
    if (action === 'contextMenu') {
      controls.secondary('menu');
      return;
    }
    if (action === 'undo' || action === 'redo') return controls.history(action === 'redo');
    if (holding) {
      base ??= controls.tool;
      holds.set(holding, action);
      select(action, false);
    } else {
      const current = base ?? controls.tool;
      const restore = toggle?.target === action && current === action;
      const target = restore ? toggle!.previous : action;
      toggle = restore ? undefined : { target: action, previous: current };
      if (holds.size) base = target;
      else select(target, false);
    }
  }

  function release(key: Key) {
    if (!holds.delete(key)) return;
    select([...holds.values()].at(-1) ?? base!, true);
    if (!holds.size) base = undefined;
  }

  function reset() {
    if (secondaryKey) controls.secondary('cancel');
    secondaryKey = undefined;
    secondaryDownPerf = 0;
    secondaryCommitted = false;
    for (const key of ['upper', 'lower'] as const) {
      clearTimeout(states[key].timer);
      states[key] = {};
    }
    holds.clear();
    if (base) select(base, true);
    base = undefined;
    toggle = undefined;
  }

  /** Commit secondary lasso immediately when the pen tip lifts after holdMs (Mojian parity).
   * Compare against JS monotonic wall time rather than KeyEvent.eventTime (different clock epoch). */
  function commitSecondaryOnTipUp(now?: number): boolean {
    if (!secondaryKey || secondaryCommitted) return false;
    const elapsed = (now ?? Date.now()) - secondaryDownPerf;
    if (elapsed < settings.holdMs) return false;
    secondaryCommitted = true;
    controls.secondary('commit');
    return true;
  }

  function signal({ key, down, time }: PenSignal) {
    if (key === 'reset') return reset();
    const state = states[key], binding = settings[key];
    if (down === (state.down !== undefined)) return;

    // Fast-path: when single=contextMenu, hold=lasso, double=none, mirror Mojian's
    // instant secondary preview on down and hold-duration commit/menu on release.
    const instantSecondary = binding.single === 'contextMenu' && binding.hold === 'lasso' && binding.double === 'none';
    if (instantSecondary) {
      if (down) {
        if (secondaryKey) controls.secondary('cancel');
        secondaryKey = key;
        secondaryDownPerf = Date.now();
        secondaryCommitted = false;
        state.down = time;
        controls.secondary('begin');
      } else if (secondaryKey === key) {
        secondaryKey = undefined;
        const elapsed = time - state.down!;
        state.down = undefined;
        if (!secondaryCommitted) {
          controls.secondary(elapsed >= settings.holdMs ? 'commit' : 'menu');
        }
        secondaryCommitted = false;
      } else {
        state.down = undefined;
      }
      return;
    }

    clearTimeout(state.timer);
    if (down) {
      if (state.pending !== undefined) {
        state.second = time - state.pending <= settings.doubleMs;
        if (!state.second) perform(binding.single);
        state.pending = undefined;
      }
      state.down = time;
      state.timer = setTimeout(() => {
        state.held = true;
        if (binding.hold !== 'none') perform(binding.hold, key);
      }, settings.holdMs);
    } else {
      const heldDuration = time - state.down!;
      if (state.held || heldDuration >= settings.holdMs) {
        if (binding.hold === 'none') {
          // Mojian parity: holding past holdMs with hold='none' falls back to single.
          perform(binding.single);
        } else {
          if (!state.held) perform(binding.hold, key);
          release(key);
        }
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
  return { signal, reset, commitSecondaryOnTipUp, isSecondaryHeld: () => secondaryKey !== undefined, isSecondaryCommitted: () => secondaryCommitted };
}

export function useBoardPenKeys(
  enabled: boolean,
  tool: Tool,
  change: Controls['change'],
  history: Controls['history'],
  secondary: Controls['secondary'],
): { commitSecondaryOnTipUp: (now?: number) => boolean; isSecondaryCommitted: () => boolean } {
  const controls = useRef({ tool, change, history, secondary });
  const controllerRef = useRef<ReturnType<typeof penController> | null>(null);
  Object.assign(controls.current, { tool, change, history, secondary });
  useEffect(() => {
    if (!isAndroid() || !enabled) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void host.penSettings().then(value => {
      if (disposed) return;
      const controller = penController(readPenSettings(value), controls.current);
      controllerRef.current = controller;
      const detach = host.listenPenKeys(controller.signal);
      window.addEventListener('blur', controller.reset);
      window.addEventListener('shale-background', controller.reset);
      stop = () => {
        detach();
        window.removeEventListener('blur', controller.reset);
        window.removeEventListener('shale-background', controller.reset);
        controller.reset();
        if (controllerRef.current === controller) controllerRef.current = null;
      };
    }).catch(error => console.warn('读取触控笔快捷键失败', error));
    return () => { disposed = true; stop?.(); };
  }, [enabled]);
  return {
    commitSecondaryOnTipUp: (now?: number) => controllerRef.current?.commitSecondaryOnTipUp(now) ?? false,
    isSecondaryCommitted: () => controllerRef.current?.isSecondaryCommitted() ?? false,
  };
}
