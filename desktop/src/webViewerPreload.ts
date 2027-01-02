import { markdownFragment } from '../../web/src/lib/mathClipboard';
import { installGuestUserscripts } from './userscripts/guest';
import { installDesktopIme } from './imePreload';
import { ipcRenderer } from 'electron';
import { eventHotkey, hotkeySignature } from '../../packages/search-core/src/hotkeys';

installGuestUserscripts();
installDesktopIme(false);

// Only a real shortcut or native menu action can export selected text. No
// exposed bridge, and synthetic events and editable controls stay local.
function webSelection() {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  const parent = range.commonAncestorContainer;
  let ancestor = parent instanceof Element ? parent : parent.parentElement;
  if (ancestor?.closest('input,textarea,[contenteditable="true"]')) return;
  const plain = selection.toString();
  // If an endpoint falls inside a rendered equation, keep the full TeX.
  const math = 'alr-math,.katex-display,.katex,mjx-container,math,[data-math-source],[data-latex-source]';
  const selected = range.cloneRange();
  const formula = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(math);
  const start = formula(range.startContainer), end = formula(range.endContainer);
  if (start) selected.setStartBefore(start);
  if (end) selected.setEndAfter(end);
  const common = selected.commonAncestorContainer;
  ancestor = common instanceof Element ? common : common.parentElement;
  const root = document.createElement('div');
  let piece: Node = selected.cloneContents();
  // cloneContents omits the common ancestor, including a fully selected
  // single link, strong span or code block. Restore only its wrappers.
  while (ancestor && ancestor !== document.body) {
    if (ancestor.matches('a,strong,b,em,i,code,pre,blockquote,h1,h2,h3,h4,h5,h6,ol,ul,li')) {
      const wrap = ancestor.cloneNode(false);
      wrap.appendChild(piece);
      piece = wrap;
    }
    ancestor = ancestor.parentElement;
  }
  root.append(piece);
  root.querySelectorAll('button, input, textarea, select, iframe, object, embed, img, video, audio, style, [hidden], [aria-hidden="true"]:not(.katex-html)').forEach(node => node.remove());
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (/^https?:$/.test(link.protocol)) link.setAttribute('href', link.href);
    else link.removeAttribute('href');
  }
  return { plain, markdown: () => {
    try { return markdownFragment(root, plain, true) || plain; } catch { return plain; }
  } };
}

let menuEnabled = false;
let menuSelection: ReturnType<typeof webSelection>;
window.addEventListener('contextmenu', event => {
  if (menuEnabled && event.isTrusted) menuSelection = webSelection();
}, true);
ipcRenderer.on('webviewer:read-excerpt', (_event, epoch: number, text: string) => {
  const snapshot = menuSelection;
  menuSelection = undefined;
  const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
  const result = snapshot && normalize(snapshot.plain) === normalize(text) ? snapshot.markdown() : text;
  ipcRenderer.send('webviewer:excerpt-menu', epoch, result);
});

let excerpt: { epoch: number; keys: Set<string>; mac: boolean } | undefined;
ipcRenderer.on('webviewer:excerpt-keys', (_event, epoch: number, keys: string[], mac: boolean, menu: boolean) => {
  menuEnabled = menu;
  menuSelection = undefined;
  excerpt = keys.length ? { epoch, keys: new Set(keys), mac } : undefined;
});
window.addEventListener('keydown', event => {
  if (!excerpt || !event.isTrusted || event.isComposing || event.getModifierState('AltGraph') ||
      document.activeElement?.closest('input, textarea, [contenteditable="true"]')) return;
  const binding = eventHotkey(event);
  if (!binding || !excerpt.keys.has(hotkeySignature(binding, excerpt.mac))) return;
  const selection = webSelection();
  if (!selection) return;
  event.preventDefault(); event.stopImmediatePropagation();
  if (!event.repeat) ipcRenderer.send('webviewer:excerpt-key', excerpt.epoch, selection.markdown());
}, true);

// Keep element references in the isolated guest. The shell only needs labels
// and the index of a heading in the current document.
if (window === window.top) {
  const selector = 'h1,h2,h3,h4,h5,h6';
  let targets: HTMLElement[] = [];
  let timer: number | undefined;
  function publish() {
    timer = undefined;
    targets = [];
    const marks = [];
    for (const node of document.querySelectorAll<HTMLElement>(selector)) {
      if (node.isContentEditable || node.closest('[hidden],[aria-hidden="true"]') || !node.getClientRects().length) continue;
      const text = node.innerText.trim().replace(/\s+/g, ' ').slice(0, 200);
      if (!text) continue;
      targets.push(node);
      marks.push({ text, level: Number(node.tagName[1]) });
      if (targets.length === 2000) break;
    }
    ipcRenderer.sendToHost('webviewer:headings', marks);
  }
  window.addEventListener('DOMContentLoaded', () => {
    publish();
    new MutationObserver(records => {
      if (timer !== undefined) return;
      for (const record of records) {
        const parent = record.target instanceof Element ? record.target : record.target.parentElement;
        if (!parent?.closest(selector) && ![...record.addedNodes, ...record.removedNodes].some(node =>
          node instanceof Element && (node.matches(selector) || node.querySelector(selector)))) continue;
        timer = window.setTimeout(publish, 250);
        break;
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });
  }, { once: true });
  ipcRenderer.on('webviewer:jump-heading', (_event, index: number) => {
    const heading = targets[index];
    if (heading?.isConnected) heading.scrollIntoView({ block: 'start' });
  });
}
