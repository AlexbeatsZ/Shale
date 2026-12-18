import type { LinkIntent } from './fragmentNavigation';
import { hasSelection, actionItems, copyActionText, dispatchContext, mouseBinding } from './contextActions';

type Open = (intent: LinkIntent) => void;
const targets = new WeakMap<Element, Open>();

export function linkActionItems(anchor: Element | null, link: string, fallback?: Open) {
  const open = anchor && targets.get(anchor) || fallback;
  if (!open) return [];
  return actionItems('link', {
    'link:open': () => open({ disposition: 'current' }),
    'link:background': () => open({ disposition: 'background' }),
    'link:tab': () => open({ disposition: 'sidebar' }),
    'link:side': () => open({ disposition: 'side' }),
    'link:copy': () => copyActionText(link),
  }).filter(item => link || item.id !== 'link:copy');
}

export function anchorActions(anchor: Element) {
  return linkActionItems(anchor, anchor.getAttribute('data-menu-link') ?? anchor.getAttribute('href') ?? '');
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
      open({ disposition: 'current' });
    else dispatchContext('link', binding, () => anchorActions(anchor), false, false, hasSelection(anchor));
  };
  anchor.addEventListener('click', activate);
  anchor.addEventListener('auxclick', activate);
  anchor.addEventListener('contextmenu', event => {
    if (event.button === 0 && event.ctrlKey) {
      const binding = mouseBinding(event);
      if (binding && dispatchContext('link', binding, () => anchorActions(anchor), false, false, hasSelection(anchor))) { event.preventDefault(); event.stopPropagation(); }
    }
  });
}
