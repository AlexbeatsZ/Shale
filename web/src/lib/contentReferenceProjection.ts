import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { contentTargets, academicBlocks, htmlContents, imageEmbeds, embeddedFormulas, embedHeadingRequest, extractMetadata, parseLinkTarget, wikiLinkParts,
  type Heading, type EquationContext, type MarkdownModel } from '@shale/markdown-core';
import { headingOffset } from './embedProperties';
import { contextOf, renderContext, type EmbeddedNote, type RenderContext } from './renderContext';
import { sourceOf, equationsOf, setEmbeddedFormulas, syntaxModel } from './syntaxModel';

export type ProjectedHeading = Heading & { source: number };
type Fragment = NonNullable<ReturnType<EmbeddedNote['read']>>;
type Sections = ReadonlyMap<string, Fragment>;
export interface ProjectionContext extends RenderContext {
  headingRequest?: number;
  cellNumbers?: Numbers;
  instanceNumbers?: ReadonlyMap<number, string>;
}
const setSections = StateEffect.define<Sections>();
export const sections = StateField.define<Sections>({
  create: () => new Map(),
  update(value, tr) {
    const next = tr.effects.find(e => e.is(setSections));
    if (next) return next.value;
    if (!tr.docChanged || !value.size) return value;
    const keys = new Set(noteLinks(tr.state.field(syntaxModel)).map(link => link.target));
    return new Map([...value].filter(([key]) => keys.has(key)));
  },
});

export function fragmentHeadings(fragment: Fragment) {
  const model = fragment.mathSource?.model;
  return model ? extractMetadata(model).headings.filter(h => h.from >= fragment.from && h.to <= fragment.from + fragment.source.length) : [];
}
export function noteLinks(model: MarkdownModel) {
  return extractMetadata(model).linkOccurrences.filter(link => {
    if (link.kind !== 'wiki' || !link.embed) return false;
    const { path } = parseLinkTarget(link.target);
    return !path || /\.(?:md|markdown)$/i.test(path) || !/\.[a-z0-9]{1,5}$/i.test(path);
  });
}
export function projectedHeadings(model: MarkdownModel, resolved: Sections) {
  const result: ProjectedHeading[] = [];
  for (const link of noteLinks(model)) {
    const fragment = resolved.get(link.target);
    const headings = fragment && fragmentHeadings(fragment);
    if (!headings?.length) continue;
    const alias = wikiLinkParts(model.text.slice(link.from + 3, link.to - 2)).alias;
    const shift = headingOffset(embedHeadingRequest(alias), headings);
    for (const h of headings) result.push({ ...h, level: h.level === 7 ? 7 : h.level + shift,
      from: link.from, to: link.to, source: h.from });
  }
  return result;
}

