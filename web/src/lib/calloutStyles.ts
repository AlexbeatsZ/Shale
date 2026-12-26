import type { IconNode } from 'lucide';
import { CALLOUT_SLOT, calloutIconSvg, pinnedCalloutIcon } from './callouts';
import { iconPaths } from './icons';
import { refreshBlockViews } from './blocks/model';
import { calloutTypeDefinition } from '@shale/markdown-core';
import { calloutConfigurationSnapshot, subscribeCalloutConfiguration } from './calloutConfiguration';

/**
 * Callout color/icon resolved through the Shale CSS contract:
 *
 *   .callout[data-callout="definition"] { --callout-color: 139, 92, 246; --callout-icon: lucide-book-open; }
 *
 * Native callouts deliberately do not carry the `.callout` class (Vault themes
 * restyle that class; see docs/design/callout-lists.md), so a hidden probe
 * element with that class reads the cascade instead. App CSS, Vault themes and
 * snippets all apply in their normal order. Unset values fall back to the
 * built-in slot tables in callouts.ts.
 */
export interface CalloutStyle { color: string; icon: string; label: string }

const cache = new Map<string, CalloutStyle>();
let probeRoot: HTMLElement | undefined;
let canvas: CanvasRenderingContext2D | null | undefined;
let lucide: Record<string, IconNode> | undefined;
let lucideLoading = false;
let watching = false;
let scheduled = false;

function fallback(type: string): CalloutStyle {
  const slot = Object.hasOwn(CALLOUT_SLOT, type) ? CALLOUT_SLOT[type] : 'default';
  return { color: `var(--callout-${slot})`, icon: calloutIconSvg(slot), label: calloutTypeDefinition(calloutConfigurationSnapshot().configuration, type).label };
}

export function calloutStyle(type: string): CalloutStyle {
  const known = cache.get(type);
  if (known) return known;
  if (typeof document === 'undefined' || !document.body) return fallback(type);
  watch();
  const style = resolve(type);
  cache.set(type, style);
  return style;
}

function themeClass(): string {
  const host = document.querySelector<HTMLElement>('.theme-light:not(.callout-style-probe), .theme-dark:not(.callout-style-probe)');
  return host?.classList.contains('theme-dark') ? 'theme-dark' : 'theme-light';
}

function root(): HTMLElement {
  if (!probeRoot) {
    probeRoot = document.createElement('div');
    probeRoot.setAttribute('aria-hidden', 'true');
    probeRoot.style.display = 'none';
  }
  probeRoot.className = 'callout-style-probe ' + themeClass();
  if (probeRoot.parentElement !== document.body) document.body.append(probeRoot);
  return probeRoot;
}

function resolve(type: string): CalloutStyle {
  const base = fallback(type);
  const probe = document.createElement('div');
  probe.className = 'callout';
  probe.dataset.callout = type;
  const definition = calloutTypeDefinition(calloutConfigurationSnapshot().configuration, type);
  if (definition.color) probe.style.setProperty('--callout-color', definition.color);
  root().append(probe);
  const computed = getComputedStyle(probe);
  const color = rgbTriplet(computed.getPropertyValue('--callout-color'));
  const icon = iconSvg(definition.icon ?? computed.getPropertyValue('--callout-icon'));
  probe.remove();
  return { color: color ?? base.color, icon: icon ?? base.icon, label: definition.label };
}

/** Accepts Shale's `r, g, b` triplet and any CSS color (`rgb(...)`, `#hex`, names). */
export function rgbTriplet(value: string): string | undefined {
  const v = value.trim();
  if (!v) return undefined;
  const triplet = v.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
  if (triplet) return triplet.slice(1, 4).join(', ');
  if (typeof CSS === 'undefined' || !CSS.supports('color', v)) return undefined;
  if (canvas === undefined) {
    const element = document.createElement('canvas'); element.width = element.height = 1;
    canvas = element.getContext('2d', { willReadFrequently: true });
  }
  if (!canvas) return undefined;
  canvas.clearRect(0, 0, 1, 1);
  canvas.fillStyle = '#000';
  canvas.fillStyle = v;
  canvas.fillRect(0, 0, 1, 1);
  const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
  return `${r}, ${g}, ${b}`;
}

