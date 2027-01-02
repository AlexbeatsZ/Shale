import { agentPage, analyzeMarkdown, type DocumentSnapshot, type MarkdownModel } from '@shale/markdown-core';
import { mountAgentPrintDocument } from '../components/AgentPrintDocument';
import { mountMarkdownFragment } from '../components/MarkdownFragment';
import { nonExecutingContext, type RenderContext } from './renderContext';
import { isBoard } from './board';
import { mountPrintBoard } from './printBoard';
import { RenderLifetime } from './shale/renderLifetime';

type PrintOptions = {
  document?: Document;
  signal?: AbortSignal;
  timeoutMs?: number;
  analysis?: MarkdownModel;
};

export interface PreparedPrintDocument {
  frame: HTMLIFrameElement;
  html: string;
  backgroundColor: string;
  dispose: () => void;
}

function rgbToHex(color: string, fallback: string): string {
  const match = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
  if (!match) return fallback;
  if (match[4] !== undefined && parseFloat(match[4]) === 0) return fallback;
  const hex = match.slice(1, 4).map(value => Math.max(0, Math.min(255, Math.round(Number(value)))).toString(16).padStart(2, '0')).join('');
  return '#' + hex;
}

function resolvePageBackground(win: Window, host: HTMLElement, isDark: boolean): string {
  const fallback = isDark ? '#1e1e1e' : '#ffffff';
  const target = host.classList.contains('print-board') ? host : host.querySelector<HTMLElement>('.agent-page, .markdown-source-view') ?? host;
  const direct = rgbToHex(win.getComputedStyle(target).backgroundColor, '');
  if (direct) return direct;
  const probe = target.ownerDocument.createElement('div');
  probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;background:var(--background-primary);';
  target.appendChild(probe);
  const resolved = rgbToHex(win.getComputedStyle(probe).backgroundColor, fallback);
  probe.remove();
  return resolved;
}

