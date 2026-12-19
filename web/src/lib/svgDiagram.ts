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

// SVG <use> creates a browser-owned shadow tree. The frame cannot measure its
// labels, and foreignObject inside a definition is not portable across engines.
// Materialize only local formula instances in the already filtered projection.
function expandMathUses(root: Element) {
  const doc = root.ownerDocument;
  const byId = new Map([...root.querySelectorAll('[id]')].map(el => [el.id, el]));
  const targetOf = (use: Element) => {
    const href = use.getAttribute('href') ?? use.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    return href?.startsWith('#') ? byId.get(href.slice(1)) : undefined;
  };
  const containsMath = new Map<Element, boolean>();
  const needsLayout = (target: Element, depth: number): boolean => {
    if (depth > 16 || !['text', 'g', 'symbol', 'svg'].includes(target.localName)) return false;
    if (containsMath.has(target)) return containsMath.get(target)!;
    containsMath.set(target, false);
    const texts = target.localName === 'text' ? [target] : target.querySelectorAll('text');
    for (const text of texts) {
      if (text.hasAttribute('data-shale-math') || /\$[^$\n]+\$/.test(text.textContent ?? '')) {
        containsMath.set(target, true); return true;
      }
    }
    for (const child of target.querySelectorAll('use')) {
      const ref = targetOf(child);
      if (ref && needsLayout(ref, depth + 1)) { containsMath.set(target, true); return true; }
    }
    return false;
  };
  // Bound fan-out as well as depth. Never recursively clone an instance we
  // have already expanded. IDs and paint servers belong to the source tree.
  let budget = 4096;
  const create = (tag: string) => doc.createElementNS(root.namespaceURI, tag);
  const expand = (use: Element, ancestors: Set<Element>): Element | undefined => {
    const target = targetOf(use);
    if (!budget || !target || ancestors.has(target) || ancestors.size >= 16 || !needsLayout(target, 0)) return;
    const size = 1 + target.getElementsByTagName('*').length;
    if (size > budget) { budget = 0; return; }
    budget -= size;
    const group = create('g');
    for (const attr of use.attributes) {
      if (!['href','x','y','width','height'].includes(attr.localName))
        group.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
    const offset = create('g');
    const pos = (name: string) => {
      const value = use.getAttribute(name)?.trim() || '0';
      return Number.isFinite(Number(value)) ? Number(value) + 'px' : value;
    };
    const x = pos('x'), y = pos('y');
    if (![x, y].every(value => /^-?(?:\d+\.?\d*|\.\d+)(?:[a-z]+|%)$/i.test(value))) return;
    offset.setAttribute('style', 'transform:translate(' + x + ', ' + y + ')');
    group.append(offset);
    const viewport = target.localName === 'symbol' || target.localName === 'svg';
    const copy = create(viewport ? 'svg' : target.localName);
    for (const attr of target.attributes) {
      if (attr.localName !== 'id') copy.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
    }
    if (viewport) for (const name of ['width', 'height']) {
      if (use.hasAttribute(name)) copy.setAttribute(name, use.getAttribute(name)!);
    }
    for (const node of target.childNodes) copy.append(node.cloneNode(true));
    for (const el of copy.querySelectorAll('defs,style')) el.remove();
    for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id');
    ancestors.add(target);
    for (const nested of copy.querySelectorAll('use')) {
      const next = expand(nested, ancestors);
      if (next) nested.replaceWith(next);
    }
    ancestors.delete(target);
    offset.append(copy);
    return group;
  };
  const instances = new Map<Element, Element>();
  for (const use of root.querySelectorAll('use')) {
    if (use.closest('defs,symbol,clipPath,mask,pattern,marker')) continue;
    const group = expand(use, new Set());
    if (group) instances.set(use, group);
  }
  for (const [use, group] of instances) use.replaceWith(group);
}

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
  if (root.querySelector('use') && root.querySelector('text')) expandMathUses(root);
  const xml = new XMLSerializer().serializeToString(root);
  const bounds = root.getAttribute('viewBox')?.trim().split(/[ ,]+/).map(Number);
  const ratio = bounds?.length === 4 && bounds[2] > 0 && bounds[3] > 0 && (!root.hasAttribute('width') || root.getAttribute('width') === '100%')
    ? bounds[2] / bounds[3] : undefined;
  return { ratio, labels: !!root.querySelector('text'), xml: root.namespaceURI ? xml : xml.replace(/^<svg\b/, '<svg xmlns="' + namespace + '"') };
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
      cleanup.set(host, mountSvgFrame(host, projection.xml, () => view.requestMeasure(), undefined, projection.ratio));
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