function unquote(value: string): string {
  const v = value.trim();
  return /^(['"]).*\1$/s.test(v) ? v.slice(1, -1).replace(/\\(["'\\])/g, '$1') : v;
}

const SVG_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/** `lucide-name`, bare `name`, or inline `<svg>` markup; undefined when unresolved. */
function iconSvg(raw: string): string | undefined {
  const value = unquote(raw);
  if (!value || value === 'none') return undefined;
  if (value.startsWith('<svg')) return sanitizeSvg(value);
  const name = value.replace(/^lucide-/, '').toLowerCase();
  if (!/^[a-z0-9-]+$/.test(name)) return undefined;
  const pinned = pinnedCalloutIcon(name);
  if (pinned) return pinned;
  const node = lucide?.[pascal(name)];
  if (node) return `<svg ${SVG_ATTRS} data-lucide="${name}">${node.map(([tag, attrs]) =>
    `<${tag}${Object.entries(attrs).map(([key, val]) => ` ${key}="${escapeAttr(String(val))}"`).join('')}/>`).join('')}</svg>`;
  if (iconPaths[name]) return `<svg ${SVG_ATTRS} data-lucide="${name}">${iconPaths[name]}</svg>`;
  if (!lucide) loadLucide();
  return undefined;
}

function pascal(name: string): string {
  return name.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('');
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse',
  'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath',
]);
const ALLOWED_SVG_ATTRS = new Set([
  'xmlns', 'viewbox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap',
  'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'stroke-opacity',
  'fill-opacity', 'fill-rule', 'clip-rule', 'opacity', 'transform', 'd', 'cx', 'cy', 'r', 'rx', 'ry',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'offset', 'stop-color', 'stop-opacity', 'id',
  'gradientunits', 'gradienttransform', 'preserveaspectratio', 'class', 'aria-hidden', 'focusable',
]);

function sanitizeSvg(markup: string): string | undefined {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (svg.localName !== 'svg' || doc.querySelector('parsererror')) return undefined;
  const cleanNode = (node: Element): Element | null => {
    const tag = node.localName.toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tag)) return null;
    const out = document.createElementNS(SVG_NS, node.localName);
    for (const attr of [...node.attributes]) {
      const name = attr.name.toLowerCase();
      if (!ALLOWED_SVG_ATTRS.has(name)) continue;
      const val = attr.value.trim();
      // Reject url(...) references except internal #id fragments.
      if (/url\s*\(/i.test(val) && !/^url\(\s*#[\w-]+\s*\)$/i.test(val)) continue;
      out.setAttribute(attr.name, attr.value);
    }
    for (const child of [...node.children]) {
      const cleaned = cleanNode(child);
      if (cleaned) out.appendChild(cleaned);
    }
    return out;
  };
  const safe = cleanNode(svg);
  return safe?.outerHTML;
}

function loadLucide() {
  if (lucideLoading) return;
  lucideLoading = true;
  void import('lucide').then(module => {
    lucide = module.icons as Record<string, IconNode>;
    invalidate();
  }).catch(error => console.error('Lucide icons failed to load', error));
}

/** Re-resolve every seen type after theme/stylesheet changes; refresh editors only on a real change. */
function invalidate() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    let changed = false;
    for (const [type, before] of cache) {
      const after = resolve(type);
      if (after.color !== before.color || after.icon !== before.icon || after.label !== before.label) { cache.set(type, after); changed = true; }
    }
    if (changed) refreshBlockViews();
  });
}

function watch() {
  if (watching) return;
  watching = true;
  subscribeCalloutConfiguration(invalidate);
  // Theme class switches: App mirrors the theme onto body; harnesses use one wrapper.
  // Only these elements are observed, never the editor subtree.
  const themes = new MutationObserver(invalidate);
  const host = document.querySelector('.theme-light, .theme-dark');
  for (const element of new Set([document.body, host ?? document.body])) {
    themes.observe(element, { attributes: true, attributeFilter: ['class'] });
  }
  // Added/removed/edited stylesheets: plugins, Vault themes and CSS snippets.
  new MutationObserver(invalidate).observe(document.head,
    { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'media', 'disabled'] });
  document.addEventListener('load', event => {
    if (event.target instanceof HTMLLinkElement || event.target instanceof HTMLStyleElement) invalidate();
  }, true);
}