async function blobUrlToDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string | null>(resolve => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function freezeDynamicMedia(liveRoot: HTMLElement, frozenRoot: HTMLElement): Promise<void> {
  // Match the image lists before replacing canvases with additional images.
  const frozenImages = [...frozenRoot.querySelectorAll<HTMLImageElement>('img')];
  const liveCanvases = [...liveRoot.querySelectorAll('canvas')];
  const frozenCanvases = [...frozenRoot.querySelectorAll('canvas')];
  for (let i = 0; i < liveCanvases.length && i < frozenCanvases.length; i++) {
    const live = liveCanvases[i], target = frozenCanvases[i];
    try {
      const dataUrl = live.toDataURL('image/png');
      const img = frozenRoot.ownerDocument.createElement('img');
      img.src = dataUrl;
      if (live.className) img.className = live.className;
      const css = live.getAttribute('style');
      if (css) img.setAttribute('style', css);
      const rect = live.getBoundingClientRect();
      if (rect.width > 0) img.style.width = rect.width + 'px';
      if (rect.height > 0) img.style.height = rect.height + 'px';
      img.style.maxWidth = '100%';
      img.style.display = 'block';
      target.replaceWith(img);
    } catch {
      // Leave canvas untouched if tainted.
    }
  }

  const liveImages = [...liveRoot.querySelectorAll<HTMLImageElement>('img')];
  for (let i = 0; i < liveImages.length && i < frozenImages.length; i++) {
    const src = liveImages[i].currentSrc || liveImages[i].getAttribute('src') || '';
    if (!src.startsWith('blob:')) continue;
    const dataUrl = await blobUrlToDataUrl(src);
    if (dataUrl) frozenImages[i].setAttribute('src', dataUrl);
  }
}

function buildPrintStyles(backgroundColor: string, isDark: boolean): string {
  const refBlue = isDark ? '#58a6ff' : '#086ddd';
  return [
    `.print-board { overflow: visible; }`,
    `.print-board .board-block > div > .cm-host { background: transparent; }`,
    `.print-board .board-block > div > .cm-host > .cm-editor > .cm-scroller > .cm-content { margin: 0; line-height: 2; }`,
    `.print-board .board-block > div > .cm-host > .cm-editor > .cm-scroller > .cm-content > .cm-line { padding-inline: 0; }`,
    `html, body { margin: 0 !important; padding: 0 !important; height: auto !important; min-height: 0 !important; overflow: visible !important; background: ${backgroundColor} !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }`,
    `* { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }`,
    `.cm-host, .cm-editor, .cm-scroller, .cm-content { height: auto !important; overflow: visible !important; max-height: none !important; min-height: 0 !important; }`,
    `.cm-content { padding: 0 !important; }`,
    `html[data-export-theme] { --print-ref-blue: ${refBlue}; }`,
    `html[data-export-theme] .internal-link, html[data-export-theme] .cm-wikilink, html[data-export-theme] .cm-hmd-internal-link, html[data-export-theme] .cm-md-link, html[data-export-theme] .external-link, html[data-export-theme] .cm-footref, html[data-export-theme] a { color: var(--print-ref-blue) !important; text-decoration: underline !important; text-underline-offset: 2px; text-decoration-thickness: 1px; cursor: default; }`,
    `html[data-export-theme] .agent-print-page { display: block !important; height: auto !important; min-height: 0 !important; overflow: visible !important; container-type: normal !important; background: ${backgroundColor} !important; }`,
    `html[data-export-theme] .agent-print-header { padding: 0 0 12px; margin: 0 0 18px; border-bottom: 1px solid var(--document-border, var(--md-sys-color-outline-variant)); break-after: avoid; }`,
    `html[data-export-theme] .agent-print-folder { display: block; margin-bottom: 4px; font: var(--ui-type-support); color: var(--md-sys-color-on-surface-variant, var(--text-muted)); }`,
    `html[data-export-theme] .agent-print-title { margin: 0; font: var(--ui-type-title); font-size: 20px; font-weight: 600; color: var(--text-normal); }`,
    `html[data-export-theme] .agent-print-page .agent-column { max-width: 100% !important; padding-inline: 0 !important; }`,
    `html[data-export-theme] .agent-print-page .agent-log-inner { min-height: 0 !important; padding-block: 0 !important; }`,
    `html[data-export-theme] .agent-print-page .agent-message.user { margin-bottom: 16px; }`,
    `html[data-export-theme] .agent-print-page .agent-message.assistant { margin-bottom: 22px; }`,
    `html[data-export-theme] .agent-print-page .agent-bubble { max-width: 84%; }`,
    `html[data-export-theme] .agent-print-page .agent-byline { break-inside: avoid; break-after: avoid; }`,
    `html[data-export-theme] .agent-print-page .agent-byline-meta { margin-left: auto; font-weight: 400; opacity: .78; }`,
    `html[data-export-theme] .agent-print-refs { display: flex; flex-direction: column; gap: 5px; margin-bottom: 8px; padding-bottom: 7px; border-bottom: 1px solid color-mix(in srgb, var(--text-normal) 14%, transparent); }`,
    `html[data-export-theme] .agent-print-ref { display: inline-flex; align-items: baseline; flex-wrap: wrap; gap: 6px; font: var(--ui-type-support); line-height: 1.4; }`,
    `html[data-export-theme] .agent-print-ref > svg { flex: none; align-self: center; color: var(--print-ref-blue); }`,
    `html[data-export-theme] .agent-print-ref-link { color: var(--print-ref-blue); text-decoration: underline; text-underline-offset: 2px; font-weight: 500; overflow-wrap: anywhere; }`,
    `html[data-export-theme] .agent-print-ref-meta { color: var(--text-muted); font-size: 0.9em; }`,
    `html[data-export-theme] .agent-print-empty { color: var(--text-muted); font: var(--ui-type-body); }`,
  ].join('\n');
}

// Keep the reading column fixed while paper dimensions change. A single
// positioned layer prevents Chromium from fragmenting a tall, scaled element.
function fitSinglePage(host: HTMLElement, size: { width: number; height: number }, padding: number) {
  const width = size.width + 2 * padding, height = size.height + 2 * padding;
  // Stay below 14,400 PDF points on either side for conventional PDF readers.
  const scale = Math.min(1, 19000 / Math.max(width, height));
  const paper = (n: number) => Math.ceil(n * scale / 4) * 4;
  const doc = host.ownerDocument;
  const style = doc.createElement('style');
  style.textContent = `@page { size: ${paper(width)}px ${paper(height)}px; margin: 0; }
    html[data-export-theme], html[data-export-theme] body { overflow: clip !important; }
    html[data-export-theme] body { position: relative; width: ${paper(width)}px; height: ${paper(height)}px !important; }`;
  doc.head.append(style);
  Object.assign(host.style, {
    position: 'absolute', top: padding * scale + 'px', left: padding * scale + 'px',
    transformOrigin: '0 0', transform: 'scale(' + scale + ')',
  });
}

/** A dedicated output host gives the shared engine a viewport for every line. */
export async function preparePrintDocument(
  snapshot: DocumentSnapshot,
  context: RenderContext,
  options: PrintOptions = {},
): Promise<PreparedPrintDocument> {
  if (options.signal?.aborted) throw new DOMException('打印已取消', 'AbortError');
  const sourceDoc = options.document ?? document, win = sourceDoc.defaultView!;
  const isDark = sourceDoc.body.classList.contains('theme-dark')
    ? true
    : sourceDoc.body.classList.contains('theme-light')
      ? false
      : !!sourceDoc.querySelector('.theme-dark');
  const themeClass = isDark ? 'theme-dark' : 'theme-light';
  const lifetime = new RenderLifetime(); void lifetime.load();
  const frame = sourceDoc.createElement('iframe'); frame.className = 'note-print-frame';
  Object.assign(frame.style, { position: 'fixed', width: '800px', height: '2000px', left: '0', top: '0', opacity: '0', pointerEvents: 'none', zIndex: '-1', border: '0' });
  sourceDoc.body.appendChild(frame);
  const doc = frame.contentDocument!;
  let failure: Error = new DOMException('打印已取消', 'AbortError');
  const cancelled = new Promise<never>((_resolve, reject) => lifetime.signal.addEventListener('abort', () => reject(failure), { once: true }));
  const wait = <Value,>(work: PromiseLike<Value>) => Promise.race([work, cancelled]);
  let stop: (() => void) | undefined;
  const dispose = () => lifetime.unload();
  const cancel = () => dispose();
  options.signal?.addEventListener('abort', cancel, { once: true });
  lifetime.register(() => options.signal?.removeEventListener('abort', cancel));
  lifetime.register(() => frame.remove());
  lifetime.register(() => stop?.());
  const timeout = win.setTimeout(() => { failure = new Error('打印资源或整页布局未加载完成'); dispose(); }, options.timeoutMs ?? 20000);
  lifetime.register(() => win.clearTimeout(timeout));
  let pendingFrame: number | undefined;
  lifetime.register(() => { if (pendingFrame !== undefined) win.cancelAnimationFrame(pendingFrame); });
  const nextFrame = () => new Promise<void>(resolve => {
    pendingFrame = win.requestAnimationFrame(() => { pendingFrame = undefined; resolve(); });
  });
  const styles = new Map<string, Promise<void>>();
  const copyStyles = () => {
    for (const source of sourceDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
      if (styles.has(source.href)) continue;
      const link = source.cloneNode(true) as HTMLLinkElement;
      const loading = new Promise<void>((resolve, reject) => {
        const loaded = () => { cleanup(); resolve(); };
        const failed = () => { cleanup(); reject(new Error('打印样式加载失败：' + link.href)); };
        const cleanup = () => { link.removeEventListener('load', loaded); link.removeEventListener('error', failed); };
        link.addEventListener('load', loaded); link.addEventListener('error', failed);
        lifetime.register(cleanup); doc.head.appendChild(link);
        if (link.sheet) loaded();
      });
      styles.set(source.href, loading);
    }
    for (const source of sourceDoc.querySelectorAll('style')) {
      if (![...doc.querySelectorAll('style')].some(copy => copy.textContent === source.textContent)) doc.head.appendChild(source.cloneNode(true));
    }
    return Promise.all(styles.values());
  };
  try {
    doc.title = snapshot.id.split('/').pop() ?? 'Note';
    doc.documentElement.className = themeClass;
    doc.documentElement.dataset.exportTheme = isDark ? 'dark' : 'light';
    doc.body.className = themeClass;
    await wait(copyStyles());

    const initialBg = isDark ? '#1e1e1e' : '#ffffff';
    const style = doc.createElement('style');
    style.dataset.shalePrint = 'true';
    style.textContent = buildPrintStyles(initialBg, isDark);
    doc.head.appendChild(style);

    const board = isBoard(snapshot.text);
    const host = doc.createElement('div');
    // The board paints directly on this node. Inherit the theme from body so
    // the UI surface on .theme-dark/.theme-light cannot override its paper.
    if (!board) host.className = themeClass;
    doc.body.appendChild(host);

    const model = board ? undefined : options.analysis ?? analyzeMarkdown(snapshot.text, snapshot.id, snapshot.version);
    const page = model && agentPage(model);
    let layoutBoard: ReturnType<typeof mountPrintBoard> | undefined;
    host.style.width = '720px';
    host.style.height = 'auto';
    if (board) {
      layoutBoard = mountPrintBoard(host, snapshot.text, context, lifetime);
    } else if (model && page && !page.error) {
      await wait(new Promise<void>((resolve, reject) => {
        stop = mountAgentPrintDocument(host, snapshot, model, page, context, { onReady: resolve, onError: reject });
      }));
    } else {
      await wait(new Promise<void>((resolve, reject) => {
        stop = mountMarkdownFragment(host, snapshot.text, {
          id: snapshot.id,
          equations: context.equations,
          mathSource: context.mathSource,
          context: nonExecutingContext(context),
          onReady: resolve,
          onError: reject,
        });
      }));
    }

    let stable = 0;
    while (stable < 3) {
      lifetime.assertActive();
      const height = Math.ceil(doc.body.scrollHeight + 2000);
      if (host.querySelector('.cm-gap') && height > parseFloat(frame.style.height)) {
        frame.style.height = height + 'px';
        frame.contentWindow!.dispatchEvent(new Event('resize'));
        stable = 0;
      }
      await wait(nextFrame());
      await wait(copyStyles());
      const images = [...host.querySelectorAll<HTMLImageElement>('img:not(.cm-widgetBuffer)')];
      const brokenImage = images.some(img => !img.closest('[data-render-pending]') && img.complete && !img.naturalWidth);
      if (host.querySelector('[data-render-error],.cm-mermaid.mod-error') || brokenImage) {
        throw new Error('打印图片或图表加载失败');
      }
      const pending = host.querySelector('[data-render-pending],.cm-gap')
        || images.some(img => !img.complete || !img.getAttribute('src'))
        || doc.fonts.status === 'loading';
      stable = pending ? 0 : stable + 1;
    }

    await wait(doc.fonts.ready);
    if ([...doc.fonts].some(font => font.status === 'error')) throw new Error('打印字体加载失败');

    const backgroundColor = resolvePageBackground(frame.contentWindow!, host, isDark);
    style.textContent = buildPrintStyles(backgroundColor, isDark);
    await wait(nextFrame());

    const frozen = host.cloneNode(true) as HTMLElement;
    await wait(freezeDynamicMedia(host, frozen));
    frozen.querySelectorAll('.cm-cursorLayer,.cm-selectionLayer,.cm-panels,.cm-tooltip,.cm-source-toggle,.cm-image-resize,.cm-block-controls,.cm-heading-controls,script').forEach(el => el.remove());
    frozen.querySelectorAll('[contenteditable]').forEach(el => el.setAttribute('contenteditable', 'false'));
    frozen.querySelectorAll<HTMLAnchorElement>('a').forEach(anchor => {
      const href = anchor.getAttribute('href') ?? '';
      if (!/^https?:\/\//i.test(href) || anchor.classList.contains('internal-link') || anchor.classList.contains('cm-wikilink')) {
        anchor.removeAttribute('href');
      }
    });

    stop?.(); stop = undefined;
    host.remove();
    doc.body.appendChild(frozen);
    doc.querySelectorAll('script').forEach(el => el.remove());

    const size = layoutBoard?.(frozen) ?? { width: frozen.scrollWidth, height: frozen.scrollHeight };
    fitSinglePage(frozen, size, layoutBoard ? 0 : 40);
    const html = '<!doctype html>\n' + doc.documentElement.outerHTML;
    frame.style.height = '600px';
    win.clearTimeout(timeout);
    return { frame, html, backgroundColor, dispose };
  } catch (error) { dispose(); throw error; }
}

export async function printDocument(
  snapshot: DocumentSnapshot,
  context: RenderContext,
  options: PrintOptions = {},
): Promise<{ canceled?: boolean; savedPath?: string }> {
  const prepared = await preparePrintDocument(snapshot, context, options);
  try {
    if (window.shaleDesktop?.exportPdf) {
      return await window.shaleDesktop.exportPdf({
        html: prepared.html,
        defaultFilename: snapshot.id.split('/').pop() ?? 'Shale.pdf',
        backgroundColor: prepared.backgroundColor,
      });
    }
    prepared.frame.contentWindow!.focus();
    prepared.frame.contentWindow!.print();
    return {};
  } finally {
    prepared.dispose();
  }
}
