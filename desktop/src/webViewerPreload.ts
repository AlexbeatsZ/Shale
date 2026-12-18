import { installGuestUserscripts } from './userscripts/guest';
import { installMacIme } from './imePreload';
import { ipcRenderer } from 'electron';
import { eventHotkey, hotkeySignature } from '../../packages/search-core/src/hotkeys';

installGuestUserscripts();
installMacIme(false);

// Only a real key event over a page selection can export text. The page has no
// exposed bridge, and synthetic events and editable controls stay local.
let excerpt: { epoch: number; keys: Set<string>; mac: boolean } | undefined;
ipcRenderer.on('webviewer:excerpt-keys', (_event, epoch: number, keys: string[], mac: boolean) => {
  excerpt = keys.length ? { epoch, keys: new Set(keys), mac } : undefined;
});
window.addEventListener('keydown', event => {
  if (!excerpt || !event.isTrusted || event.isComposing || event.getModifierState('AltGraph') ||
      document.activeElement?.closest('input, textarea, [contenteditable="true"]')) return;
  const binding = eventHotkey(event);
  if (!binding || !excerpt.keys.has(hotkeySignature(binding, excerpt.mac))) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return;
  event.preventDefault(); event.stopImmediatePropagation();
  if (!event.repeat) ipcRenderer.send('webviewer:excerpt-key', excerpt.epoch, selection.toString());
}, true);
