import { eventHotkey, hasHotkeyOverride, hotkeySignature, resolveHotkeys, type Hotkey, type HotkeyPreferences } from '@shale/search-core';
import type { LinkIntent } from './fragmentNavigation';
import { isMacOS } from './platform';
import { hotkeySettings } from './search';
import { useStore } from './store';

export const mouseKeys = { MouseLeft: '左键', MouseMiddle: '中键' };
export const linkScopes = { link: '指针在链接上', splitLink: '分屏时指针在链接上' };
type Scope = keyof typeof linkScopes;
type Action = NonNullable<LinkIntent['disposition']>;
const actions: { action: Action; name: string; defaults: Hotkey[] }[] = [
  { action: 'current', name: '在当前页打开', defaults: [{ modifiers: [], key: 'MouseLeft' }] },
  { action: 'background', name: '在中央标签栏末尾后台打开', defaults: [
    { modifiers: ['Ctrl'], key: 'MouseLeft' }, { modifiers: [], key: 'MouseMiddle' },
  ] },
  { action: 'side', name: '在另一分屏打开', defaults: [{ modifiers: ['Shift'], key: 'MouseLeft' }] },
  { action: 'sidebar', name: '在新侧栏标签页打开', defaults: [] },
];

export const linkCommands = (Object.keys(linkScopes) as Scope[]).flatMap(scope => actions.map(({ action, name, defaults }) => ({
  id: 'pointer:' + scope + ':' + action, name: linkScopes[scope] + ' · ' + name, scope, action,
  hotkeys: scope === 'link' ? defaults : [],
})));
export const linkCommand = (id: string) => linkCommands.find(command => command.id === id);

export function resolveLinkAction(config: HotkeyPreferences, binding: Hotkey, split: boolean, mac: boolean) {
  const signature = hotkeySignature(binding, mac);
  for (const scope of split ? ['splitLink', 'link'] : ['link']) {
    const matches = linkCommands.filter(command => command.scope === scope &&
      resolveHotkeys(config, command.id, command.hotkeys, mac).some(key => hotkeySignature(key, mac) === signature));
    const custom = matches.filter(command => hasHotkeyOverride(config, command.id, mac));
    if (matches.length) return custom.length ? custom : matches;
  }
  return [];
}

export function mouseBinding(event: Pick<MouseEvent, 'button' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>) {
  if (event.button !== 0 && event.button !== 1) return null;
  return eventHotkey({ key: event.button ? 'MouseMiddle' : 'MouseLeft', code: '', ctrlKey: event.ctrlKey,
    metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey });
}

type Open = (intent: LinkIntent) => void;
const targets = new WeakMap<Element, Open>();
function dispatch(binding: Hotkey, open: Open, repeat = false) {
  const state = useStore.getState();
  const matches = resolveLinkAction(hotkeySettings(), binding, !!state.panes.split.path, isMacOS());
  if (!matches.length) return false;
  if (!repeat) {
    if (matches.length > 1) state.notify('快捷键冲突：' + matches.map(command => command.name).join('、'));
    else open({ disposition: matches[0].action });
  }
  return true;
}

/** Resolve the actual hovered anchor on keydown. Hidden tabs and stale previews cannot be reused. */
export function dispatchHoveredLink(binding: Hotkey, event: KeyboardEvent) {
  if (!event.target || !binding.modifiers.length && !/^F\d{1,2}$/.test(binding.key)) return false;
  const anchor = document.querySelector('a[data-link-hotkeys]:hover');
  const open = anchor && targets.get(anchor);
  return !!open && dispatch(binding, open, event.repeat);
}

export function bindLinkActions(anchor: HTMLAnchorElement, open: Open) {
  targets.set(anchor, open);
  anchor.dataset.linkHotkeys = '';
  anchor.addEventListener('mousedown', event => { if (event.button < 2) event.preventDefault(); });
  const activate = (event: MouseEvent) => {
    const binding = mouseBinding(event);
    if (!binding) return;
    event.preventDefault(); event.stopPropagation();
    if (event.type === 'click' && !event.detail && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey)
      open({ disposition: 'current' }); // Native keyboard activation of a focused anchor.
    else dispatch(binding, open);
  };
  anchor.addEventListener('click', activate);
  anchor.addEventListener('auxclick', activate);
  anchor.addEventListener('contextmenu', event => {
    if (event.button === 0 && event.ctrlKey) {
      const binding = mouseBinding(event);
      if (binding && dispatch(binding, open)) { event.preventDefault(); event.stopPropagation(); }
    }
  });
}
