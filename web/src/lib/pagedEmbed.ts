import { WidgetType, type EditorView } from '@codemirror/view';
import { resolveTarget, type PagedReference } from '@shale/markdown-core';
import { acquirePdfResource, PdfResource } from './pdf/resource';
import { drawReference } from './pdf/projection';
import { pdfDarkPreference } from './pdf/preferences';
import { bindDarkMedia } from './mediaFilter';
import { contextOf } from './renderContext';
import { createLoadingElement } from './loadingElement';
import { RenderLifetime } from './shale/renderLifetime';
import { useStore } from './store';
import { localFilePath } from './localFileLinks';

const mounts = new WeakMap<HTMLElement, RenderLifetime>();

// Recycling a page must not replace a full sheet with a one-line spinner.
const pageRatios = new WeakMap<EditorView, Map<string, string>>();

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
      const local = context.localDocument && localFilePath(this.target, context.agentPageId);
      let path: string;
      let localData: Uint8Array | undefined;
      if (local && /\.(?:pdf|pptx?)$/i.test(local)) {
        const document = await context.localDocument!(local);
        path = document.path; localData = document.data;
      } else {
        const resolved = resolveTarget(this.target, this.source, this.files());
        if (resolved.status !== 'resolved') throw Error(resolved.status === 'ambiguous' ? '有多个同名文件，请填写完整路径' : '找不到原文');
        path = resolved.path;
      }
      host.dataset.pagedSource = path;
      let ratios = pageRatios.get(view);
      if (!ratios) pageRatios.set(view, ratios = new Map());
      const key = JSON.stringify([path, this.reference]);
      const wholePage = !this.reference.object && !this.reference.rect;
      host.style.aspectRatio = ratios.get(key) ?? (wholePage ? ratios.get(path) ?? '4 / 3' : '');
      host.title = this.alt || path + ' · 第 ' + this.reference.page + ' 页';
      const enabled = () => pdfDarkPreference(path, useStore.getState().pdfDarkOverrides);
      let stop = bindDarkMedia(host, enabled);
      lifetime.register(() => stop());
      lifetime.register(useStore.subscribe((state, previous) => {
        if (state.pdfDarkOverrides[path] !== previous.pdfDarkOverrides[path]) {
          stop(); stop = bindDarkMedia(host, enabled);
        }
      }));
      const acquired = await acquirePdfResource(path, lifetime.signal, localData);
      try {
        if (!this.reference.object && !ratios.has(key)) {
          const { resource } = acquired;
          const ratio = resource instanceof PdfResource
            ? await resource.withPage(this.reference.page, async page => {
              const box = page.getViewport({ scale: 1 });
              return box.height / box.width;
            }) : resource.pageRatio;
          lifetime.assertActive();
          if (ratio) {
            const rect = this.reference.rect;
            host.style.aspectRatio = String((rect ? rect[2] / rect[3] : 1) / ratio);
            ratios.set(key, host.style.aspectRatio);
            if (wholePage) ratios.set(path, host.style.aspectRatio);
            view.requestMeasure();
          }
        }
        const canvas = doc.createElement('canvas');
        await drawReference(acquired.resource, this.reference, canvas, 1280, lifetime.signal);
        lifetime.assertActive();
        canvas.removeAttribute('style');
        canvas.addEventListener('click', event => {
          event.preventDefault();
          context.openLink(this.target, { source: view });
        });
        ratios.set(key, canvas.width + ' / ' + canvas.height);
        host.style.aspectRatio = '';
        status.replaceWith(canvas);
        lifetime.register(() => { canvas.width = canvas.height = 0; });
      } finally { acquired.release(); }
    })().catch(error => {
      if (lifetime.signal.aborted) return;
      host.style.aspectRatio = '';
      host.dataset.renderError = 'paged-document';
      status.replaceWith(this.target + ' · ' + (error instanceof Error ? error.message : String(error)));
    }).finally(() => {
      if (!lifetime.signal.aborted) { delete host.dataset.renderPending; view.requestMeasure(); }
    });
    return host;
  }
  destroy(dom: HTMLElement) { mounts.get(dom)?.unload(); mounts.delete(dom); }
}
