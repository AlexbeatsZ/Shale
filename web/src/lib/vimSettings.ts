import { useSyncExternalStore } from 'react';
import { api, request } from './api';
import { parseVimSnippets, type VimSnippet } from './writing/vimrc';
import { UiSettingsSchema, type UiSettings } from '../../../server/src/contracts/uiSettings';

export type VimSettings = Pick<UiSettings, 'vimEnabled' | 'vimInputMethod' | 'vimEnglishSource' | 'vimCursorLight' | 'vimCursorDark'>;
let current: VimSettings = { vimEnabled: false, vimInputMethod: true, vimEnglishSource: '', vimCursorLight: '', vimCursorDark: '' };
const listeners = new Set<() => void>();
let loading: Promise<void> | undefined, revision = 0;
export const vimSettings = () => current;
export const subscribeVimSettings = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function accept(value: unknown) {
  const parsed = UiSettingsSchema.safeParse(value);
  if (!parsed.success) return;
  const { vimEnabled, vimInputMethod, vimEnglishSource, vimCursorLight, vimCursorDark } = parsed.data;
  const next = { vimEnabled, vimInputMethod, vimEnglishSource, vimCursorLight, vimCursorDark };
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  if (next.vimEnabled && !current.vimEnabled) void refreshVimSnippets();
  current = next; revision++; listeners.forEach(listener => listener());
}
if (typeof window !== 'undefined') window.addEventListener('settings-changed', event => {
  revision++; accept((event as CustomEvent<{ ui?: unknown }>).detail?.ui);
});
export function ensureVimSettings() {
  const before = revision;
  return loading ??= api.getSettings().then(value => { if (before === revision) accept(value.ui); }).catch(() => { loading = undefined; });
}
export function useVimSettings() {
  return useSyncExternalStore(subscribeVimSettings, vimSettings);
}

interface VimFiles { vault: string; revision?: string; snippets: VimSnippet[] }
const emptyFiles: VimFiles = { vault: '', snippets: [] };
let files = { ...emptyFiles, ...parseVimSnippets([]) };
let generation = 0;
const fileListeners = new Set<() => void>();
export const vimFiles = () => files;
export function subscribeVimFiles(listener: () => void) {
  fileListeners.add(listener);
  return () => { fileListeners.delete(listener); };
}
export const useVimFiles = () => useSyncExternalStore(subscribeVimFiles, vimFiles);

function publish(value: VimFiles, error?: string) {
  const parsed = parseVimSnippets(value.snippets);
  if (error) parsed.errors.push(error);
  files = { ...value, ...parsed };
  fileListeners.forEach(listener => listener());
}

const endpoint = '/api/settings/vim-snippets';
export async function refreshVimSnippets() {
  const token = ++generation;
  try {
    const result = await request<VimFiles>(endpoint);
    if (token === generation && Array.isArray(result.snippets)) publish(result);
  } catch (error) {
    if (token === generation) publish(emptyFiles, '无法加载 Vim 片段：' + String(error));
  }
}
export async function toggleVimSnippet(name: string, enabled: boolean) {
  const token = ++generation;
  const { vault, revision } = files;
  const result = await request<VimFiles>(endpoint, {
    method: 'PUT', body: JSON.stringify({ vault, revision, name, enabled }),
  });
  if (token === generation) publish(result);
}

if (typeof window !== 'undefined') {
  window.addEventListener('vault-configuration-changed', event => {
    const path = (event as CustomEvent).detail?.path;
    if (path === '.shale/vim.jsonc' || path === '.shale/snippets' || /^\.shale\/snippets\/[^/]+\.vimrc$/i.test(path))
      void refreshVimSnippets();
  });
  const clear = () => { generation++; publish(emptyFiles); };
  window.addEventListener('vault-identity-invalidated', clear);
  window.addEventListener('vault-changed', clear);
}
