import { embeddedOutline, noteLinks, subscribeOutline, scrollToEmbeddedHeading, type ProjectedHeading } from '../lib/contentReferenceProjection';
import { documents } from '../lib/documents';
import { extractMetadata } from '@shale/markdown-core';
import { useEffect, useSyncExternalStore, useState, type KeyboardEvent } from 'react';
import type { AgentPage, Heading, SourceSpan } from '@shale/markdown-core';
import { agentExcerpt } from '../lib/agentTabs';
import type { PdfOutlineEntry } from '../lib/pdf/types';
import Icon from './Icon';
import { useSidebarValue } from '../lib/sidebarPanelState';
import '../styles/virtual-navigation.css';

export interface OutlineNode<T> {
  id: string;
  title: string;
  target?: T;
  children: OutlineNode<T>[];
  page?: number;
  current?: boolean;
  embedded?: ProjectedHeading;
  source?: string;
  cover?: boolean;
  level?: number;
}

// Keep the outline subscribed while a note with no own headings awaits its embeds.
const outlines = new WeakMap<object, { path: string; build: (headings: ProjectedHeading[]) => OutlineNode<unknown>[] }>();

export function markdownOutline<H extends { text: string; level: number }, T>(headings: readonly H[], prefix: string,
  target: (heading: H, occurrence: number) => T): OutlineNode<T>[] {
  const model = documents.get(prefix)?.analysis;
  const host = model && Object.is(extractMetadata(model).headings, headings) && noteLinks(model).length;
  const roots = buildOutline(headings, prefix, target);
  if (host) {
    outlines.set(roots, { path: prefix, build: embedded => buildOutline(
      [...headings as readonly (H & Heading)[], ...embedded].sort((a,b) => a.from - b.from), prefix,
      (heading, occurrence) => target(heading as H, occurrence)) });
    if (!roots.length) roots.push({ id: prefix, title: '', children: [] });
  }
  return roots;
}

function buildOutline<H extends { text: string; level: number }, T>(headings: readonly H[], prefix: string,
  target: (heading: H, occurrence: number) => T): OutlineNode<T>[] {
  const roots: OutlineNode<T>[] = [], stack: { node: OutlineNode<T>; level: number }[] = [];
  const occurrences = new Map<string, number>();
  headings.forEach((heading, index) => {
    const occurrence = occurrences.get(heading.text) ?? 0;
    occurrences.set(heading.text, occurrence + 1);
    const node = { id: prefix + ':' + index, title: heading.text, embedded: 'source' in heading ? heading as unknown as ProjectedHeading : undefined, level: heading.level, target: target(heading, occurrence), children: [] };
    while (stack.length && stack.at(-1)!.level >= heading.level) stack.pop();
    (stack.at(-1)?.node.children ?? roots).push(node);
    stack.push({ node, level: heading.level });
  });
  return roots;
}

export function agentOutline(page: AgentPage, headings: readonly Heading[]): OutlineNode<SourceSpan>[] {
  const turns: OutlineNode<SourceSpan>[] = [];
  let cursor = 0;
  for (const message of page.messages) {
    const { from, id } = message;
    // A question and its answer are independent Markdown fragments. Never
    // carry a heading stack across a message boundary.
    if (message.role === 'user' || !turns.length) {
      const summary = Array.from(agentExcerpt(message.text));
      const label = summary.length > 36 ? summary.slice(0, 36).join('') + '…' : summary.join('');
      turns.push({ id, title: '第 ' + (turns.length + 1) + ' 轮' + (label ? ' · ' + label : ''),
        target: { from, to: from }, children: [] });
    }
    while (cursor < headings.length && headings[cursor].from < from) cursor++;
    const start = cursor;
    while (cursor < headings.length && headings[cursor].from < from + message.text.length) cursor++;
    turns.at(-1)!.children.push(...markdownOutline(headings.slice(start, cursor), id, ({ from, to }) => ({ from, to })));
  }
  return turns;
}

export function pagedOutline<T>(entries: readonly PdfOutlineEntry[], prefix: string,
  current: number | undefined, target: (page: number) => T): OutlineNode<T>[] {
  return entries.map((entry, index) => {
    const id = prefix + ':' + index, page = entry.page ?? undefined;
    return { id, page, current: page !== undefined && page === current, title: entry.title || '无标题',
      target: page === undefined ? undefined : target(page), children: pagedOutline(entry.children, id, current, target) };
  });
}

const folds = new WeakMap<object, ReadonlySet<string>>();

