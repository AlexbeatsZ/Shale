import { WidgetType, type EditorView } from '@codemirror/view';
import type { SourceSpan } from '@shale/markdown-core';
import { blockControls } from './blockControls';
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

/** Keep vector geometry and internal paint servers only. The browser always
 * decodes the result as a standalone image, never as a live subtree. */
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
          unsafeStyle(attribute.value)) element.removeAttributeNode(attribute);
    }
  }
  const xml = new XMLSerializer().serializeToString(root);
  return root.namespaceURI ? xml : xml.replace(/^<svg\b/, '<svg xmlns="' + namespace + '"');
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
    const xml = staticSvg(this.code);
    if (xml) {
      const image = doc.createElement('img');
      image.alt = 'SVG';
      image.onload = () => view.requestMeasure();
      image.onerror = () => { image.remove(); fallback(); view.requestMeasure(); };
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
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
