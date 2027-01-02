import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { equationContext, extractMetadata, footnotes, footnoteFragment, fragmentRange, isGlobalContentTarget, parseLinkTarget, parsePagedReference, isPagedDocumentPath, resolveTarget } from '@shale/markdown-core';
import { contextOf, nonExecutingContext, renderContext, type RenderContext } from './renderContext';
import { followRenderedLink } from './fragmentNavigation';
import { bindLinkActions } from './linkHotkeys';
import { syntaxModel, sourceOf } from './syntaxModel';
import { livePreviewReadonly } from './renderState';
import { RenderLifetime } from './shale/renderLifetime';
import { editFootnote, editFootnoteTarget } from './footnoteEditor';
import { TEXT_EXT_RE } from './media';
import { api } from './api';
import { createLoadingElement } from './loadingElement';
import { localFilePath } from './localFileLinks';

export function bindRenderedLink(anchor: HTMLAnchorElement, view: EditorView, target: string, footnote = false) {
  anchor.href = target; anchor.dataset.previewLink = target;
  if (footnote) anchor.dataset.footnote = 'true';
  bindLinkActions(anchor, intent => {
    if (footnote && anchor.classList.contains('cm-footnote-reference') && intent.disposition === 'current' &&
        !view.state.field(livePreviewReadonly) && editFootnoteTarget(view, target, anchor)) {
      view.plugin(linkPreview)?.close(); return;
    }
    followRenderedLink(view, target, intent);
  });
}

