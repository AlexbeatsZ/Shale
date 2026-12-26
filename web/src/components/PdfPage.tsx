import { useEffect, useRef, useState, type RefObject, type CSSProperties } from 'react';
import type { PdfSession } from '../lib/pdf/session';
import { usePdfSnapshot } from '../lib/pdf/react';
import { bindDarkMedia } from '../lib/mediaFilter';
import '../styles/pdf.css';

const sharedObservers = new WeakMap<HTMLElement, Map<number, { observer: IntersectionObserver; callbacks: Map<Element, (visible: boolean) => void> }>>();

function observePdfElement(root: HTMLElement, element: Element, margin: number, cb: (visible: boolean) => void) {
  let byMargin = sharedObservers.get(root);
  if (!byMargin) { byMargin = new Map(); sharedObservers.set(root, byMargin); }
  let entry = byMargin.get(margin);
  if (!entry) {
    const callbacks = new Map<Element, (visible: boolean) => void>();
    const observer = new IntersectionObserver(entries => {
      for (const item of entries) callbacks.get(item.target)?.(item.isIntersecting);
    }, { root, rootMargin: `${margin}px 0px` });
    entry = { observer, callbacks };
    byMargin.set(margin, entry);
  }
  entry.callbacks.set(element, cb);
  entry.observer.observe(element);
  return () => {
    entry!.observer.unobserve(element);
    entry!.callbacks.delete(element);
    if (!entry!.callbacks.size) {
      entry!.observer.disconnect();
      byMargin!.delete(margin);
    }
  };
}

export function usePdfVisible(root: RefObject<HTMLElement>, element: RefObject<HTMLElement>, margin = 300) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!root.current || !element.current) return;
    return observePdfElement(root.current, element.current, margin, setVisible);
  }, [root, element, margin]);
  return visible;
}

export default function PdfPage({ session, page, width, thumbnail = false, onSize }: {
  session: PdfSession; page: number; width: number; thumbnail?: boolean; onSize?: (ratio: number) => void;
}) {
  const snapshot = usePdfSnapshot(session);
  const host = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    return bindDarkMedia(element, () => snapshot.dark,
      () => element.closest<HTMLElement>('.pdf-pages,.virtual-document-scroll,.pdf-thumbnails') ?? element.parentElement!);
  }, [snapshot.dark]);
  const [dimensions, setDimensions] = useState({ width, height: width * 792 / 612 });
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const size = useRef(onSize); size.current = onSize;
  useEffect(() => {
    const resource = session.resource;
    if (!resource || !host.current || snapshot.status !== 'ready') return;
    const signal = new AbortController();
    const root = host.current;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `第 ${page} 页${thumbnail ? '缩略图' : ''}`);
    const text = document.createElement('div'); text.className = 'pdf-text-layer textLayer';
    root.replaceChildren(canvas);
    setReady(false); setError('');
    const rendering = resource.render(page, canvas, width, signal.signal).then(async viewport => {
      if (signal.signal.aborted) return;
      setDimensions({ width: viewport.width, height: viewport.height });
      size.current?.(viewport.height / viewport.width);
      if (!thumbnail) {
        root.append(text);
        await resource.renderText(page, text, width, signal.signal);
      }
      if (!signal.signal.aborted) setReady(true);
    }).catch(cause => {
      if (!signal.signal.aborted) setError(String(cause));
    });
    return () => {
      signal.abort();
      root.replaceChildren();
      void rendering.finally(() => { canvas.width = 0; canvas.height = 0; });
    };
  }, [session, page, width, thumbnail, snapshot.status]);
  const matches = snapshot.matchesByPage[page] ?? [];
  const selected = snapshot.matches[snapshot.activeMatch]?.id;
  return <div ref={surface} className={`pdf-page-surface${ready ? ' is-ready' : ''}`} data-pdf-page={page} data-pdf-dark={snapshot.dark || undefined}
    style={{ width: dimensions.width, height: dimensions.height }}>
    <div className="pdf-page-paint" ref={host} />
    <div className="pdf-match-layer" aria-hidden="true">
      {matches.flatMap(match => match.boxes.map((box, index) => <span key={`${match.id}:${index}`}
        className={`pdf-match${match.id === selected ? ' is-selected' : ''}`} data-match-id={match.id}
        data-match-box={`${box.x},${box.y},${box.width},${box.height}`}
        style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` } as CSSProperties} />))}
    </div>
    {error && <div className="pdf-page-error" role="alert">第 {page} 页加载失败：{error}</div>}
  </div>;
}
