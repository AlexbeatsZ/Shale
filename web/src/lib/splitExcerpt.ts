import { EditorView } from '@codemirror/view';
import { actionItems, excerptId } from './contextActions';
import { useStore, viewKey } from './store';
import { isPaneId, otherPane } from './workspacePane';
import { documents } from './documents';
import { readingExcerpt, renderedSource } from './excerptSource';
import { writingOperation } from './writing/editing';

function paneOf(element: Element) {
  const pane = element.closest<HTMLElement>('.editor-area > .pane[data-view-id]')?.dataset.viewId;
  return pane && isPaneId(pane) ? pane : undefined;
}

/** Never use the active editor or a path lookup. Two visible tabs can share a file. */
export function excerptDestination(source: Element) {
  const state = useStore.getState(), pane = paneOf(source);
  if (!pane || !state.panes.split.path || state.vaultSessionStale || source.closest('[hidden], [inert]')) return;
  const opposite = otherPane(pane), path = state.panes[opposite].path;
  if (!path) return;
  const hosts = source.closest('.editor-area')!.querySelectorAll<HTMLElement>(
    ':scope > .pane[data-view-id="' + opposite + '"] .cm-host:not(.markdown-embedded-view) > .cm-editor');
  const editor = [...hosts].find(host => host.closest<HTMLElement>('[data-document-id]')?.dataset.documentId === path
    && !host.closest('[hidden], [inert], [aria-hidden="true"], .agent-page'));
  const view = editor && EditorView.findFromDOM(editor);
  const session = documents.get(path);
  if (!view || view.composing || view.state.readOnly || !session || session.snapshot.locked || session.snapshot.conflict) return;
  return { view, session, sourceKey: viewKey(state, pane), key: viewKey(state, opposite) };
}

export function excerptItems(source: Element, text: string) {
  const dest = text && excerptDestination(source);
  if (!dest) return [];
  const { view, session } = dest;
  const captured = view.state, version = session.snapshot.version;
  // Menu focus can collapse a read-only DOM selection. Keep its direction and
  // endpoints, and only restore them if the source still owns the interaction.
  const selection = document.getSelection();
  const owner = source.closest('.agent-page') ?? source;
  const range = selection && !selection.isCollapsed && selection.anchorNode && selection.focusNode &&
    owner.contains(selection.anchorNode) && owner.contains(selection.focusNode) && source.closest('.is-reading-mode, .pdf-pages, .virtual-pdf-pages')
    ? { anchor: selection.anchorNode, start: selection.anchorOffset, head: selection.focusNode, end: selection.focusOffset } : null;
  return actionItems('selection', { [excerptId]: () => {
    const current = excerptDestination(source);
    const notify = useStore.getState().notify;
    if (!current || current.view !== view || current.key !== dest.key || current.sourceKey !== dest.sourceKey ||
        current.session !== session || session.snapshot.version !== version || view.state.doc !== captured.doc ||
        !view.state.selection.eq(captured.selection) || captured.doc.toString() !== session.snapshot.text) {
      notify('分屏或目标光标已改变，请重新选择'); return;
    }
    const from = captured.selection.main.head, insert = captured.toText(text);
    view.dispatch({ changes: { from, insert }, selection: { anchor: from + insert.length },
      annotations: writingOperation.of('paste'), userEvent: 'input.paste', scrollIntoView: true });
    if (view.state.doc === captured.doc) notify('另一页当前无法编辑');
    if (range && selection) requestAnimationFrame(() => {
      if (selection.isCollapsed && range.anchor.isConnected && range.head.isConnected &&
          (document.activeElement === document.body || owner.contains(document.activeElement)) &&
          range.start <= (range.anchor.nodeValue?.length ?? range.anchor.childNodes.length) &&
          range.end <= (range.head.nodeValue?.length ?? range.head.childNodes.length))
        selection.setBaseAndExtent(range.anchor, range.start, range.head, range.end);
    });
  } });
}

export function selectedText(view: EditorView) {
  if (!view.state.readOnly) return view.state.selection.ranges.filter(range => !range.empty)
    .map(range => renderedSource(view.state, range.from, range.to)).join('\n');
  const selection = document.getSelection();
  return selection?.rangeCount && !selection.isCollapsed ? readingExcerpt(view, selection) : '';
}

export function pagedSelection(target: Element) {
  const selection = document.getSelection();
  if (!selection?.anchorNode || !selection.focusNode || selection.isCollapsed) return;
  const layer = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('.pdf-text-layer');
  const source = layer(selection.anchorNode)?.closest('.pdf-pages, .virtual-pdf-pages');
  if (!source || layer(selection.focusNode)?.closest('.pdf-pages, .virtual-pdf-pages') !== source ||
      target.closest('.pane') && !source.contains(target) && !target.contains(source)) return;
  const text = selection.toString();
  return { text, items: excerptItems(source, text) };
}

export function selectionActions(target: Element) {
  const paged = pagedSelection(target);
  if (paged) return paged.items;
  const anchor = document.getSelection()?.anchorNode;
  const origin = anchor instanceof Element ? anchor : anchor?.parentElement;
  const view = (target instanceof HTMLElement && EditorView.findFromDOM(target)) || (origin instanceof HTMLElement && EditorView.findFromDOM(origin));
  if (!view || view.composing || view.dom.closest('.agent-draft') ||
      !view.state.readOnly && !view.hasFocus || target.closest('.pane') && target.closest('.pane') !== view.dom.closest('.pane')) return [];
  return excerptItems(view.dom, selectedText(view));
}