export function mountLinkPreview(host: HTMLElement, context: RenderContext, target: string, editFootnote?: () => void): () => void {
  const document = host.ownerDocument, lifetime = new RenderLifetime(); void lifetime.load();
  let active: RenderLifetime | undefined, pending: RenderLifetime | undefined;
  const resolved = resolveTarget(target, context.sourcePath, context.files());
  const localDocumentPath = context.localDocument && localFilePath(target, context.agentPageId);
  const title = document.createElement('a'); title.className = 'cm-link-preview-header';
  title.textContent = resolved.status === 'resolved' ? resolved.path + (resolved.fragment ? '#' + resolved.fragment : '') : target;
  title.href = target; bindLinkActions(title, intent => context.openLink(target, intent));
  const body = document.createElement('div'); body.className = 'cm-link-preview-body';
  host.append(title);
  if (editFootnote) {
    const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'cm-footnote-edit-button'; edit.textContent = '编辑脚注';
    edit.onclick = editFootnote; host.append(edit);
  }
  host.append(body); body.append(createLoadingElement(document, { size: 'inline', label: '正在加载预览' }));
  lifetime.register(() => { pending?.unload(); active?.unload(); delete body.dataset.renderPending; });
  const mount = (source: string, from: number, model: ReturnType<typeof import('@shale/markdown-core')['analyzeMarkdown']>, scoped: RenderContext) => {
    if (lifetime.signal.aborted) return;
    pending?.unload();
    const render = new RenderLifetime(); void render.load(); pending = render;
    const fragmentHost = document.createElement('div');
    Object.assign(fragmentHost.style, { height: '0', overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none' });
    body.appendChild(fragmentHost); body.dataset.renderPending = 'true';
    render.register(() => fragmentHost.remove());
    const failed = (error: unknown) => {
      if (lifetime.signal.aborted || render.signal.aborted || pending !== render) return;
      render.unload(); pending = undefined; delete body.dataset.renderPending;
      const status = document.createElement('span'); status.setAttribute('role', 'alert'); status.textContent = '预览失败：' + String(error);
      if (!active) body.replaceChildren(status);
      else { body.querySelector(':scope > [role="alert"]')?.remove(); body.appendChild(status); }
    };
    const options = { id: scoped.sourcePath + '#preview', mode: 'reading' as const, sourceFrom: from,
      context: { ...nonExecutingContext(scoped), footnoteBody: true, navigationId: undefined, recordNavigation: undefined },
      equations: equationContext(model, from), mathSource: { model, from }, onError: failed,
      onReady: () => {
        if (lifetime.signal.aborted || render.signal.aborted || pending !== render) return;
        active?.unload(); active = render; pending = undefined;
        fragmentHost.removeAttribute('style');
        for (const node of [...body.childNodes]) if (node !== fragmentHost) node.remove(); delete body.dataset.renderPending;
      },
    };
    try {
      const stop = context.mountFragment?.(fragmentHost, source, options);
      if (!stop) { failed(new Error('Markdown fragment renderer is unavailable')); return; }
      render.register(stop);
    } catch (error) { failed(error); }
  };
  const destination = parseLinkTarget(target);
  const local = !isGlobalContentTarget(target) && (!destination.path || destination.path === context.sourcePath);
  // Published pages are outside the file tree. Resolve their exact path
  // before opening the same read-only preview as an indexed page.
  if (((resolved.status === 'resolved' || resolved.status === 'missing') && isPagedDocumentPath(resolved.path)) ||
      (localDocumentPath && isPagedDocumentPath(localDocumentPath))) {
    // A binary attachment is not a Markdown DocumentSession. Share only the
    // read-only resource, with cancellation and the same per-file appearance.
    void Promise.all([import('./pdf/resource'), import('./pdf/preferences'), import('./mediaFilter'), import('./store')]).then(async ([{ acquirePdfResource }, { pdfDarkPreference }, { bindDarkMedia }, { useStore }]) => {
      if (lifetime.signal.aborted) return;
      const local = localDocumentPath && context.localDocument ? await context.localDocument(localDocumentPath) : undefined;
      const path = local?.path ?? (resolved.status === 'resolved' ? resolved.path : (await api.resolve(target, context.sourcePath)).path);
      if (lifetime.signal.aborted) return;
      if (!path) { body.textContent = '未找到链接目标'; return; }
      const acquired = await acquirePdfResource(path, lifetime.signal, local?.data);
      if (lifetime.signal.aborted) { acquired.release(); return; }
      lifetime.register(acquired.release);
      const canvas = document.createElement('canvas'); canvas.style.cssText = 'max-width:100%;height:auto;filter:var(--embed-filter, none)';
      body.replaceChildren(canvas);
      // Theme changes are observed by bindDarkMedia; preferences remount its binding.
      let stop = () => {};
      const bind = () => { stop(); stop = bindDarkMedia(body, () => pdfDarkPreference(path, useStore.getState().pdfDarkOverrides), () => host); };
      let preferences = useStore.getState().pdfDarkOverrides;
      bind(); lifetime.register(() => stop());
      lifetime.register(useStore.subscribe(state => {
        if (state.pdfDarkOverrides !== preferences) { preferences = state.pdfDarkOverrides; bind(); }
      }));
      const { drawReference } = await import('./pdf/projection');
      const ref = parsePagedReference(path, destination.fragment) ?? { page: 1 };
      await drawReference(acquired.resource, ref, canvas, 420, lifetime.signal);
      canvas.style.height = 'auto';
    }).catch(error => { if (!lifetime.signal.aborted) body.textContent = '预览失败：' + String(error); });
  } else if (resolved.status === 'resolved' && TEXT_EXT_RE.test(resolved.path) && !/\.(md|markdown|board)$/i.test(resolved.path)) {
    // A source preview is literal and non-executing, just like a fenced-code preview.
    void api.read(resolved.path, undefined, lifetime.signal).then(file => {
      if (lifetime.signal.aborted) return;
      const pre = document.createElement('pre'); pre.className = 'text-file-link-preview';
      pre.textContent = file.content.slice(0, 20000); body.replaceChildren(pre);
    }).catch(error => { if (!lifetime.signal.aborted) body.textContent = '预览失败：' + String(error); });
  } else if (local && resolved.status === 'resolved' && context.mathSource) {
    const model = context.mathSource.model, range = fragmentRange(model, destination.fragment);
    if (range) mount(model.text.slice(range.from, range.to), range.from, model, context);
    else body.textContent = '未找到链接目标';
  } else void context.renderEmbed(target, lifetime.signal).then(note => {
    if (lifetime.signal.aborted) return;
    if (!note) { body.textContent = '未找到笔记或链接目标'; return; }
    let painted: { path: string; source: string; from: number; revision?: string } | undefined;
    const paint = () => {
      if (lifetime.signal.aborted) return;
      const data = note.read();
      if (!data?.mathSource) {
        pending?.unload(); pending = undefined; active?.unload(); active = undefined;
        painted = undefined; delete body.dataset.renderPending; body.textContent = '未找到链接目标'; return;
      }
      const revision = data.equations?.revision;
      if (painted && painted.path === note.context.sourcePath && painted.source === data.source &&
          painted.from === data.from && painted.revision === revision) return;
      painted = { path: note.context.sourcePath, source: data.source, from: data.from, revision };
      mount(data.source, data.from, data.mathSource.model, { ...note.context, mountFragment: context.mountFragment });
    };
    lifetime.register(note.subscribe(paint)); paint();
  }).catch(error => { if (!lifetime.signal.aborted) body.textContent = '预览失败：' + String(error); });
  return () => lifetime.unload();
}

export class LinkPreviewPopover {
  popup?: HTMLElement; dispose?: () => void;
  timer?: ReturnType<typeof setTimeout>; closing?: ReturnType<typeof setTimeout>;
  element?: HTMLElement; target?: string;
  schedule(element: HTMLElement, target: string, context: RenderContext, editFootnote?: () => void, stillHovered?: () => boolean) {
    clearTimeout(this.closing);
    if (this.element === element && this.target === target && (this.popup || this.timer)) return;
    this.close(); this.element = element; this.target = target;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (stillHovered && !stillHovered()) { this.close(); return; }
      this.show(element, target, context, editFootnote);
    }, 300);
  }
  show(element: HTMLElement, target: string, context: RenderContext, editFootnote?: () => void) {
    const box = element.getBoundingClientRect();
    if (!element.isConnected || element.closest('[hidden]') || box.bottom < 0 || box.top > window.innerHeight) return;
    const popup = document.createElement('div'); popup.className = 'cm-link-preview'; popup.setAttribute('role', 'dialog'); popup.setAttribute('aria-label', '链接预览');
    popup.style.position = 'fixed'; popup.style.zIndex = '1200';
    popup.onmouseenter = () => clearTimeout(this.closing); popup.onmouseleave = () => this.leave();
    popup.addEventListener('click', event => { if ((event.target as Element).closest('a')) queueMicrotask(this.close); }, true);
    document.body.append(popup); this.popup = popup; this.dispose = mountLinkPreview(popup, context, target, editFootnote);
    const rect = element.getBoundingClientRect();
    popup.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - Math.min(480, window.innerWidth - 16) - 8)) + 'px';
    const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 260));
    popup.style.top = top + 'px'; popup.style.maxHeight = Math.min(440, window.innerHeight - top - 8) + 'px';
    document.addEventListener('keydown', this.key); document.addEventListener('pointerdown', this.outside, true); window.addEventListener('blur', this.close);
    document.addEventListener('scroll', this.scroll, true);
  }
  contains(node: Node | null) { return !!node && !!this.popup?.contains(node); }
  leave() { clearTimeout(this.timer); this.timer = undefined; clearTimeout(this.closing); this.closing = setTimeout(this.close, 180); }
  key = (event: KeyboardEvent) => { if (event.key === 'Escape') this.close(); };
  outside = (event: PointerEvent) => { if (!this.contains(event.target as Node) && !this.element?.contains(event.target as Node)) this.close(); };
  scroll = (event: Event) => { if (!this.contains(event.target as Node)) this.close(); };
  close = () => {
    clearTimeout(this.timer); clearTimeout(this.closing); this.timer = undefined;
    this.dispose?.(); this.dispose = undefined; this.popup?.remove(); this.popup = undefined; this.element = undefined; this.target = undefined;
    document.removeEventListener('keydown', this.key); document.removeEventListener('pointerdown', this.outside, true); window.removeEventListener('blur', this.close);
    document.removeEventListener('scroll', this.scroll, true);
  };
}

