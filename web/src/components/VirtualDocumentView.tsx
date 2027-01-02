import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { DocumentSession, extractMetadata, fragmentRange, resolveTarget } from '@shale/markdown-core';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { useStore, viewKey, viewModeFor } from '../lib/store';
import { captureTextContext, registerTabPositionFlusher, resolveTextAnchor, type VirtualTabPosition } from '../lib/tabPositions';
import { capturePagedPosition } from '../lib/tabPositionBindings';
import { createVaultRenderContext } from '../lib/vaultRenderContext';
import { isPagedSource, readingWindow, type VirtualDocument, type VirtualSource } from '../lib/virtualDocuments';
import { VirtualReadingSession, registerVirtualReading, type ReadingTarget } from '../lib/virtualReading';
import type { PdfSession } from '../lib/pdf/session';
import { activatePdfSession, usePagedSession, usePdfSession, usePdfSnapshot } from '../lib/pdf/react';
import { scrollInset, scrollToPdfPage, usePagedNavigation } from '../lib/pdf/navigation';
import { PagedToolbar, usePagedToolbar } from './PagedToolbar';
import { usePdfZoom } from '../lib/pdf/zoom';
import { openPagedMenu } from '../lib/pdf/menu';
import { PageSlot } from './PdfViewer';
import MarkdownView from './MarkdownView';
import VirtualOutlinePanel from './VirtualOutlinePanel';
import { MarkdownDocument } from './MarkdownDocument';
import { useExistingDocumentSnapshot } from '../lib/useDocumentSession';
import type { ViewMode } from '../lib/store';
import { documents } from '../lib/documents';
import { navigateTo } from '../lib/fragmentNavigation';
import { applyEdits, modify } from 'jsonc-parser';
import type { RenderContext } from '../lib/renderContext';
import { nonExecutingContext } from '../lib/renderContext';
import LoadingIndicator from './LoadingIndicator';
import { useContentReveal } from '../lib/contentReveal';
import '../styles/virtual-document.css';

