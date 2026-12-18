import { hotkeySignature } from '@shale/search-core';
import type { WebviewTag } from 'electron';
import { actions, excerptId } from './contextActions';
import { applyConfiguredMenu, subscribeMenuConfiguration } from './configuredMenus/controller';
import { isMacOS } from './platform';
import { sharedApp } from './plugins';
import { subscribeSearch } from './search';
import { excerptDestination, excerptItems } from './splitExcerpt';

export function bindWebExcerpt(guest: WebviewTag) {
  const bridge = window.shaleDesktop?.webViewer;
  if (!bridge?.onExcerpt) return () => {};
  let epoch = 0, ready = false, target: ReturnType<typeof excerptDestination>;
  const publish = () => {
    if (!ready || !guest.isConnected) return;
    target = excerptDestination(guest);
    const label = target && applyConfiguredMenu([...actions.selection], { kind: 'web', split: true, selection: { text: 'text' } })
      .find(item => item.id === excerptId)?.label;
    const keys = target ? sharedApp.commands.getHotkeys(excerptId)
      .filter(key => key.modifiers.some(mod => mod !== 'Shift') || /^F\d{1,2}$/.test(key.key))
      .map(key => hotkeySignature(key, isMacOS())) : [];
    bridge.setExcerpt(guest.getWebContentsId(), ++epoch, label || '', keys);
  };
  const start = () => { ready = true; publish(); };
  const stop = () => { ready = false; epoch++; };
  const check = () => {
    if (!ready) return;
    const next = excerptDestination(guest);
    if (next?.view !== target?.view || next?.key !== target?.key || next?.sourceKey !== target?.sourceKey) publish();
  };
  const watch = new MutationObserver(changes => {
    if (!target && guest.closest('[hidden]')) return;
    if (changes.some(change => change.type === 'attributes' || [...change.addedNodes, ...change.removedNodes].some(
      node => node instanceof Element && (node.matches('.cm-editor,.pane,.cm-host') || node.querySelector('.cm-editor'))))) check();
  });
  const area = guest.closest('.editor-area');
  if (area) watch.observe(area, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden','data-view-id','data-mode','contenteditable'] });
  guest.addEventListener('dom-ready', start);
  guest.addEventListener('destroyed', stop);
  const offSearch = subscribeSearch(publish), offMenu = subscribeMenuConfiguration(publish);
  const off = bridge.onExcerpt(event => {
    if (!ready || event.epoch !== epoch || !target || document.getElementById('root')?.inert ||
        guest.getWebContentsId() !== event.guestId || !guest.isConnected || guest.closest('[hidden],[inert]') ||
        document.activeElement !== guest) return;
    const current = excerptDestination(guest);
    if (current?.view !== target.view || current.key !== target.key || current.sourceKey !== target.sourceKey) return;
    excerptItems(guest, event.text)[0]?.onClick?.();
  });
  return () => { stop(); watch.disconnect(); off(); offMenu(); offSearch(); guest.removeEventListener('dom-ready', start); guest.removeEventListener('destroyed', stop); };
}
