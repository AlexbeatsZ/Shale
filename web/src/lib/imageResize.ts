import { EditorView } from '@codemirror/view';
import { captureImageEdit } from './imageMenu';
import { sourceOf } from './syntaxModel';
import { contextOf } from './renderContext';

const directions = ['left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
type Direction = typeof directions[number];
/** Same preview/commit split as Tiptap's ResizableNodeView; source/history stay in Shale. */
export function bindImageResize(view: EditorView, wrap: HTMLElement, position?: () => number | undefined): () => void {
  const img = wrap.querySelector<HTMLImageElement>(':scope > img');
  if (!img || view.state.readOnly) return () => {};
  const resolve = () => {
    const from = position?.();
    return position && from === undefined ? undefined : captureImageEdit(view, wrap, from);
  };
  const doc = wrap.ownerDocument, win = doc.defaultView!, controller = new AbortController();
  wrap.dataset.imageResizable = 'true';
  let cancel: (() => void) | undefined;
  const start = (event: PointerEvent, direction: Direction) => {
    if (!event.isPrimary || event.button !== 0 || !img.complete || !img.naturalWidth) return;
    const source = resolve(); if (!source) return;
    cancel?.(); event.preventDefault(); event.stopPropagation();
    const rect = img.getBoundingClientRect(), style = win.getComputedStyle(img);
    const width = parseFloat(style.width), height = parseFloat(style.height);
    if (!(width > 0 && height > 0)) return;
    const factorX = rect.width / width, factorY = rect.height / height;
    const contentStyle = win.getComputedStyle(view.contentDOM);
    const maxWidth = view.contentDOM.getBoundingClientRect().width
      - (parseFloat(contentStyle.paddingLeft) + parseFloat(contentStyle.paddingRight)) * view.scaleX;
    const ratio = width / height, startX = event.clientX, startY = event.clientY;
    const oldStyle = img.getAttribute('style'), oldWrapStyle = wrap.getAttribute('style');
    const oldWidth = img.getAttribute('width'), oldHeight = img.getAttribute('height'), oldFull = wrap.hasAttribute('data-image-full');
    let currentW = Math.round(width), currentH = Math.round(height), moved = false, fill = false;
    const restore = () => {
      for (const [element, name, value] of [[img, 'style', oldStyle], [wrap, 'style', oldWrapStyle],
        [img, 'width', oldWidth], [img, 'height', oldHeight]] as const) {
        if (value === null) element.removeAttribute(name); else element.setAttribute(name, value);
      }
      wrap.toggleAttribute('data-image-full', oldFull);
    };
    const drag = new AbortController();
    const stop = () => {
      drag.abort(); wrap.classList.remove('is-resizing');
      cancel = undefined;
    };
    const abort = () => { stop(); restore(); view.requestMeasure(); };
    cancel = abort; wrap.classList.add('is-resizing');
    const move = (next: PointerEvent) => {
      if (next.pointerId !== event.pointerId) return;
      next.preventDefault();
      const dx = (next.clientX - startX) / factorX * (direction.includes('left') ? -1 : 1);
      const dy = (next.clientY - startY) / factorY * (direction.startsWith('top') ? -1 : 1);
      if (Math.abs(next.clientX - startX) < 2 && Math.abs(next.clientY - startY) < 2 && !moved) return;
      moved = true;
      let w = Math.max(1, width + dx), h = direction.includes('-') ? Math.max(1, height + dy) : height;
      if (!next.shiftKey) {
        if (direction.includes('-') && Math.abs(dy / height) > Math.abs(dx / width)) w = h * ratio;
        else h = w / ratio;
      }
      currentW = Math.max(1, Math.round(w)); currentH = Math.max(1, Math.round(h));
      // The user opted into pixel stretching only for an unconfigured fit.
      // Ignore subpixel rounding when a Shift gesture is still proportional.
      fill = next.shiftKey && source.parameters.attributes.fit === undefined && Math.abs(currentH - currentW / ratio) > 0.5;
      wrap.style.setProperty('--image-fit', fill ? 'fill' : source.parameters.fit);
      wrap.style.maxWidth = 'none'; wrap.style.setProperty('--image-max-width', 'none');
      wrap.toggleAttribute('data-image-full', oldFull || currentW * factorX > maxWidth + 0.5);
      img.style.width = currentW + 'px'; img.style.height = currentH + 'px';
      img.width = currentW; img.height = currentH;
      view.requestMeasure();
    };
    win.addEventListener('pointermove', move, { passive: false, signal: drag.signal });
    win.addEventListener('pointerup', next => {
      if (next.pointerId !== event.pointerId) return;
      move(next);
      const full = oldFull || currentW * factorX > maxWidth + 0.5;
      stop(); restore();
      if (moved) {
        try { source.commit({ width: currentW, height: currentH, ...(full ? { full: true } : {}), ...(fill ? { fit: 'fill' } : {}) }); }
        catch (error) { contextOf(view).reportError?.(String(error)); }
      }
      view.requestMeasure();
    }, { signal: drag.signal });
    win.addEventListener('pointercancel', next => { if (next.pointerId === event.pointerId) abort(); }, { signal: drag.signal });
    win.addEventListener('blur', abort, { signal: drag.signal });
    win.addEventListener('keydown', key => { if (key.key === 'Escape') { key.preventDefault(); abort(); } }, { signal: drag.signal });
  };
  const handles = directions.map(direction => {
    const handle = doc.createElement('span');
    handle.className = `cm-image-resize cm-image-resize-${direction}`;
    handle.title = '拖动缩放；Shift 自由调整宽高';
    handle.addEventListener('pointerdown', event => start(event, direction), { signal: controller.signal });
    handle.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); }, { signal: controller.signal });
    wrap.append(handle); return handle;
  });
  // Anchor to the image itself: a wrapped caption must not move a corner
  // into caption text, and scale/parent zoom must not offset the drag handles.
  const placeHandles = () => {
    if (!wrap.isConnected || !wrap.offsetWidth || !wrap.offsetHeight) return;
    const box = wrap.getBoundingClientRect(), image = img.getBoundingClientRect();
    const scaleX = box.width / wrap.offsetWidth, scaleY = box.height / wrap.offsetHeight;
    const left = (image.left - box.left) / scaleX, right = (box.right - image.right) / scaleX;
    const top = (image.top - box.top) / scaleY, bottom = (image.bottom - box.top) / scaleY;
    handles.forEach((handle, index) => {
      const direction = directions[index];
      handle.style.top = (direction.startsWith('top') ? top : direction.startsWith('bottom') ? bottom - 12 : (top + bottom) / 2) + 'px';
      if (direction.includes('left')) handle.style.left = left + (direction === 'left' ? 5 : 0) + 'px';
      else handle.style.right = right + (direction === 'right' ? 5 : 0) + 'px';
    });
  };
  const observer = new ResizeObserver(placeHandles); observer.observe(img); observer.observe(wrap);
  img.addEventListener('load', placeHandles, { once: true, signal: controller.signal });
  img.addEventListener('error', () => { cancel?.(); handles.forEach(handle => handle.remove()); }, { once: true, signal: controller.signal });
  return () => { cancel?.(); controller.abort(); observer.disconnect(); handles.forEach(handle => handle.remove()); delete wrap.dataset.imageResizable; };
}

/** Read-only presentation fragments may delegate edits only to their validated parent source. */
export function bindFragmentImageResize(host: HTMLElement, parent: EditorView, sourceFrom: number, text: string): () => void {
  const cleanups = [...host.querySelectorAll<HTMLElement>('.cm-image-wrap')].map(wrap => bindImageResize(parent, wrap, () => {
    if (parent.state.sliceDoc(sourceFrom, sourceFrom + text.length) !== text) return;
    const element = wrap.closest<HTMLElement>('.cm-editor'), fragment = element ? EditorView.findFromDOM(element) : undefined;
    if (!fragment || contextOf(fragment).sourcePath !== contextOf(parent).sourcePath) return;
    try {
      const absolute = sourceOf(fragment.state).from + fragment.posAtDOM(wrap);
      const local = absolute - sourceOf(parent.state).from;
      return local >= sourceFrom && local < sourceFrom + text.length ? local : undefined;
    } catch { return; }
  }));
  return () => cleanups.forEach(stop => stop());
}
