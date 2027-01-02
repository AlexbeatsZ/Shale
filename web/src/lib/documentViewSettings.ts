import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';
import { UiSettingsSchema, type UiSettings } from '../../../server/src/contracts/uiSettings';

export type LineNumberStyle = UiSettings['lineNumbers'];
export type HeadingNavigation = UiSettings['headingNavigation'];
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
  if (!parsed.success || (parsed.data.lineNumbers === current && headings === parsed.data.headingNavigation)) return;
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
