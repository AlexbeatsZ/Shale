import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EditorView } from '@codemirror/view';
import { extractMetadata, type MarkdownModel } from '@shale/markdown-core';
import { navigateTo } from '../lib/fragmentNavigation';
import { useHeadingLimit } from '../lib/documentViewSettings';
import type { PdfOutlineEntry } from '../lib/pdf/types';
import { pagedOutline, type OutlineNode } from './OutlineTree';
import '../styles/heading-nav.css';

interface Mark { text: string; level: number }

export function HeadingRail({ marks, current, jump }: { marks: readonly Mark[]; current: number; jump(index: number): void }) {
  const list = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<{ index: number; y: number }>();
  useLayoutEffect(() => {
    const root = list.current, item = root?.children[current] as HTMLElement | undefined;
    if (!root || !item) return;
    if (item.offsetTop < root.scrollTop || item.offsetTop + item.offsetHeight > root.scrollTop + root.clientHeight)
      root.scrollTop = item.offsetTop - (root.clientHeight - item.offsetHeight) / 2;
  }, [current, marks.length]);
  if (!marks.length) return null;
  const show = (index: number, button: HTMLElement) => {
    const box = button.getBoundingClientRect();
    setPreview({ index, y: box.top + box.height / 2 - list.current!.parentElement!.getBoundingClientRect().top });
  };
  const mark = preview && marks[preview.index];
  return <nav className="heading-nav" aria-label="标题导航" onPointerLeave={() => setPreview(undefined)}
    onBlur={() => setPreview(undefined)} onKeyDown={e => { if (e.key === 'Escape') setPreview(undefined); }}>
    <div ref={list} className="heading-rail" onScroll={() => setPreview(undefined)}>
      {marks.map(({ text, level }, index) =>
        <button type="button" key={index} aria-label={`跳转到 ${text || '无标题'}`} data-level={level} aria-current={index === current}
          style={{ '--mark-length': (100 - 12 * (Math.min(level, 7) - 1)) + '%' } as CSSProperties}
          onPointerEnter={e => { if (e.pointerType !== 'touch') show(index, e.currentTarget); }}
          onFocus={e => { if (e.currentTarget.matches(':focus-visible')) show(index, e.currentTarget); }}
          onClick={() => { setPreview(undefined); jump(index); }} />)}
    </div>
    {preview && mark && <div className="heading-preview" style={{ top: `clamp(26px, ${preview.y}px, 100% - 26px)` }}>
      {mark.text || '无标题'}
    </div>}
  </nav>;
}

export function NoteHeadingNav({ model, view, viewId }: { model: MarkdownModel; view: EditorView; viewId: string }) {
  const limit = useHeadingLimit();
  const marks = useMemo(() => extractMetadata(model).headings.filter(h => h.level <= limit), [model, limit]);
  const [current, setCurrent] = useState(0);
  const clicked = useRef<number>();
  useLayoutEffect(() => {
    if (!marks.length) return;
    clicked.current = undefined;
    const root = view.scrollDOM;
    const update = () => {
      if (clicked.current === root.scrollTop) return;
      clicked.current = undefined;
      const top = root.scrollTop - view.contentDOM.offsetTop + Math.min(60, root.clientHeight / 5);
      const pos = view.lineBlockAtHeight(top).from;
      let lo = 0, hi = marks.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (marks[mid].from <= pos) lo = mid + 1;
        else hi = mid;
      }
      setCurrent(root.scrollTop > 0 && root.scrollHeight - root.clientHeight - root.scrollTop <= 1
        ? marks.length - 1 : Math.max(0, lo - 1));
    };
    const observer = new ResizeObserver(update);
    observer.observe(root);
    observer.observe(view.contentDOM);
    root.addEventListener('scroll', update);
    return () => { observer.disconnect(); root.removeEventListener('scroll', update); };
  }, [marks, view]);
  return <HeadingRail marks={marks} current={current} jump={async index => {
    const { from, to } = marks[index];
    const result = await navigateTo(model.id, { viewId, range: { from, to }, align: 'start' }, view);
    if (result.status !== 'opened') return;
    view.requestMeasure({ read: () => view.scrollDOM.scrollTop, write: top => {
      clicked.current = top;
      setCurrent(index);
    } });
  }} />;
}

export function OutlineHeadingNav<T>({ nodes, go }: { nodes: OutlineNode<T>[]; go(target: T): void }) {
  const marks: (Mark & { target: T })[] = [];
  let current = -1;
  function walk(branches: OutlineNode<T>[], level: number) {
    for (const node of branches) {
      if (node.target !== undefined) {
        if (node.current) current = marks.length;
        marks.push({ text: node.title, level: node.level ? node.level + 1 : level, target: node.target });
      }
      walk(node.children, level + 1);
    }
  }
  walk(nodes, 1);
  return <HeadingRail marks={marks} current={current} jump={index => go(marks[index].target)} />;
}

export function PdfHeadingNav({ outline, page, go }: { outline: readonly PdfOutlineEntry[]; page: number; go(page: number): void }) {
  return <OutlineHeadingNav nodes={pagedOutline(outline, 'pdf', page, p => p)} go={go} />;
}
