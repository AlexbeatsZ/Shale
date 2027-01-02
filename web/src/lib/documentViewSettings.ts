import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { useAutosave } from './settingsAutosave';
import { defaultBoardTools, type BoardTools, UiSettingsSchema, type UiSettings } from '../../../server/src/contracts/uiSettings';

export type LineNumberStyle = UiSettings['lineNumbers'];
export type HeadingNavigation = UiSettings['headingNavigation'];
export type BoardDragCopyModifier = UiSettings['boardDragCopyModifier'];
let boardTools = defaultBoardTools;
let boardToolbarPosition: UiSettings['boardToolbarPosition'] = 'bottom';
let boardDragCopyModifier: BoardDragCopyModifier = 'mod';
let headings: HeadingNavigation = 'h1';
let current: LineNumberStyle = 'off', revision = 0;
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();
export const lineNumberStyle = () => current;
export const subscribeDocumentViewSettings = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function accept(value: unknown) {
  const parsed = UiSettingsSchema.safeParse(value);
  if (!parsed.success) return;
  const next = parsed.data.boardTools ?? defaultBoardTools;
  const changed = JSON.stringify(next) !== JSON.stringify(boardTools);
  if (!changed && parsed.data.boardToolbarPosition === boardToolbarPosition && parsed.data.boardDragCopyModifier === boardDragCopyModifier && parsed.data.lineNumbers === current && headings === parsed.data.headingNavigation) return;
  if (changed) boardTools = next;
  boardToolbarPosition = parsed.data.boardToolbarPosition;
  boardDragCopyModifier = parsed.data.boardDragCopyModifier;
  headings = parsed.data.headingNavigation;
  current = parsed.data.lineNumbers;
  listeners.forEach(listener => listener());
}
if (typeof window !== 'undefined') window.addEventListener('settings-changed', event => {
  revision++;
  accept((event as CustomEvent<{ ui?: unknown }>).detail?.ui);
});
export function ensureDocumentViewSettings() {
  const before = revision;
  return loading ??= api.getSettings().then(settings => {
    if (revision === before) accept(settings.ui);
  }).catch(() => { loading = undefined; });
}
export const useLineNumbers = () => useSyncExternalStore(subscribeDocumentViewSettings, lineNumberStyle);
export function useHeadingLimit() {
  const mode = useHeadingNavigation();
  return mode === 'h1' ? 1 : mode === 'h1-h6' ? 6 : 7;
}
export function useHeadingNavigation() {
  useEffect(() => { void ensureDocumentViewSettings(); }, []);
  return useSyncExternalStore(subscribeDocumentViewSettings, () => headings);
}

export function useBoardToolbarPosition() {
  useEffect(() => { void ensureDocumentViewSettings(); }, []);
  return useSyncExternalStore(subscribeDocumentViewSettings, () => boardToolbarPosition);
}

export function useBoardDragCopyModifier() {
  useEffect(() => { void ensureDocumentViewSettings(); }, []);
  return useSyncExternalStore(subscribeDocumentViewSettings, () => boardDragCopyModifier);
}

export function useBoardTools() {
  useEffect(() => { void ensureDocumentViewSettings(); }, []);
  const saved = useSyncExternalStore(subscribeDocumentViewSettings, () => boardTools);
  const { draft, change, errors, flush } = useAutosave<{ boardTools: BoardTools }>({
    scope: 'board-tools', persist: ui => api.putSettings({ ui }),
  });
  return { tools: draft.boardTools ?? saved, update: (next: BoardTools) => change('boardTools', next, true),
    error: errors.boardTools, flush };
}