// The sidebar outlives individual CodeMirror widgets, including virtualized, offscreen embeds.
const owners = new Map<EditorView, { path: string; headings: ProjectedHeading[] }>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
export function subscribeOutline(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function embeddedOutline(path: string) {
  return [...owners.values()].find(entry => entry.path === path)?.headings;
}

export class EmbedSections {
  private watches = new Map<string, AbortController>();
  private fragments = new Map<string, Fragment>();
  constructor(private view: EditorView) { this.sync(); }
  sync() {
    const { view } = this, context = contextOf(view);
    if (context.sourceFragment || context.answerMode || context.embedTrail?.length) return;
    const model = view.state.field(syntaxModel);
    const keys = new Set(noteLinks(model).map(link => link.target));
    for (const [target, controller] of this.watches) if (!keys.has(target)) {
      controller.abort(); this.watches.delete(target); this.fragments.delete(target);
    }
    this.publish();
    for (const key of keys) {
      if (this.watches.has(key)) continue;
      const controller = new AbortController(), { signal } = controller;
      this.watches.set(key, controller);
      void context.renderEmbed(key, signal).then(note => {
        if (!note || signal.aborted) return;
        const refresh = () => queueMicrotask(() => {
          if (signal.aborted) return;
          const fragment = note.path === context.sourcePath && !parseLinkTarget(key).fragment ? null : note.read();
          const previous = this.fragments.get(key);
          if (previous?.source === fragment?.source && previous?.from === fragment?.from) return;
          const items = fragment?.equations ? embeddedFormulas(fragment.equations, fragment.from, fragment.from + fragment.source.length) : [];
          if (fragment) this.fragments.set(key, fragment); else this.fragments.delete(key);
          view.dispatch({ effects: [setSections.of(new Map(this.fragments)), setEmbeddedFormulas.of({ key, items })] });
          this.publish();
        });
        signal.addEventListener('abort', note.subscribe(refresh), { once: true });
        refresh();
      }).catch(error => { if (!signal.aborted) context.reportError?.(String(error)); });
    }
  }
  private publish() {
    const headings = projectedHeadings(this.view.state.field(syntaxModel), this.fragments);
    if (!headings.length) { if (owners.delete(this.view)) queueMicrotask(notify); return; }
    owners.set(this.view, { path: contextOf(this.view).sourcePath, headings });
    queueMicrotask(notify);
  }
  destroy() {
    for (const controller of this.watches.values()) controller.abort();
    if (owners.delete(this.view)) queueMicrotask(notify);
  }
}

interface Numbers {
  equations: EquationContext;
  local: ReadonlyMap<number, string>;
  instances: Map<number, Map<number, string>>;
  references: Map<string, { from: number; number: string }[]>;
}
const cache = new WeakMap<EditorState, Numbers>();
const objectCache = new WeakMap<MarkdownModel, ReturnType<typeof collectObjects>>();
function objects(model: MarkdownModel) {
  let items = objectCache.get(model);
  if (!items) objectCache.set(model, items = collectObjects(model));
  return items;
}
function collectObjects(model: MarkdownModel) {
  const ids = new Map(contentTargets(model).targets.filter(t => t.number && t.kind !== 'equation').map(t => [t.focus.from, t.id]));
  return [
    ...academicBlocks(model).map(b => ({ from: b.from, group: b.kind + ':' + b.type })),
    ...htmlContents(model).map(b => ({ from: b.from, group: 'html' })),
    ...imageEmbeds(model).map(b => ({ from: b.from, group: 'figure' })),
  ].map(item => ({ ...item, id: ids.get(item.from) }));
}

export function contentNumberBefore(state: EditorState, id: string, position: number) {
  const projection = projectedNumbers(state), source = sourceOf(state), at = source.from + position;
  const occurrences = projection.references.get(id);
  if (occurrences) {
    for (let i = occurrences.length - 1; i >= 0; i--)
      if (occurrences[i].from < at) return occurrences[i].number;
    return;
  }
  // A fragment uses absolute positions in the original model. Only the
  // objects actually included in a projected embed belong to this instance.
  const original = contentTargets(source.model).targets.find(t => t.id === id && t.focus.from < at);
  if (!original) return;
  const inherited = (state.facet(renderContext) as ProjectionContext).instanceNumbers;
  return inherited ? inherited.get(original.focus.from) : original.number ?? undefined;
}

export function numbered<T extends { from: number; number: string } | undefined>(state: EditorState, item: T): T {
  const number = item && projectedNumbers(state).local.get(item.from);
  return number ? { ...item, number } : item;
}

/** Merge H1 events at the source position inside each occurrence, including repeated embeds. */
export function projectedNumbers(state: EditorState): Numbers {
  const hit = cache.get(state);
  if (hit) return hit;
  const model = state.field(syntaxModel), base = equationsOf(state), resolved = state.field(sections, false);
  const h1 = resolved?.size ? projectedHeadings(model, resolved).filter(h => h.level === 1) : [];
  const local = new Map<number, string>(), instances = new Map<number, Map<number, string>>();
  const inherited = (state.facet(renderContext) as ProjectionContext).instanceNumbers;
  const cell = (state.facet(renderContext) as ProjectionContext).cellNumbers;
  const result: Numbers = { equations: base, local: cell?.local ?? inherited ?? local, instances, references: cell?.references ?? new Map() };
  cache.set(state, result);
  if (!resolved?.size || inherited || cell) return result;
  const chapters = [...extractMetadata(model).headings.filter(h => h.level === 1), ...h1].sort((a,b) => a.from - b.from);
  const chapterOf = (from: number, source = -1) => {
    let low = 0, high = chapters.length;
    while (low < high) {
      const mid = (low + high) >>> 1, h = chapters[mid];
      if (h.from < from || (h.from === from && 'source' in h && Number(h.source) < source)) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  // Each occurrence has its own coordinates and its own labels, even for repeated links.
  const entries = objects(model).map(item => ({ ...item, source: -1, output: local }));
  for (const link of noteLinks(model)) {
    const fragment = resolved.get(link.target);
    if (!fragment?.mathSource) continue;
    const output = new Map<number, string>();
    const start = fragment.from, end = start + fragment.source.length;
    for (const item of objects(fragment.mathSource.model)) {
      if (item.from >= start && item.from < end) {
        instances.set(link.from, output);
        entries.push({ ...item, from: link.from, source: item.from, output });
      }
    }
  }
  const counts = new Map<string, number>();
  for (const entry of entries.sort((a,b) => a.from - b.from || a.source - b.source)) {
    const chapter = chapterOf(entry.from, entry.source), key = chapter + ':' + entry.group;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    const number = chapter + '-' + count;
    entry.output.set(entry.source < 0 ? entry.from : entry.source, number);
    if (entry.id) {
      const list = result.references.get(entry.id) ?? [];
      list.push({ from: entry.from, number });
      result.references.set(entry.id, list);
    }
  }
  if (!h1.length) return result;
  let previous = -1, count = 0;
  const numbers = new Map<number, string>();
  const events = [...base.equations.filter(e => e.counted).map(e => ({ from: e.from, source: -1 })),
    ...base.occurrences.filter(o => o.embed && o.number !== null)].sort((a,b) => a.from - b.from);
  const embedded = new Map<object, string>();
  for (const event of events) {
    const chapter = chapterOf(event.from, event.source);
    if (chapter !== previous) { previous = chapter; count = 0; }
    const number = `${chapter}-${++count}`;
    if (event.source === -1) numbers.set(event.from, number);
    else embedded.set(event, number);
  }
  const equations = base.equations.map(e => e.tag || !numbers.has(e.from) ? e : { ...e, number: numbers.get(e.from)! });
  const occurrences = base.occurrences.map(o => ({ ...o, number: o.embed ? embedded.get(o) ?? o.number :
    equations.find(e => e.from === o.from)?.number ?? o.number }));
  result.equations = { ...base, equations, occurrences, revision: base.revision + JSON.stringify(h1) };
  return result;
}

let navigation = 0;
export function scrollToEmbeddedHeading(path: string, heading: ProjectedHeading) {
  const token = ++navigation;
  // Navigate through the normal host route first so folds and virtualized lines are revealed.
  const deadline = performance.now() + 3000;
  const reveal = () => {
    if (token !== navigation || performance.now() > deadline) return;
    for (const [view, instance] of owners) {
      if (instance.path !== path || !view.dom.isConnected || view.state.selection.main.head !== heading.from) continue;
      for (const box of view.contentDOM.querySelectorAll<HTMLElement>('.cm-note-embed')) {
        if (box.closest('.cm-editor') !== view.dom || view.posAtDOM(box) - Number(box.dataset.sourceLength) !== heading.from) continue;
        const fragment = box.querySelector<HTMLElement>(':scope > .markdown-embed-content > .cm-note-fragment');
        const element = fragment?.querySelector<HTMLElement>('.cm-editor');
        const child = element && EditorView.findFromDOM(element);
        if (!child || !fragment || box.dataset.renderPending) continue;
        const position = heading.source - Number(fragment.dataset.sourceFrom);
        if (position < 0 || position > child.state.doc.length) return;
        if (!child.visibleRanges.some(range => range.from <= position && range.to >= position)) {
          child.dispatch({ effects: EditorView.scrollIntoView(position, { y: 'center' }) });
          const rect = child.dom.getBoundingClientRect();
          view.scrollDOM.scrollTop += rect.top + child.lineBlockAt(position).top - view.scrollDOM.getBoundingClientRect().top - view.scrollDOM.clientHeight / 2;
          continue;
        }
        const dom = child.domAtPos(position).node;
        const line = (dom instanceof Element ? dom : dom.parentElement)?.closest('.cm-line');
        if (line) { line.scrollIntoView({ block: 'center' }); return; }
      }
    }
    requestAnimationFrame(reveal);
  };
  requestAnimationFrame(reveal);
}
