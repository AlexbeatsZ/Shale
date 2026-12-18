import { WidgetType, type EditorView } from '@codemirror/view';
import type { SourceSpan } from '@shale/markdown-core';
import { blockControls } from './blockControls';
import { mountSvgFrame } from './htmlAttachment';
import { bindDarkMedia } from './mediaFilter';
import { sourceButton } from './sourceControls';

const namespace = 'http://www.w3.org/2000/svg';
const staticElements = new Set([
  'svg', 'title', 'desc', 'g', 'defs', 'use', 'symbol', 'view', 'path', 'rect', 'circle', 'line', 'ellipse',
  'polygon', 'polyline', 'text', 'textPath', 'tspan', 'marker', 'linearGradient', 'radialGradient', 'stop',
  'pattern', 'mask', 'clipPath', 'style', 'filter', 'feGaussianBlur', 'feDropShadow', 'feOffset', 'feBlend',
  'feComposite', 'feColorMatrix', 'feFlood', 'feMerge', 'feMergeNode',
]);
const localReference = /^#[\w:.-]+$/u;
const unsafeStyle = (value: string) =>
  /@|\\|\/\*|animation|transition|url\s*\(|image-set\s*\(/i.test(value.replace(/url\(\s*(['"]?)#[\w:.-]+\1\s*\)/gi, ''));

/** Keep vector geometry and internal paint servers only. Never mount author
 * elements in the editor document. */
function staticSvg(code: string) {
  if (/<!(?:doctype|entity)\b|<\?(?!xml\s)/i.test(code)) return;
  const doc = new DOMParser().parseFromString(code, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || (root.namespaceURI && root.namespaceURI !== namespace) || doc.querySelector('parsererror')) return;
  for (const element of doc.querySelectorAll('*')) {
    if (element.namespaceURI !== root.namespaceURI || !staticElements.has(element.localName) ||
        (element.localName === 'style' && unsafeStyle(element.textContent ?? ''))) {
      element.remove();
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.localName.toLowerCase();
      if (/^on|^(?:src|base)$/i.test(name) || (name === 'href' && !localReference.test(attribute.value)) ||
          (name !== 'data-shale-math' && unsafeStyle(attribute.value))) element.removeAttributeNode(attribute);
    }
  }
  const xml = new XMLSerializer().serializeToString(root);
  return { labels: !!root.querySelector('text'), xml: root.namespaceURI ? xml : xml.replace(/^<svg\b/, '<svg xmlns="' + namespace + '"') };
}

/** Only opt in local drawings with TeX or an explicit Shale marker. The
 * original image retains sizing, drag/resize and lightbox hit testing. */
export function bindSvgAttachment(host: HTMLElement, image: HTMLImageElement) {
  const url = new URL(image.src, host.ownerDocument.baseURI);
  if (url.origin !== host.ownerDocument.location.origin || url.pathname !== '/api/files/content' ||
      !/\.svg$/i.test(url.searchParams.get('path') ?? '') || url.searchParams.get('raw') !== '1') return () => {};
  const abort = new AbortController();
  let release: (() => void) | undefined;
  void fetch(url, { signal: abort.signal }).then(async response => {
    if (!response.ok) return;
    const code = await response.text();
    if (abort.signal.aborted || !/data-shale-(?:diagram|math)|\$[^$\n]+\$/.test(code)) return;
    const drawing = staticSvg(code);
    if (drawing?.labels) release = mountSvgFrame(host, drawing.xml, () => {}, image);
  }).catch(() => { /* The image owns missing-file feedback. */ });
  return () => { abort.abort(); release?.(); };
}

const cleanup = new WeakMap<HTMLElement, () => void>();
export class SvgDiagramWidget extends WidgetType {
  constructor(readonly code: string, readonly range: SourceSpan) { super(); }
  eq(other: SvgDiagramWidget) {
    return other.code === this.code && other.range.from === this.range.from && other.range.to === this.range.to;
  }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const host = doc.createElement('div');
    host.className = 'cm-svg-diagram';
    const fallback = () => {
      const pre = doc.createElement('pre'); pre.textContent = this.code;
      host.prepend(pre);
    };
    const projection = staticSvg(this.code);
    if (projection?.labels) {
      cleanup.set(host, mountSvgFrame(host, projection.xml, () => view.requestMeasure()));
    } else if (projection) {
      const image = doc.createElement('img');
      image.alt = 'SVG';
      image.onload = () => view.requestMeasure();
      image.onerror = () => { image.remove(); fallback(); view.requestMeasure(); };
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(projection.xml);
      host.append(image);
      const release = bindDarkMedia(host, () => true);
      cleanup.set(host, () => { image.onload = image.onerror = null; release(); });
    } else fallback();
    host.append(blockControls(view, { range: () => this.range, kind: 'code' },
      view.state.readOnly ? undefined : sourceButton(view, this.range, 'SVG')));
    return host;
  }
  destroy(dom: HTMLElement) {
    cleanup.get(dom)?.(); cleanup.delete(dom);
  }
}
