import { WidgetType, type EditorView } from '@codemirror/view';
import { resolveTarget, type PagedReference } from '@shale/markdown-core';
import { acquirePdfResource } from './pdf/resource';
import { drawReference } from './pdf/projection';
import { pdfDarkPreference } from './pdf/preferences';
import { bindDarkMedia } from './mediaFilter';
import { contextOf } from './renderContext';
import { createLoadingElement } from './loadingElement';
import { RenderLifetime } from './shale/renderLifetime';
import { useStore } from './store';

const mounts = new WeakMap<HTMLElement, RenderLifetime>();

export class PagedEmbedWidget extends WidgetType {
  constructor(readonly target: string, readonly alt: string, readonly reference: PagedReference, readonly files: () => string[], readonly source: string) { super(); }
  eq(other: PagedEmbedWidget) { return other.files === this.files && other.source === this.source && other.target === this.target && other.alt === this.alt; }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument, context = contextOf(view);
    const host = doc.createElement('span'), lifetime = new RenderLifetime();
    mounts.set(host, lifetime);
    host.className = 'cm-paged-embed';
    host.dataset.pagedPage = String(this.reference.page);
    if (this.reference.rect) host.dataset.pagedRect = this.reference.rect.join(',');
    if (this.reference.object) host.dataset.pagedObject = this.reference.object;
    host.dataset.renderPending = 'true';
    const status = createLoadingElement(doc, { size: 'inline', label: '引用' });
    host.append(status);
    void (async () => {
      const resolved = resolveTarget(this.target, this.source, this.files());
      if (resolved.status !== 'resolved') throw Error(resolved.status === 'ambiguous' ? '有多个同名文件，请填写完整路径' : '找不到原文');
      const path = resolved.path;
      host.dataset.pagedSource = path;
      host.title = this.alt || path + ' · 第 ' + this.reference.page + ' 页';
      const enabled = () => pdfDarkPreference(path, useStore.getState().pdfDarkOverrides);
      let stop = bindDarkMedia(host, enabled);
      lifetime.register(() => stop());
      lifetime.register(useStore.subscribe((state, previous) => {
        if (state.pdfDarkOverrides[path] !== previous.pdfDarkOverrides[path]) {
          stop(); stop = bindDarkMedia(host, enabled);
        }
      }));
      const acquired = await acquirePdfResource(path, lifetime.signal);
      try {
        const canvas = doc.createElement('canvas');
        await drawReference(acquired.resource, this.reference, canvas, 1280, lifetime.signal);
        lifetime.assertActive();
        canvas.removeAttribute('style');
        canvas.addEventListener('click', event => {
          event.preventDefault();
          context.openLink(this.target, { source: view });
        });
        status.replaceWith(canvas);
        lifetime.register(() => { canvas.width = canvas.height = 0; });
      } finally { acquired.release(); }
    })().catch(error => {
      if (lifetime.signal.aborted) return;
      host.dataset.renderError = 'paged-document';
      status.replaceWith(this.target + ' · ' + (error instanceof Error ? error.message : String(error)));
    }).finally(() => {
      if (!lifetime.signal.aborted) { delete host.dataset.renderPending; view.requestMeasure(); }
    });
    return host;
  }
  destroy(dom: HTMLElement) { mounts.get(dom)?.unload(); mounts.delete(dom); }
}