function renameSource(reader: VirtualReadingSession, path: string) {
  return async (value: string) => {
    const title = value.trim();
    if (!title || title === '.' || title === '..' || /[\/#<>:"\\|?*\u0000-\u001f]/.test(title) || /[. ]$/.test(title))
      throw new Error('请输入有效的笔记标题，不能包含 #、斜杠或文件名保留字符');
    const configuration = documents.get(reader.document.path + '/.virtual-document.json')?.snapshot;
    if (configuration?.dirty || configuration?.saving || configuration?.conflict)
      throw new Error('请先保存或处理连续文档配置中的修改，再重命名来源');
    const to = path.slice(0, path.lastIndexOf('/') + 1) + title + path.slice(path.lastIndexOf('.'));
    await useStore.getState().renamePath(path, to, undefined, { path: reader.document.path, revision: reader.document.revision });
    reader.go({ path: to });
  };
}

const markdownText = (value: string) => value.replace(/[\\`*_[\]<>#]/g, '\\$&').replace(/[\r\n]/g, ' ');
const generatedServices: Pick<RenderContext, 'openMenu' | 'rawUrl' | 'files' | 'tags' | 'properties' | 'propertyTypes' | 'setPropertyType' | 'renderEmbed'> = {
  openMenu: menu => useStore.getState().openContextMenu(menu), rawUrl: target => target, files: () => [], tags: async () => [],
  properties: async () => [], propertyTypes: () => ({}), setPropertyType: async () => ({}), renderEmbed: async () => null,
};
function CoverIndex({ reader, stream }: { reader: VirtualReadingSession; stream: VirtualDocument['streams'][number] }) {
  const content = '# ' + markdownText(stream.title) + '\n\n' + stream.files.map((source, index) =>
    `${index + 1}. [${markdownText(source.title)}](<${source.path.split('/').map(part => encodeURIComponent(part).replace(/[()]/g, char => '%' + char.charCodeAt(0).toString(16))).join('/')}>)`).join('\n') + '\n';
  const session = useMemo(() => new DocumentSession(reader.document.path + '/.virtual-document-index.md', content, undefined, async () => ({})), [reader, content]);
  const context = useMemo(() => ({
    ...nonExecutingContext(createVaultRenderContext(session.id, {
      openMenu: generatedServices.openMenu, files: () => stream.files.map(source => source.path),
      openLink: () => {}, reportError: message => useStore.getState().notify(message),
    })),
    fileManagerTarget: { path: reader.document.path, folder: true },
    sourcePath: session.id, navigationId: reader.viewId,
    openLink: (target: string) => {
      const resolved = resolveTarget(target, session.id, stream.files.map(source => source.path));
      if (resolved.status === 'resolved') reader.go({ path: resolved.path });
    },
    reportError: (message: string) => useStore.getState().notify(message),
    renameTitle: async (value: string) => {
      const title = value.trim();
      if (!title || title.length > 200 || /[\r\n]/.test(title)) throw new Error('文档标题需要 1–200 个字符');
      const lease = await documents.acquire(reader.document.path + '/.virtual-document.json');
      try {
        const snapshot = lease.session.snapshot;
        if (snapshot.dirty || snapshot.saving || snapshot.conflict) throw new Error('请先保存或处理连续文档配置中的修改');
        const bom = snapshot.raw.startsWith('\ufeff') ? '\ufeff' : '', content = snapshot.raw.slice(bom.length);
        lease.session.setRawText(bom + applyEdits(content, modify(content, ['title'], title, {})));
        await lease.session.save();
        await useStore.getState().loadTree();
      } finally { lease.release(); }
    },
  }), [reader, session, stream]);
  return <nav aria-label="文档索引"><MarkdownView snapshot={session.snapshot} documentSession={session} analysis={session.analysis}
    mode="reading" layout="embedded" title={reader.document.title} context={context} /></nav>;
}

interface EditorLayoutScroll { read: () => number; commit: (before: number) => void }
function VirtualTextEditor({ path, reader, mode, target, layoutVersion = 0, configuration = false, layoutScroll }: {
  path: string; reader: VirtualReadingSession; mode: ViewMode; target?: ReadingTarget; layoutVersion?: number; configuration?: boolean;
  layoutScroll?: EditorLayoutScroll;
}) {
  const snapshot = useExistingDocumentSnapshot(path);
  const [editor, setEditor] = useState<EditorView | null>(null);
  const missingTarget = useRef<ReadingTarget>();
  const scrollLifecycle = useRef(layoutScroll); scrollLifecycle.current = layoutScroll;
  const layoutExtensions = useMemo(() => configuration ? [] : [ViewPlugin.fromClass(class {
    disposed = false;
    before: number | undefined;
    queued = false;
    constructor(view: EditorView) { this.measure(view); }
    measure(view: EditorView) {
      view.requestMeasure({ key: this,
        read: () => this.before ??= scrollLifecycle.current?.read() ?? 0,
        // CM may adjust an ancestor scroll container after measure writes.
        // Observe the completed synchronous measure before the next input.
        write: () => {
          if (this.queued) return;
          this.queued = true;
          queueMicrotask(() => {
            const before = this.before;
            this.before = undefined; this.queued = false;
            if (!this.disposed && before !== undefined) scrollLifecycle.current?.commit(before);
          });
        },
      });
    }
    update(update: ViewUpdate) { if (update.geometryChanged) this.measure(update.view); }
    docViewUpdate(view: EditorView) { this.measure(view); }
    destroy() { this.disposed = true; }
  })], [configuration]);
  useEffect(() => {
    const session = documents.get(path);
    if (!target || !session || !editor) return;
    const range = target.headingOccurrence !== undefined
      ? extractMetadata(session.analysis).headings.filter(heading => heading.text === target.fragment)[target.headingOccurrence]
      : target.fragment ? fragmentRange(session.analysis, target.fragment)?.focus : undefined;
    if (target.fragment !== undefined && !range) {
      if (missingTarget.current !== target) useStore.getState().notify('未找到大纲标题，内容可能已经改变');
      missingTarget.current = target;
      return;
    }
    missingTarget.current = undefined;
    if (target.scrollOnly && target.charOffset !== undefined) {
      const pos = resolveTextAnchor(editor.state.doc.toString(), target.charOffset, target.context);
      void navigateTo(path, { range: { from: pos, to: pos }, location: { path, viewId: reader.viewId, scrollAnchor: pos, scrollOffset: 0 }, viewId: reader.viewId, focus: false, history: false, scrollOnly: true }, editor);
      return;
    }
    const from = range?.from ?? (target.line !== undefined ? editor.state.doc.line(Math.min(editor.state.doc.lines, Math.max(1, target.line + 1))).from : undefined);
    if (from !== undefined) void navigateTo(path, { range: range ?? { from, to: from }, viewId: reader.viewId, focus: false, history: false, scrollOnly: target.scrollOnly }, editor);
  }, [target, path, editor, snapshot.version, layoutVersion]);
  const setMode = (next: ViewMode) => useStore.getState().setViewMode(next, reader.viewId);
  const rename = useMemo(() => configuration ? undefined : renameSource(reader, path), [configuration, reader, path]);
  return <div onFocusCapture={() => reader.activateSource(path)} onPointerDownCapture={() => reader.activateSource(path)}>
    <MarkdownDocument key={path} path={path} navigationId={reader.viewId} mode={mode} changeMode={setMode}
      configuration={configuration} transient={!configuration} renameTitle={rename} extensions={layoutExtensions} onReady={setEditor} />
  </div>;
}

interface PdfChapterProps {
  source: VirtualSource; reader: VirtualReadingSession; root: RefObject<HTMLDivElement>; width: number;
  target?: ReadingTarget; layoutVersion: number; onLayoutScroll: (delta: number) => void;
}
function PdfChapter(props: PdfChapterProps) {
  const { source, reader } = props;
  const session = usePagedSession(source.path, 'virtual:' + reader.viewId);
  return session ? <PdfChapterPages {...props} session={session} />
    : <p role="status" data-virtual-loading><LoadingIndicator size="inline" label="正在打开 PDF" /></p>;
}

function PdfChapterPages({ source, reader, root, width, target, layoutVersion, onLayoutScroll, session }: PdfChapterProps & { session: PdfSession }) {
  const state = usePdfSnapshot(session);
  const host = useRef<HTMLDivElement>(null);
  const onShown = useContentReveal(state.status === 'ready', host);
  usePagedNavigation(session, root, host, page => reader.go({ path: source.path, page }));
  useEffect(() => { if (state.status === 'ready') reader.outline(source.path, state.outline); }, [reader, source.path, state.status, state.outline]);
  useEffect(() => {
    if (state.status !== 'ready' || !target?.page) return;
    const frame = requestAnimationFrame(() => {
      scrollToPdfPage(root.current, host.current, target.page!, scrollInset(root.current), target.pageRatio ?? 0);
      session.observePage(target.page!);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, root, state.status, session, layoutVersion]);
  if (state.status === 'error') return <p role="alert">{state.error}</p>;
  return <div ref={host} className="virtual-pdf-pages" onPointerDown={() => {
    reader.activateSource(source.path); activatePdfSession(session);
  }} onContextMenu={event => openPagedMenu(session, event)}>
    {state.status !== 'ready' ? <p role="status" data-virtual-loading><LoadingIndicator onShown={onShown} size="inline" label="正在打开 PDF" /></p> : Array.from({ length: state.pageCount }, (_, index) =>
      <PageSlot key={index} page={index + 1} session={session} width={width} root={root} anchorWithin={host} onLayoutScroll={onLayoutScroll} />)}
  </div>;
}

// The cover occupies child zero. The remaining children include placeholders
// for unmounted sources, in stream order, regardless of the active window.
function sourceSlot(root: HTMLElement | null, index: number) {
  return index >= 0 ? root?.children[index + 1] as HTMLElement | undefined : undefined;
}

function sourceAtY(root: HTMLElement, y: number) {
  let low = 0, high = root.children.length - 2;
  if (high < 0) return -1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (sourceSlot(root, middle)!.getBoundingClientRect().bottom <= y) low = middle + 1;
    else high = middle;
  }
  return low;
}

function SourceSlot({ source, mounted, estimate, onMeasure, reader, root, width, target, layoutVersion, mode, onLayoutScroll, editorLayoutScroll }: {
  source: VirtualSource; mounted: boolean; estimate: number; onMeasure: (height: number) => void;
  reader: VirtualReadingSession; root: RefObject<HTMLDivElement>; width: number; target?: ReadingTarget; layoutVersion: number; mode: ViewMode;
  onLayoutScroll: (delta: number) => void;
  editorLayoutScroll: EditorLayoutScroll;
}) {
  const body = useRef<HTMLDivElement>(null), measure = useRef(onMeasure); measure.current = onMeasure;
  useLayoutEffect(() => {
    if (!mounted || !body.current) return;
    const measureBody = () => {
      if (!body.current || body.current.querySelector('[data-virtual-loading]')) return;
      // Formula/chart widgets have independent status nodes. They must never
      // suspend measurement of an otherwise loaded, virtualized chapter.
      const height = Math.ceil(body.current.getBoundingClientRect().height)
        + (parseFloat(getComputedStyle(body.current!.parentElement!).borderTopWidth) || 0);
      if (height > 0) measure.current(height);
    };
    const observer = new ResizeObserver(measureBody);
    // The loader can disappear without changing the estimated outer height.
    // Observe only its replacement, rather than every formula's SVG mutations.
    const loaded = new MutationObserver(() => {
      if (!body.current || body.current.querySelector('[data-virtual-loading]')) return;
      measureBody();
      loaded.disconnect();
    });
    observer.observe(body.current);
    if (body.current.querySelector('[data-virtual-loading]')) loaded.observe(body.current, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['data-virtual-loading'],
    });
    measureBody();
    return () => { observer.disconnect(); loaded.disconnect(); };
  }, [mounted]);
  return <section className="virtual-source" data-virtual-source={source.path} data-mounted={mounted} style={mounted ? { minHeight: estimate } : { height: estimate }}>
    {mounted && <div ref={body} className="virtual-source-body">
      {isPagedSource(source) && <SourceTitle source={source} reader={reader} />}
      {source.missing ? <p role="alert">来源文件已不存在：{source.path}</p> : source.kind === 'markdown'
        ? <VirtualTextEditor path={source.path} reader={reader} mode={mode} target={target} layoutVersion={layoutVersion} layoutScroll={editorLayoutScroll} />
        : <PdfChapter source={source} reader={reader} root={root} width={width} target={target} layoutVersion={layoutVersion} onLayoutScroll={onLayoutScroll} />}
    </div>}
  </section>;
}

function SourceTitle({ source, reader }: { source: VirtualSource; reader: VirtualReadingSession }) {
  const [ready, setReady] = useState(false);
  const session = useMemo(() => new DocumentSession(source.path, '', undefined, async () => ({})), [source.path]);
  const context = useMemo(() => ({ ...generatedServices, sourcePath: source.path, openLink: () => {}, renameTitle: renameSource(reader, source.path),
    reportError: (message: string) => useStore.getState().notify(message) }), [source.path, reader]);
  return <header className="virtual-source-header" data-virtual-loading={ready ? undefined : true}><MarkdownView snapshot={session.snapshot} mode="reading"
    layout="embedded" title={source.title} context={context} onReady={view => setReady(!!view)} /></header>;
}

function ContinuousReader({ reader }: { reader: VirtualReadingSession }) {
  const state = useSyncExternalStore(reader.subscribe, reader.getSnapshot);
  const stream = reader.document.streams.find(stream => stream.title === state.stream)!;
  const root = useRef<HTMLDivElement>(null), cover = useRef<HTMLElement>(null);
  const progress = reader.progress();
  const [layout, setLayout] = useState(() => ({ zoom: state.pdfZoom,
    heights: progress?.stream === stream.title && progress.heights.length === stream.files.length ? progress.heights
      : stream.files.map(file => isPagedSource(file) ? 1400 : Math.max(800, Math.min(16000, file.size / 2))) }));
  const measuredLayout = useRef(layout);
  // An external-store zoom update renders synchronously. Derive placeholders in
  // that same render, retaining measurements whose normal state commit is pending.
  // PDF outline updates can re-render between ResizeObserver entries in one batch.
  const heights = measuredLayout.current.zoom === state.pdfZoom ? measuredLayout.current.heights : measuredLayout.current.heights.map((height, index) =>
    isPagedSource(stream.files[index]) ? height * state.pdfZoom / measuredLayout.current.zoom : height);
  const heightRef = useRef(heights); heightRef.current = heights;
  const layoutVersion = useRef(0);
  const [window, setWindow] = useState({ first: 0, last: 1 });
  const mountedWindow = useRef(window);
  useLayoutEffect(() => { mountedWindow.current = window; }, [window]);
  const [width, setWidth] = useState(760);
  const stale = useStore(state => state.vaultSessionStale);
  const navigating = useRef(false);
  const zooming = useRef(false);
  const navigationIndex = useRef<number | null>(null);
  const anchor = useRef<{ index: number; offset: number } | null>(null);
  const observedTop = useRef(0);
  const correcting = useRef(false), correctionFrame = useRef(0), releaseFrame = useRef(0), navigationFrame = useRef(0);
  const pendingPredecessorCorrection = useRef(false);
  const noteScrollDelta = () => {
    const element = root.current;
    if (!element) return;
    // A correction may be waiting when the next wheel/touch event is delivered.
    // Move the logical anchor by that real scroll delta before restoring layout.
    if (anchor.current && navigationIndex.current === null) anchor.current.offset += element.scrollTop - observedTop.current;
    observedTop.current = element.scrollTop;
  };
  const captureAnchor = () => {
    const element = root.current;
    if (!element) return;
    noteScrollDelta();
    if (pendingPredecessorCorrection.current) return;
    // Until a real input releases navigation, only the requested source owns
    // the anchor. A transient DOM position must not rewrite its offset either.
    if (navigationIndex.current !== null) return;
    if (element.scrollTop < (cover.current?.offsetHeight ?? 0)) {
      anchor.current = null;
      reader.activateSource(undefined);
      return;
    }
    const top = element.getBoundingClientRect().top;
    // ResizeObserver runs after layout. Until its measurements have committed,
    // the DOM can already show a different chapter at the top while scrollTop
    // has not moved at all. Keep the previous identity through that interval.
    const { first, last } = mountedWindow.current;
    for (let index = first; index <= last; index++) {
      const slot = sourceSlot(element, index);
      const body = slot?.firstElementChild;
      if (!slot) continue;
      if (!body || body.querySelector('[data-virtual-loading]')) continue;
      const border = parseFloat(getComputedStyle(slot).borderTopWidth) || 0;
      if (Math.abs(body.getBoundingClientRect().height + border - heightRef.current[index]) > 2) return;
    }
    const visible = sourceAtY(element, top);
    const slot = sourceSlot(element, visible);
    if (!slot) return;
    // At a file boundary keep its next title as the anchor. An unresolved
    // predecessor has no text position to anchor inside yet.
    const next = sourceSlot(element, visible + 1);
    const useNext = next && (slot.querySelector('[data-virtual-loading]') || next.getBoundingClientRect().top < top + element.clientHeight);
    anchor.current = { index: useNext ? visible + 1 : visible, offset: top - (useNext ? next : slot).getBoundingClientRect().top };
    if (stream.files[visible]) reader.activateSource(stream.files[visible].path);
  };
  const updateWindow = () => {
    const element = root.current;
    // Navigation already mounts the target and both neighbours. Recomputing
    // from an expanded DOM and an as-yet unmeasured height table can evict the
    // predecessor and clamp scrollTop before its correction has committed.
    if (!element || correcting.current || pendingPredecessorCorrection.current || navigationIndex.current !== null) return;
    const next = readingWindow(heightRef.current, Math.max(0, element.scrollTop - (cover.current?.offsetHeight ?? 0)), element.clientHeight);
    setWindow(previous => previous.first === next.first && previous.last === next.last ? previous : next);
  };
  const restoreAnchor = () => {
    correcting.current = true;
    cancelAnimationFrame(correctionFrame.current); cancelAnimationFrame(releaseFrame.current);
    correctionFrame.current = requestAnimationFrame(() => {
      if (pendingPredecessorCorrection.current) return;
      noteScrollDelta();
      const element = root.current, current = anchor.current;
      const slot = sourceSlot(element, current?.index ?? -1);
      if (element && current && slot) {
        const target = reader.getSnapshot().target;
        const page = navigationIndex.current === current.index && target?.path === stream.files[current.index]?.path && target.page;
        if (page && scrollToPdfPage(element, slot, page, scrollInset(element), target.pageRatio ?? 0)) {
          current.offset = element.getBoundingClientRect().top - slot.getBoundingClientRect().top;
        } else element.scrollTop += slot.getBoundingClientRect().top - element.getBoundingClientRect().top + current.offset;
        observedTop.current = element.scrollTop;
      }
      releaseFrame.current = requestAnimationFrame(() => {
        if (pendingPredecessorCorrection.current) return;
        correcting.current = false; captureAnchor(); updateWindow();
      });
    });
  };
  const positionKey = reader.tabKey;
  const pendingPosition = useRef<VirtualTabPosition | undefined>();
  const captureVirtualPosition = (): VirtualTabPosition | undefined => {
    const element = root.current;
    if (!element || !element.isConnected || !element.clientHeight || element.closest('[hidden], [aria-hidden="true"]')) return undefined;
    const currentZoom = reader.getSnapshot().pdfZoom;
    const pdfZoom = currentZoom !== 1 ? currentZoom : undefined;
    const coverHeight = cover.current?.offsetHeight ?? 0;
    if (element.scrollTop < coverHeight) {
      return { kind: 'virtual', stream: stream.title, ...(pdfZoom !== undefined ? { pdfZoom } : {}), top: Math.max(0, Math.round(element.scrollTop)) };
    }
    const viewTop = element.getBoundingClientRect().top;
    const low = sourceAtY(element, viewTop + 16);
    if (low < 0) return { kind: 'virtual', stream: stream.title, ...(pdfZoom !== undefined ? { pdfZoom } : {}), top: Math.max(0, Math.round(element.scrollTop)) };
    const slot = sourceSlot(element, low);
    const source = stream.files[low];
    if (!slot || !source) return undefined;
    const slotOffset = Math.max(0, Math.round(viewTop - slot.getBoundingClientRect().top));
    if (isPagedSource(source)) {
      const pages = slot.querySelector<HTMLElement>('.virtual-pdf-pages');
      const paged = pages && capturePagedPosition(element, pages, currentZoom);
      if (paged) {
        return {
          kind: 'virtual',
          stream: stream.title,
          ...(pdfZoom !== undefined ? { pdfZoom } : {}),
          sourcePath: source.path,
          page: paged.page,
          pageRatio: paged.pageRatio,
          top: slotOffset,
        };
      }
      return { kind: 'virtual', stream: stream.title, ...(pdfZoom !== undefined ? { pdfZoom } : {}), sourcePath: source.path, top: slotOffset };
    }
    const cmEl = slot.querySelector<HTMLElement>('.virtual-text-source .cm-editor');
    const cmView = cmEl && EditorView.findFromDOM(cmEl);
    if (cmView) {
      const cmRect = cmView.contentDOM.getBoundingClientRect();
      const yInCm = viewTop - cmRect.top;
      if (yInCm >= 0 && yInCm <= cmRect.height) {
        const block = cmView.lineBlockAtHeight(yInCm);
        const line = cmView.state.doc.lineAt(block.from).number - 1;
        const context = captureTextContext(cmView.state.doc, block.from);
        return {
          kind: 'virtual',
          stream: stream.title,
          ...(pdfZoom !== undefined ? { pdfZoom } : {}),
          sourcePath: source.path,
          line,
          charOffset: block.from,
          lineOffset: Math.max(0, Math.round(yInCm - block.top)),
          ...(context ? { context } : {}),
        };
      }
    }
    return { kind: 'virtual', stream: stream.title, ...(pdfZoom !== undefined ? { pdfZoom } : {}), sourcePath: source.path, top: slotOffset };
  };
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    if (progress?.stream === stream.title) {
      element.scrollTop = progress.top;
    } else if (!reader.getSnapshot().target && positionKey) {
      const saved = useStore.getState().tabPositions[positionKey];
      if (saved?.kind === 'virtual' && saved.stream === stream.title) {
        if (!saved.sourcePath) {
          if (saved.top) element.scrollTop = saved.top;
        } else if (stream.files.some(file => file.path === saved.sourcePath)) {
          reader.go({
            path: saved.sourcePath,
            page: saved.page,
            pageRatio: saved.pageRatio,
            line: saved.line,
            charOffset: saved.charOffset,
            scrollOffset: saved.lineOffset ?? saved.top,
            context: saved.context,
            scrollOnly: true,
          });
        }
      }
    }
    observedTop.current = element.scrollTop;
    captureAnchor();
    updateWindow();
    const observer = new ResizeObserver(entries => { setWidth(Math.max(180, Math.min(900, entries[0].contentRect.width - 48))); updateWindow(); });
    observer.observe(element);
    let frame = 0;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    const flushPosition = () => {
      globalThis.clearTimeout(saveTimer);
      saveTimer = undefined;
      if (!positionKey || navigating.current || correcting.current || pendingPredecessorCorrection.current) return;
      if (reader.getSnapshot().target?.scrollOnly) return;
      const next = captureVirtualPosition() ?? pendingPosition.current;
      pendingPosition.current = undefined;
      if (next) useStore.getState().setTabPosition(positionKey, next);
    };
    const scroll = () => {
      noteScrollDelta();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!correcting.current && !navigating.current) captureAnchor();
        updateWindow();
        if (positionKey && !correcting.current && !navigating.current && !pendingPredecessorCorrection.current && navigationIndex.current === null) {
          const captured = captureVirtualPosition();
          if (captured) pendingPosition.current = captured;
          globalThis.clearTimeout(saveTimer);
          saveTimer = globalThis.setTimeout(flushPosition, 300);
        }
      });
    };
    const userScroll = (event: Event) => {
      if (event instanceof KeyboardEvent && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) return;
      // PDF zoom releases navigation together with its page anchor in beforeChange.
      // Releasing on Control or on the earlier wheel listener exposes pending chapter measurements.
      if (event instanceof WheelEvent && event.ctrlKey && !event.metaKey && !event.altKey && event.deltaY
        && (event.target as Element).closest('.virtual-pdf-pages')) return;
      cancelAnimationFrame(navigationFrame.current);
      navigating.current = false;
      navigationIndex.current = null;
      reader.releaseTarget();
    };
    element.addEventListener('scroll', scroll, { passive: true });
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) element.addEventListener(event, userScroll, { passive: true });
    const unregister = registerTabPositionFlusher(flushPosition);
    return () => {
      flushPosition();
      unregister();
      globalThis.clearTimeout(saveTimer);
      reader.remember(stream.title, element.scrollTop, heightRef.current);
      observer.disconnect();
      element.removeEventListener('scroll', scroll);
      for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) element.removeEventListener(event, userScroll);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(correctionFrame.current);
      cancelAnimationFrame(releaseFrame.current);
      cancelAnimationFrame(navigationFrame.current);
    };
  }, [reader]);
  useEffect(() => {
    if (!positionKey || navigating.current || correcting.current || pendingPredecessorCorrection.current) return;
    if (reader.getSnapshot().target?.scrollOnly) return;
    const next = captureVirtualPosition();
    if (next) useStore.getState().setTabPosition(positionKey, next);
  }, [state.stream, state.pdfZoom, positionKey]);
  useLayoutEffect(() => {
    if (!state.target || !root.current) return;
    if (state.target.path === reader.document.path) {
      cancelAnimationFrame(correctionFrame.current); cancelAnimationFrame(releaseFrame.current);
      navigating.current = false; correcting.current = false; navigationIndex.current = null; anchor.current = null;
      root.current.scrollTop = 0; observedTop.current = root.current.scrollTop;
      setWindow({ first: 0, last: Math.min(1, stream.files.length - 1) });
      return;
    }
    const index = stream.files.findIndex(file => file.path === state.target!.path);
    if (index < 0) return;
    navigating.current = true;
    navigationIndex.current = index;
    const fallbackOffset = state.target.scrollOnly && state.target.page === undefined && state.target.charOffset === undefined
      && state.target.line === undefined && state.target.scrollOffset ? state.target.scrollOffset : 0;
    anchor.current = { index, offset: fallbackOffset };
    observedTop.current = root.current.scrollTop;
    setWindow({ first: Math.max(0, index - 1), last: Math.min(stream.files.length - 1, index + 1) });
    navigationFrame.current = requestAnimationFrame(() => {
      const slot = sourceSlot(root.current, index);
      if (slot && root.current) {
        root.current.scrollTop += slot.getBoundingClientRect().top - root.current.getBoundingClientRect().top + fallbackOffset;
        observedTop.current = root.current.scrollTop;
      }
      navigating.current = false;
    });
    return () => cancelAnimationFrame(navigationFrame.current);
  }, [state.serial]);
  const measured = (index: number, height: number) => {
    const old = heightRef.current[index];
    if (Math.abs(old - height) < 2) return;
    noteScrollDelta();
    layoutVersion.current++;
    const next = [...heightRef.current]; next[index] = height; heightRef.current = next;
    if (anchor.current && index < anchor.current.index) {
      pendingPredecessorCorrection.current = true;
      correcting.current = true;
    }
    measuredLayout.current = { zoom: state.pdfZoom, heights: next };
    setLayout(measuredLayout.current);
  };
  useLayoutEffect(() => {
    // React can commit normal height state after the next animation frame.
    // Restore only once the corresponding section minHeight is present in the DOM.
    if (pendingPredecessorCorrection.current) {
      pendingPredecessorCorrection.current = false;
      restoreAnchor();
    } else updateWindow();
  }, [layout]);
  const pageLayoutScroll = (index: number, delta: number) => {
    // A predecessor PDF's full height is already handled by restoreAnchor.
    // While seeking, the requested source/page remains the only scroll owner.
    // Otherwise preserve a page within the current PDF without treating its
    // own layout compensation as fresh wheel/touch input.
    if (zooming.current || !root.current || !anchor.current || anchor.current.index !== index || navigationIndex.current !== null) return;
    noteScrollDelta();
    const before = root.current.scrollTop;
    root.current.scrollTop += delta;
    anchor.current.offset += root.current.scrollTop - before;
    observedTop.current = root.current.scrollTop;
  };
  const editorLayoutRead = () => {
    noteScrollDelta();
    return root.current?.scrollTop ?? 0;
  };
  const editorLayoutCommit = (index: number, before: number) => {
    const element = root.current, current = anchor.current;
    if (!element || !current) return;
    const delta = element.scrollTop - before;
    if (Math.abs(delta) < 0.01) return;
    observedTop.current = element.scrollTop;
    const target = reader.getSnapshot().target;
    if (current.index === index && navigationIndex.current === null) current.offset += delta;
    else if (current.index === index && target && (target.fragment || target.line !== undefined)) {
      const slot = sourceSlot(element, index);
      if (slot) current.offset = element.getBoundingClientRect().top - slot.getBoundingClientRect().top;
    } else restoreAnchor();
  };
  usePdfZoom(root, {
    zoom: state.pdfZoom,
    setZoom: reader.setPdfZoom,
    accepts: event => !!(event.target as Element).closest('.virtual-pdf-pages'),
    beforeChange: (_next, _previous, page) => {
      noteScrollDelta();
      cancelAnimationFrame(navigationFrame.current); cancelAnimationFrame(correctionFrame.current); cancelAnimationFrame(releaseFrame.current);
      const path = page.closest<HTMLElement>('[data-virtual-source]')?.dataset.virtualSource;
      const index = stream.files.findIndex(source => source.path === path);
      navigating.current = false; correcting.current = true; zooming.current = true;
      navigationIndex.current = index >= 0 ? index : null;
      reader.releaseTarget();
    },
    afterChange: page => {
      const element = root.current;
      const source = page.closest<HTMLElement>('[data-virtual-source]');
      const index = stream.files.findIndex(item => item.path === source?.dataset.virtualSource);
      if (element && source && index >= 0) {
        anchor.current = { index, offset: element.getBoundingClientRect().top - source.getBoundingClientRect().top };
        observedTop.current = element.scrollTop;
        reader.activateSource(stream.files[index].path);
      }
      zooming.current = false; correcting.current = pendingPredecessorCorrection.current; navigationIndex.current = null;
      updateWindow();
    },
  });
  if (stale) return <p role="alert">Vault 已切换，请重新加载；源文件草稿保留。</p>;
  return <div ref={root} className="virtual-document-scroll" tabIndex={0} aria-label="连续文档阅读" data-pdf-zoom={state.pdfZoom}>
    <article ref={cover} className="virtual-document-cover">
      <CoverIndex reader={reader} stream={stream} />
    </article>
    {stream.files.map((source, index) => <SourceSlot key={source.path} source={source} mounted={index >= window.first && index <= window.last}
      estimate={heights[index]} onMeasure={height => measured(index, height)} reader={reader} root={root} width={Math.max(180, width * state.pdfZoom)}
      onLayoutScroll={delta => pageLayoutScroll(index, delta)}
      editorLayoutScroll={{ read: editorLayoutRead, commit: before => editorLayoutCommit(index, before) }}
      layoutVersion={layoutVersion.current} mode={state.mode}
      target={state.target?.path === source.path ? state.target : undefined} />)}
  </div>;
}

export default function VirtualDocumentView({ document, viewId = 'main', tabId }: { document: VirtualDocument; viewId?: string; tabId?: string }) {
  const mode = useStore(state => viewModeFor(state, viewId, tabId));
  const positionKey = tabId ?? viewKey(useStore.getState(), viewId) ?? undefined;
  const reader = useMemo(() => {
    const saved = positionKey ? useStore.getState().tabPositions[positionKey] : undefined;
    return new VirtualReadingSession(document, viewId, viewModeFor(useStore.getState(), viewId, tabId), positionKey ?? viewId,
      saved?.kind === 'virtual' ? saved : undefined);
  }, [document.path, viewId, tabId, positionKey]);
  useLayoutEffect(() => reader.setMode(mode), [reader, mode]);
  useLayoutEffect(() => reader.replaceDocument(document), [reader, document]);
  useEffect(() => registerVirtualReading(reader), [reader]);
  const snapshot = useSyncExternalStore(reader.subscribe, reader.getSnapshot);
  const stream = reader.document.streams.find(stream => stream.title === snapshot.stream)!;
  const pdf = usePdfSession(snapshot.configuration ? null : snapshot.activeSource ?? null, 'virtual:' + viewId);
  const toolbar = usePagedToolbar(viewId, !!pdf, tabId);
  const sourceIdentity = stream.files.map(file => file.path).join('\0');
  return <section className="virtual-document-view" data-virtual-document={document.path} onKeyDown={toolbar.onFind}>
    {pdf && <PagedToolbar key={pdf.path} session={pdf} viewId={viewId} zoom={snapshot.pdfZoom} setZoom={reader.setPdfZoom} {...toolbar} />}
    {snapshot.configuration
      ? <VirtualTextEditor path={document.path + '/.virtual-document.json'} reader={reader} mode="source" configuration />
      : <ContinuousReader key={snapshot.stream + sourceIdentity} reader={reader} />}
    {!snapshot.configuration && <VirtualOutlinePanel reader={reader} rail />}
  </section>;
}
