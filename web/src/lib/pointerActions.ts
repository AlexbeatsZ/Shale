import { EditorView } from '@codemirror/view';
import type { Hotkey } from '@shale/search-core';
import { hasSelection, actionItems, copyActionText, dispatchContext, mouseBinding } from './contextActions';
import { anchorActions } from './linkHotkeys';
import { imageMenuItems } from './imageMenu';
import { blockModel } from './syntaxModel';
import { selectionActions } from './splitExcerpt';
import { useStore } from './store';
import { tabStrip, tabStripFor } from './workspaceTabs';

export function tabActions(key: string) {
  const state = useStore.getState(), members = tabStrip(state, tabStripFor(state, key));
  if (!members.some(member => member.key === key)) return [];
  return actionItems('tab', {
    'tab:close': () => void state.closeTab(key),
    'tab:close-others': async () => {
      try { for (const member of members) if (member.key !== key) await state.closeTab(member.key); }
      catch (error) { state.notify(String(error)); }
    },
  });
}

export const formulaTargets = new WeakMap<Element, () => { tex: string; range?: { from: number; to: number } }>();
export function blockActions(element: Element) {
  const node = element.closest<HTMLElement>('.cm-math-rendered, .md-callout');
  const view = node && EditorView.findFromDOM(node);
  if (!node || !view) return;
  if (node.classList.contains('cm-math-rendered')) {
    const formula = formulaTargets.get(node)?.();
    if (!formula?.range) return;
    const text = view.state.sliceDoc(formula.range.from, formula.range.to);
    return { kind: 'formula' as const, items: actionItems('formula', {
      'formula:copy': () => copyActionText(text), 'formula:tex': () => copyActionText(formula.tex),
    }) };
  }
  const pos = view.posAtDOM(node);
  const containers = view.state.field(blockModel, false)?.containers ?? [];
  let block: (typeof containers)[number] | undefined;
  for (const candidate of containers) {
    if (candidate.kind !== 'callout' || pos < candidate.from || pos > candidate.to) continue;
    if (!block || candidate.from >= block.from && candidate.to <= block.to) block = candidate;
  }
  if (!block) return;
  const text = view.state.sliceDoc(block.from, block.to);
  return { kind: 'callout' as const, items: actionItems('callout', { 'callout:copy': () => copyActionText(text) }) };
}

function dispatchPointer(element: Element, binding: Hotkey, repeat = false, check = false) {
  const node = element.closest<HTMLElement>('a[data-link-hotkeys], .cm-math-rendered, .cm-image-wrap, .md-callout, [role="tab"][data-tab-id]');
  if (!node || node.closest('[hidden],[inert]') || element.closest('.cm-block-controls, .cm-callout-fold, .close, .cm-image-resize-handle')) return false;
  const selected = hasSelection(node);
  if (node.matches('a')) return dispatchContext('link', binding, () => anchorActions(node), repeat, check, selected);
  if (node.dataset.tabId) return dispatchContext('tab', binding, () => tabActions(node.dataset.tabId!), repeat, check);
  if (node.classList.contains('cm-image-wrap')) return dispatchContext('image', binding, () => {
    const view = EditorView.findFromDOM(node);
    return view && imageMenuItems(view, node) || [];
  }, repeat, check, selected);
  const kind = node.classList.contains('cm-math-rendered') ? 'formula' : 'callout';
  return dispatchContext(kind, binding, () => blockActions(node)?.items ?? [], repeat, check, selected);
}

export function dispatchSceneKey(binding: Hotkey, event: KeyboardEvent) {
  if (!(event.target instanceof Element) || !binding.modifiers.length && !/^F\d{1,2}$/.test(binding.key) ||
      useStore.getState().contextMenu || event.target.closest('input,textarea')) return false;
  const hovered = document.querySelectorAll(':hover');
  const node = hovered[hovered.length - 1];
  return !!node && dispatchPointer(node, binding, event.repeat) ||
    dispatchContext('selection', binding, () => selectionActions(event.target as Element), event.repeat, false, true);
}

export function installPointerActions() {
  const handle = (event: MouseEvent) => {
    if (event.defaultPrevented || !(event.target instanceof Element) || !event.detail ||
        event.target.closest('a[data-link-hotkeys], .context-menu, .settings-overlay, [role="dialog"], [data-hotkey-recorder]')) return;
    const binding = mouseBinding(event);
    if (!binding || !dispatchPointer(event.target, binding, false, event.type === 'mousedown')) return;
    event.preventDefault(); event.stopImmediatePropagation();
  };
  const controller = new AbortController();
  for (const type of ['mousedown','click','auxclick'] as const) window.addEventListener(type, handle, { capture: true, signal: controller.signal });
  return () => controller.abort();
}