export default function OutlineTree<T>({ nodes, label, onNavigate, owner, className = '', heading }: {
  nodes: OutlineNode<T>[]; label: string; onNavigate: (target: T) => void; owner?: object; className?: string; heading?: string;
}) {
  const projection = outlines.get(nodes);
  const embedded = useSyncExternalStore(subscribeOutline, () => projection && embeddedOutline(projection.path));
  if (projection) nodes = projection.build(embedded ?? []) as OutlineNode<T>[];
  const [collapsed, setCollapsed] = useSidebarValue<ReadonlySet<string>>(`outline:${label}:collapsed`, () => (owner && folds.get(owner)) ?? new Set());
  const [selected, setSelected] = useSidebarValue<string | undefined>(`outline:${label}:selected`, () => undefined);
  const [commandHeld, setCommandHeld] = useState(false);
  const [kinship, setKinship] = useState<{ ancestors: string[]; left: number; top: number }>();
  useEffect(() => {
    const update = (event: globalThis.KeyboardEvent) => { if (event.key === 'Meta') setCommandHeld(event.type === 'keydown'); };
    const clear = () => setCommandHeld(false);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', clear);
    };
  }, []);
  const toggle = (id: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    if (owner) folds.set(owner, next);
    return next;
  });
  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    const row = (event.target as HTMLElement).closest<HTMLElement>('[data-outline-id]');
    if (!row) return;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-outline-id]')];
    const index = rows.indexOf(row);
    const id = row.dataset.outlineId!;
    const canExpand = row.dataset.branch === 'true';
    const parent = row.parentElement?.parentElement?.closest<HTMLElement>('li')?.querySelector<HTMLElement>(':scope > [data-outline-id], :scope > section > [data-outline-id]');
    event.preventDefault();
    let next: HTMLElement | undefined | null;
    switch (event.key) {
      case 'Home': next = rows[0]; break;
      case 'End': next = rows.at(-1); break;
      case 'ArrowDown': next = rows[index + 1]; break;
      case 'ArrowUp': next = rows[index - 1]; break;
      case 'ArrowRight':
        if (canExpand && collapsed.has(id)) toggle(id);
        else if (canExpand) next = rows[index + 1];
        break;
      case 'ArrowLeft':
        if (canExpand && !collapsed.has(id)) toggle(id);
        else next = parent;
        break;
    }
    (next?.querySelector<HTMLElement>('button[data-outline-action]:not(:disabled)') ?? next?.querySelector<HTMLElement>('button:not(:disabled)'))?.focus();
  };
  const renderNodes = (branches: OutlineNode<T>[], ancestors: readonly string[] = []) => <ul>{branches.map(node => {
    const branch = node.children.length > 0, open = branch && !collapsed.has(node.id);
    const parents = ancestors.filter(Boolean);
    const row = <div className="outline-tree-row" data-outline-id={node.id} data-branch={branch} data-heading-level={node.level}>
      {branch ? <button type="button" className="outline-tree-toggle" aria-label={`${open ? '收起' : '展开'} ${node.title}`}
        aria-expanded={open} onClick={() => toggle(node.id)}><Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} /></button>
        : <span className="outline-tree-spacer" />}
      <button type="button" data-outline-action className={node.source || node.cover ? 'outline-item outline-source' : 'outline-item'}
        aria-label={node.title} disabled={node.target === undefined} aria-current={node.current || selected === node.id ? 'location' : undefined}
        title={node.page === undefined ? undefined : `第 ${node.page} 页`}
        onMouseEnter={event => {
          const box = event.currentTarget.getBoundingClientRect();
          setKinship({ ancestors: parents, left: box.right + 8, top: box.top });
        }}
        onMouseLeave={() => setKinship(undefined)}
        onClick={() => {
          if (node.target !== undefined) { setSelected(node.id); onNavigate(node.target);
            if (node.embedded && projection) scrollToEmbeddedHeading(projection.path, node.embedded);
          }
        }}>{node.cover && <Icon name="list" size={14} />}<span>{node.title}</span>{node.page !== undefined && <small>{node.page}</small>}</button>
    </div>;
    const contents = <>{row}{open && renderNodes(node.children, [...ancestors, node.title])}</>;
    return <li key={node.id}>{node.source ? <section data-outline-source={node.source}>{contents}</section> : contents}</li>;
  })}</ul>;
  if (projection && !nodes.length) return <div className="panel-empty">无标题</div>;
  return <nav className={`outline-tree sidebar-body ${className}`} aria-label={label} onKeyDown={keyDown}>
    {heading && <div className="nav-header"><span className="nav-title">{heading}</span></div>}
    {renderNodes(nodes)}
    {commandHeld && kinship && <div className="outline-kinship-tooltip" role="tooltip" style={{ left: kinship.left, top: kinship.top }}>
      <strong>亲缘</strong>
      <span>{kinship.ancestors.length ? kinship.ancestors.join(' › ') : '无上级标题'}</span>
    </div>}
  </nav>;
}
