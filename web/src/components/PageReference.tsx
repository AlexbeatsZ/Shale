import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { pagedEmbed, type PageRect } from '@shale/markdown-core';
import type { PdfSession } from '../lib/pdf/session';
import type { PagedDocumentResource } from '../lib/pdf/documentResource';
import { drawReference, pdfImages } from '../lib/pdf/projection';
import { useStore } from '../lib/store';
import LoadingIndicator from './LoadingIndicator';
import Icon from './Icon';

export function choosePageReference(session: PdfSession, page: number) {
  const resource = session.resource;
  if (!resource) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'page-reference';
  document.body.append(dialog);
  const root = createRoot(dialog);
  const close = () => dialog.close();
  const stop = session.subscribe(() => { if (session.getSnapshot().status === 'destroyed') close(); });
  dialog.onclose = () => { stop(); root.unmount(); dialog.remove(); };
  root.render(<Picker path={session.path} resource={resource} initial={page} total={session.getSnapshot().pageCount} close={close} />);
  dialog.showModal();
}

function Picker({ path, initial, resource, total, close }: {
  path: string; initial: number; resource: PagedDocumentResource; total: number; close: () => void;
}) {
  const [page, setPage] = useState(initial);
  const [object, setObject] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [rect, setRect] = useState<PageRect>();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const preview = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; id: number }>();
  const change = (number: number, image = '') => {
    if (page === number && image === object) return;
    start.current = undefined;
    setReady(false); setRect(undefined); setError('');
    if (number !== page) setImages([]);
    setPage(number); setObject(image);
  };
  useEffect(() => {
    if (!/\.pdf$/i.test(path)) return;
    const controller = new AbortController();
    void pdfImages(resource, page, controller.signal).then(setImages).catch(() => {
      if (!controller.signal.aborted) setImages([]);
    });
    return () => controller.abort();
  }, [resource, path, page]);
  useEffect(() => {
    const canvas = document.createElement('canvas'), controller = new AbortController();
    const container = preview.current!;
    container.prepend(canvas);
    void drawReference(resource, { page, object }, canvas, 1440, controller.signal).then(() => {
      if (controller.signal.aborted) return;
      canvas.removeAttribute('style');
      setReady(true);
    }).catch(reason => { if (!controller.signal.aborted) setError(String(reason)); });
    return () => { controller.abort(); canvas.remove(); };
  }, [resource, page, object]);
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const unit = (n: number) => Math.max(0, Math.min(100000, Math.round(n * 100000)));
    return { x: unit((event.clientX - bounds.left) / bounds.width), y: unit((event.clientY - bounds.top) / bounds.height) };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const a = start.current;
    if (!a || a.id !== event.pointerId) return;
    const b = point(event);
    const w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
    setRect(w > 100 && h > 100 ? [Math.min(a.x,b.x)/1e5, Math.min(a.y,b.y)/1e5, w/1e5, h/1e5] : undefined);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pagedEmbed(path, { page, rect, object: object || undefined }));
      close(); useStore.getState().notify('已复制引用');
    } catch { setError('无法写入剪贴板，请重试'); }
  };
  return <>
    <header><strong>引用页面</strong><span title={path}>{path.split('/').pop()}</span>
      <button className="tool-btn" aria-label="关闭" onClick={close}><Icon name="x" /></button></header>
    <div className="page-reference-tools">
      <button className="tool-btn" aria-label="上一页" disabled={page === 1} onClick={() => change(page-1)}><Icon name="chevron-up" /></button>
      <input className="text-input" type="number" aria-label="引用页码" key={page} defaultValue={page} min={1} max={total}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        onBlur={event => {
          const n = event.currentTarget.valueAsNumber;
          if (Number.isInteger(n) && n >= 1 && n <= total) change(n);
          else event.currentTarget.value = String(page);
        }} /> / {total}
      <button className="tool-btn" aria-label="下一页" disabled={page === total} onClick={() => change(page+1)}><Icon name="chevron-down" /></button>
      {images.length > 0 && <select aria-label="引用对象" value={object} onChange={e => change(page, e.target.value)}>
        <option value="">整页或框选</option>
        {images.map((id, i) => <option key={id} value={id}>图片 {i+1}</option>)}
      </select>}
    </div>
    <section>
      {!ready && !error && <LoadingIndicator />}
      <div ref={preview} className="page-reference-preview" hidden={!ready} data-image={object || undefined}
        onPointerDown={event => {
          if (object || !event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { ...point(event), id: event.pointerId };
          setRect(undefined);
        }} onPointerMove={move} onPointerUp={event => { move(event); start.current = undefined; }}
        onPointerCancel={() => { start.current = undefined; setRect(undefined); }}>
        {rect && <span style={{ left: rect[0]*100+'%', top: rect[1]*100+'%', width: rect[2]*100+'%', height: rect[3]*100+'%' }} />}
      </div>
      {error && <div role="alert">{error}</div>}
    </section>
    <footer>
      {rect ? <button className="btn secondary" onClick={() => setRect(undefined)}>清除选区</button> : !object && <span>在页面上拖动框选</span>}
      <button className="btn" disabled={!ready} onClick={copy}>复制{object ? '图片' : rect ? '区域' : '整页'}引用</button>
    </footer>
  </>;
}