// posAtCoords returns a caret boundary, even over line padding or a replaced
// widget. Only accept a visible character on either side of that boundary.
function sourceCharacter(view: EditorView, point: { x: number; y: number }) {
  const pos = view.posAtCoords(point);
  if (pos === null) return;
  for (const index of [pos, pos - 1]) {
    if (index < 0 || index >= view.state.doc.length) continue;
    const box = view.coordsForChar(index);
    if (box && point.x >= box.left && point.x < box.right && point.y >= box.top && point.y < box.bottom) return index;
  }
}

export const linkPreview = ViewPlugin.fromClass(class {
  point?: { x: number; y: number };
  popover = new LinkPreviewPopover();
  constructor(readonly view: EditorView) {
    view.dom.addEventListener('mouseover', this.over);
    view.dom.addEventListener('mousemove', this.move);
    view.dom.addEventListener('mouseout', this.out);
    document.addEventListener('keydown', this.key); document.addEventListener('keyup', this.key);
    window.addEventListener('blur', this.close);
  }
  move = (event: MouseEvent) => {
    // Same-line source text can share one DOM element. Track coordinates
    // without scanning the document on every mousemove.
    if ((event.target as Element).closest('.cm-editor') === this.view.dom)
      this.point = { x: event.clientX, y: event.clientY };
  };
  over = (event: MouseEvent) => {
    if ((event.target as Element).closest('.cm-editor') !== this.view.dom) return;
    this.point = { x: event.clientX, y: event.clientY };
    this.schedule(event.ctrlKey || event.metaKey);
  };
  hit() {
    if (!this.point) return;
    const { x, y } = this.point;
    const hit = this.view.dom.ownerDocument.elementFromPoint(x, y);
    if (!hit || hit.closest('.cm-editor') !== this.view.dom || hit.closest('.cm-image-wrap,[data-image-reference]')) return;
    const anchor = hit.closest<HTMLElement>('[data-preview-link]');
    if (anchor?.dataset.previewLink) return { element: anchor, target: anchor.dataset.previewLink, footnote: !!anchor.dataset.footnote };
    if (!(hit instanceof HTMLElement) || !hit.closest('.cm-line') || !this.view.contentDOM.contains(hit)) return;
    const pos = sourceCharacter(this.view, this.point);
    if (pos === undefined) return;
    const model = this.view.state.field(syntaxModel);
    for (const [from, note] of footnotes(model).references) {
      if (from <= pos && note.references.some(ref => ref.from === from && pos < ref.to))
        return { element: hit, target: '#' + footnoteFragment(note), footnote: true };
    }
    const link = extractMetadata(model).linkOccurrences.find(link => pos >= link.from && pos < link.to);
    if (link) return { element: hit, target: link.target, footnote: false };
  }
  schedule(modifier: boolean) {
    const current = this.hit();
    if (!current || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(current.target)) { this.popover.leave(); return; }
    const { element, target, footnote } = current;
    if (!footnote && !modifier && !this.view.state.field(livePreviewReadonly)) { this.popover.close(); return; }
    const source = sourceOf(this.view.state);
    const fragment = parseLinkTarget(target).fragment;
    const note = target.startsWith('#') ? footnotes(source.model).notes.find(note => footnoteFragment(note) === fragment) : undefined;
    this.popover.schedule(element, target, { ...contextOf(this.view), mathSource: source },
      note ? () => { this.close(); editFootnote(this.view, note.id); } : undefined,
      () => {
        const active = this.hit();
        return active?.element === element && active.target === target;
      });
  }
  out = (event: MouseEvent) => {
    this.point = undefined;
    if (!this.popover.contains(event.relatedTarget as Node)) this.popover.leave();
  };
  key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { this.close(); return; }
    if (!event.repeat && this.point && (event.key === 'Meta' || event.key === 'Control')) this.schedule(event.ctrlKey || event.metaKey);
  };
  close = () => { this.popover.close(); this.point = undefined; };
  update(update: ViewUpdate) {
    if (update.docChanged || update.startState.facet(renderContext) !== update.state.facet(renderContext)) this.close();
  }
  destroy() {
    this.close(); this.view.dom.removeEventListener('mouseover', this.over); this.view.dom.removeEventListener('mouseout', this.out);
    this.view.dom.removeEventListener('mousemove', this.move);
    document.removeEventListener('keydown', this.key); document.removeEventListener('keyup', this.key);
    window.removeEventListener('blur', this.close);
  }
});
