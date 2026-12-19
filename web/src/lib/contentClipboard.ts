import { referenceMime, webReferenceMime as browserMime, writeStructured } from './clipboard';
import { host } from './host';
import { isAndroid } from './platform';
import { EditorSelection, Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { createContentTarget, validContentTargetId, analyzeMarkdown, contentTargets, extractMetadata, isGlobalContentTarget, parseLinkTarget, type MarkdownModel, type SourceSpan } from '@shale/markdown-core';
import { syntaxModel } from './syntaxModel';
import { writingOperation } from './writing/editing';
import { livePreviewState } from './renderState';
import { sourceIsOpen } from './sourceControls';

export const CONTENT_CLIPBOARD_MIME = referenceMime;
interface Payload {
  version: 1;
  source: string;
  token: string;
  mode: 'copy' | 'cut';
  text: string;
  ids: string[];
  reference?: string;
}
interface CutEntry { payload: Payload; source: () => MarkdownModel | undefined; moved: boolean }
export interface ClipboardContent { text: string; metadata?: string; html?: string }
export interface ClipboardActionOptions { asReference?: boolean; focus?: boolean; menu?: boolean }
export interface ClipboardOptions {
  source: () => { identity: string; model: MarkdownModel; offset: number; read: () => MarkdownModel | undefined };
  writable: () => boolean;
  projection: () => boolean;
  format: (text: string, view: EditorView, internal: boolean, html?: string, range?: SourceSpan) => string;
  pasteImages?: (files: readonly File[], view: EditorView) => void | Promise<void>;
  reportError: (error: unknown) => void;
}

function definitionBounds(target: ReturnType<typeof contentTargets>['targets'][number]): SourceSpan {
  return { from: Math.min(target.from, ...target.protectedSpans.map(span => span.from)),
    to: Math.max(target.to, ...target.protectedSpans.map(span => span.to)) };
}

export class ContentClipboardPolicy {
  private selections = new Map<string, { payload: Payload; selection: SourceSpan; version: number; read: () => MarkdownModel | undefined }>();
  private cuts = new Map<string, CutEntry>();
  capture(model: MarkdownModel, selection: SourceSpan, source: string, mode: Payload['mode'], currentSource: () => MarkdownModel | undefined): ClipboardContent {
    const text = model.text.slice(selection.from, selection.to);
    const ids = contentTargets(model).targets.filter(target => {
      // Answer blocks have no source marker to clone or remove.
      if (!target.protectedSpans.length) return false;
      const bounds = definitionBounds(target);
      return bounds.from >= selection.from && bounds.to <= selection.to;
    }).map(target => target.id);
    const payload: Payload = { version: 1, source, mode, text, ids, token: crypto.randomUUID() };
    if (mode === 'copy') {
      const exact = contentTargets(model).targets.find(target => [target, target.focus, definitionBounds(target)].some(span =>
        span.from === selection.from && model.text.slice(span.from, span.to).trimEnd() === text.trimEnd()));
      payload.reference = exact?.id;
      if (!exact) {
        this.selections.set(payload.token, { payload, selection, version: model.version, read: currentSource });
        if (this.selections.size > 32) this.selections.delete(this.selections.keys().next().value!);
      }
    }
    if (mode === 'cut') {
      this.cuts.set(payload.token, { payload, source: currentSource, moved: false });
      if (this.cuts.size > 64) this.cuts.delete(this.cuts.keys().next().value!);
    }
    return { text, metadata: JSON.stringify(payload) };
  }
  reference(content: ClipboardContent) {
    const data = JSON.parse(content.metadata ?? '{}');
    if (!data || data.text !== content.text || !content.text) throw Error('剪贴板中没有可用的 Shale 引用');
    const id = data.kind === 'reference' ? data.id : data.version === 1 && data.mode === 'copy' ? data.reference : undefined;
    if (typeof id === 'string' && validContentTargetId(id)) return { id, embed: data.kind !== 'reference' || data.embed === true };
    const entry = this.selections.get(data.token);
    const model = entry?.read();
    if (!entry || !model || model.version !== entry.version || JSON.stringify(entry.payload) !== content.metadata ||
        model.text.slice(entry.selection.from, entry.selection.to) !== content.text)
      throw Error('无法定位原选区，请重新复制');
    return { entry, model, embed: true };
  }

  prepare(content: ClipboardContent, destination: MarkdownModel, allowMove = true): { text: string; commit: () => void } {
    const unchanged = () => ({ text: content.text, commit: () => {} });
    if (!content.metadata) return unchanged();
    let payload: Payload;
    try {
      payload = JSON.parse(content.metadata);
      if (payload.version !== 1 || payload.text !== content.text || typeof payload.source !== 'string' ||
        typeof payload.token !== 'string' || !['copy', 'cut'].includes(payload.mode) ||
        !Array.isArray(payload.ids) || payload.ids.some(id => typeof id !== 'string')) return unchanged();
    } catch { return unchanged(); }
    const model = analyzeMarkdown(content.text);
    const definitions = contentTargets(model).targets.filter(target => payload.ids.includes(target.id));
    if (!definitions.length) return unchanged();
    const entry = this.cuts.get(payload.token);
    const source = entry?.source();
    const idsIn = (candidate: MarkdownModel) => {
      const metadata = contentTargets(candidate);
      return new Set([...metadata.targets.map(target => target.id), ...metadata.issues.map(issue => issue.id)]);
    };
    const sourceIds = source ? idsIn(source) : undefined;
    const destinationIds = idsIn(destination);
    const move = allowMove && payload.mode === 'cut' && entry && !entry.moved && entry.payload.text === payload.text &&
      JSON.stringify(entry.payload.ids) === JSON.stringify(payload.ids) &&
      entry.payload.source === payload.source && sourceIds && definitions.every(target => !sourceIds.has(target.id) && !destinationIds.has(target.id));
    if (move) return { text: content.text, commit: () => { entry.moved = true; } };
    const mapping = new Map(definitions.map(target => [target.id, `${target.kind === 'callout' ? target.type : target.kind === 'message' ? target.id.slice(0, 5) : target.id.split('-')[0]}-${crypto.randomUUID().replace(/-/g, '')}`]));
    const edits: { from: number; to: number; insert: string }[] = [];
    for (const target of definitions) for (const span of target.protectedSpans) {
      const token = '^' + target.id;
      const raw = model.text.slice(span.from, span.to);
      const at = raw.indexOf(token);
      if (at >= 0) edits.push({ from: span.from + at + 1, to: span.from + at + token.length, insert: mapping.get(target.id)! });
    }
    const metadata = extractMetadata(model);
    const remap = (span: SourceSpan, raw: string) => {
      const destination = raw.trim().replace(/^<|>$/g, '');
      const parsed = parseLinkTarget(destination);
      const ownPath = parsed.path && parsed.path.replace(/\.(md|markdown)$/i, '') === payload.source.replace(/\.(md|markdown)$/i, '');
      if (!(isGlobalContentTarget(destination) || ((!parsed.path || ownPath) && parsed.fragment.startsWith('^')))) return;
      const id = parsed.fragment.slice(1), replacement = mapping.get(id);
      if (!replacement) return;
      if (ownPath) {
        const at = raw.indexOf(destination);
        edits.push({ from: span.from + at, to: span.from + at + destination.length, insert: '^' + replacement });
        return;
      }
      const at = raw.indexOf('^' + id);
      if (at >= 0) edits.push({ from: span.from + at + 1, to: span.from + at + 1 + id.length, insert: replacement });
    };
    for (const link of metadata.linkOccurrences) {
      if (link.kind === 'wiki') {
        const from = link.from + (link.embed ? 3 : 2);
        const raw = model.text.slice(from, link.to - 2);
        const alias = raw.search(/(?<!\\)\|/);
        remap({ from, to: link.to - 2 }, alias < 0 ? raw : raw.slice(0, alias));
      }
    }
    for (const node of model.nodes) if (node.name === 'URL' &&
      (metadata.linkOccurrences.some(link => link.kind !== 'wiki' && node.from >= link.from && node.to <= link.to) ||
        metadata.linkDefinitions.some(definition => node.from >= definition.from && node.to <= definition.to)))
      remap(node, model.text.slice(node.from, node.to));
    let text = model.text;
    for (const edit of edits.sort((left, right) => right.from - left.from)) text = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
    return { text, commit: () => { if (entry) entry.moved = true; } };
  }
}

const policy = new ContentClipboardPolicy();

export async function pasteAsReference(view: EditorView) {
  const before = view.state;
  if (before.readOnly || view.composing) return;
  const items = await navigator.clipboard.read();
  const item = items.find(item => item.types.includes(browserMime) && item.types.includes('text/plain'));
  if (!item) throw Error('剪贴板中没有可用的 Shale 引用');
  const text = await (await item.getType('text/plain')).text();
  const metadata = await (await item.getType(browserMime)).text();
  const result = policy.reference({ text: text.replace(/\r\n/g, '\n'), metadata });
  const valid = () => view.dom.isConnected && !view.state.readOnly && !view.composing &&
    view.state.doc === before.doc && view.state.selection.eq(before.selection);
  if (!valid()) return;
  let id = result.id;
  if (result.entry) {
    const { entry, model } = result;
    const { documents } = await import('./documents');
    if (!valid()) return;
    const session = documents.get(entry.payload.source);
    if (!session || session.analysis.text !== model.text || session.snapshot.version !== entry.version ||
        session.snapshot.conflict || session.snapshot.locked) throw Error('来源已变化或不可编辑，请重新复制');
    const prepared = createContentTarget(model, entry.selection, 'range');
    id = prepared.id;
    if (session.id === before.field(syntaxModel).id) {
      if (before.doc.toString() !== model.text || before.selection.ranges.some(r => r.from <= entry.selection.to && r.to >= entry.selection.from))
        throw Error('不能在原选区内嵌入自身');
      view.dispatch({ changes: [...prepared.changes, ...before.selection.ranges.map(r =>
        ({ from: r.from, to: r.to, insert: `![[^${id}]]` }))], userEvent: 'input.paste' });
      view.focus(); return;
    }
    if (prepared.changes.length) session.edit(entry.version, prepared.changes, 'input.content-reference');
  }
  if (!id || !valid()) return;
  view.dispatch({ ...view.state.replaceSelection(`${result.embed ? '!' : ''}[[^${id}]]`), userEvent: 'input.paste', scrollIntoView: true });
  view.focus();
}

/** Android WebView may leave the async clipboard promise pending; the host bridge is the fallback. */
const ANDROID_CLIPBOARD_TIMEOUT = 1500;
function settled<T>(promise: Promise<T>, timeout: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>(resolve => setTimeout(resolve, timeout))]);
}

export function contentClipboard(options: ClipboardOptions) {
  const writable = (view: EditorView) => !view.state.readOnly && options.writable();
  const capture = (view: EditorView, cut: boolean) => {
    if (view.state.selection.ranges.length !== 1 || view.state.selection.main.empty) return undefined;
    const source = options.source(), original = view.state.selection.main;
    let selection = view.state.selection;
    const line = view.state.doc.lineAt(original.from);
    if (view.state.field(livePreviewState, false) && original.to > line.to) {
      const heading = extractMetadata(source.model).headings.find(heading => heading.from >= line.from + source.offset &&
        heading.from <= original.from + source.offset && heading.to <= line.to + source.offset);
      if (heading && /^#{1,7}[\t ]+$/.test(source.model.text.slice(heading.from, original.from + source.offset)) &&
          !sourceIsOpen(view.state, { from: heading.from - source.offset, to: heading.to - source.offset })) {
        const from = heading.from - source.offset;
        // Dragging from the first painted character lands after the concealed
        // marker. A multiline Markdown copy/cut must retain that full heading.
        selection = EditorSelection.single(original.anchor < original.head ? from : original.anchor,
          original.anchor < original.head ? original.head : from);
      }
    }
    const { from, to } = selection.main;
    return { selection, content: policy.capture(source.model, { from: from + source.offset, to: to + source.offset }, source.identity,
      cut && !options.projection() ? 'cut' : 'copy', source.read) };
  };
  // Async operations stay valid while content and selection are unchanged.
  // Focus, blur and decoration transactions replace the state object only. A
  // menu action was already validated on click; returning focus to the editor
  // may re-read the DOM selection, so it keeps its selection unless content changed.
  const unchanged = (view: EditorView, before: EditorView['state'], keep: boolean) =>
    view.state.doc === before.doc && (keep || view.state.selection.eq(before.selection));
  const at = (view: EditorView, selection: EditorSelection) =>
    view.state.selection.eq(selection) ? view.state : view.state.update({ selection }).state;
  const remove = (view: EditorView, selection = view.state.selection) => {
    if (!writable(view)) return;
    view.dispatch({ ...at(view, selection).replaceSelection(''), userEvent: 'delete.cut' });
  };
  const apply = (view: EditorView, content: ClipboardContent, selection = view.state.selection) => {
    if (!writable(view) || view.composing || !content.text && !content.html) return false;
    const before = at(view, selection);
    const prepared: ReturnType<ContentClipboardPolicy['prepare']>[] = [];
    const changes = before.changeByRange(range => {
      const result = policy.prepare(content, before.field(syntaxModel), before.selection.ranges.length === 1);
      prepared.push(result);
      const text = options.format(result.text, view, !!content.metadata, content.html, range);
      // HTML-only data without a recoverable formula is not an empty-text paste.
      // Preserve the selection instead of deleting it when the plain fallback is absent.
      if (!text && !content.text) return { range };
      return { changes: { from: range.from, to: range.to, insert: text }, range: EditorSelection.cursor(range.from + text.length) };
    });
    view.dispatch({ ...changes, annotations: writingOperation.of('paste'), userEvent: 'input.paste', scrollIntoView: true });
    if (!view.state.doc.eq(before.doc)) for (const result of prepared) result.commit();
    return true;
  };
  const write = async (content: ClipboardContent) => {
    if (content.metadata && await writeStructured(content.text, content.metadata)) return;
    if (content.metadata && (JSON.parse(content.metadata) as Payload).ids.length)
      throw new Error('当前剪贴板不支持内容标识格式，复制或剪切未完成');
    await navigator.clipboard.writeText(content.text);
  };
  const extension: Extension = Prec.highest(EditorView.domEventHandlers({
    copy(event, view) {
      if (!event.clipboardData) return false;
      const content = capture(view, false);
      if (!content) return false;
      event.clipboardData.setData('text/plain', content.content.text);
      event.clipboardData.setData(CONTENT_CLIPBOARD_MIME, content.content.metadata!);
      event.preventDefault();
      // Chromium stores event data and async web formats in different native flavors.
      if (event.isTrusted && !isAndroid()) void writeStructured(content.content.text, content.content.metadata!);
      return true;
    },
    cut(event, view) {
      if (!writable(view)) { event.preventDefault(); event.stopPropagation(); return true; }
      if (!event.clipboardData) return false;
      const content = capture(view, true);
      if (!content) return false;
      event.clipboardData.setData('text/plain', content.content.text);
      event.clipboardData.setData(CONTENT_CLIPBOARD_MIME, content.content.metadata!);
      event.preventDefault();
      try { remove(view, content.selection); } catch (error) { options.reportError(error); }
      return true;
    },
    paste(event, view) {
      if (!writable(view)) { event.preventDefault(); event.stopPropagation(); return true; }
      if (!event.clipboardData || view.composing) return false;
      if (event.clipboardData.files.length) {
        event.preventDefault();
        if (options.pasteImages) {
          event.stopPropagation();
          try { void Promise.resolve(options.pasteImages(Array.from(event.clipboardData.files), view)).catch(options.reportError); }
          catch (error) { options.reportError(error); }
        }
        return true;
      }
      const metadata = event.clipboardData.getData(CONTENT_CLIPBOARD_MIME) || event.clipboardData.getData(browserMime);
      const text = event.clipboardData.getData('text/plain');
      const html = event.clipboardData.getData('text/html');
      if (!text && !html) return false;
      event.preventDefault();
      if (event.isTrusted && !metadata && !html && /\^[\p{L}\p{N}_]+-/u.test(text) && navigator.clipboard.read && !isAndroid()) {
        const before = view.state;
        void navigator.clipboard.read().then(async items => {
          const item = items.find(item => item.types.includes(browserMime));
          return item ? (await item.getType(browserMime)).text() : undefined;
        }).catch(() => undefined).then(extra => {
          if (view.dom.isConnected && unchanged(view, before, false)) apply(view, { text, metadata: extra });
        }).catch(options.reportError);
        return true;
      }
      try { apply(view, { text, metadata: metadata || undefined, html: html || undefined }); }
      catch (error) { options.reportError(error); }
      return true;
    },
  }));
  const clipboard = { extension,
    /**
     * `menu` keeps the selection validated by the menu click; `focus: false`
     * keeps a touch-opened menu from raising the soft keyboard.
     */
    async copy(view: EditorView, cut = false, { focus = true, menu = false }: ClipboardActionOptions = {}) {
      if (cut && !writable(view)) return;
      const before = view.state, content = capture(view, cut);
      if (!content) return;
      try {
        await write(content.content);
        if (!unchanged(view, before, menu)) return;
        if (cut && writable(view)) remove(view, content.selection);
        if (focus) view.focus();
      } catch (error) { options.reportError(error); }
    },
    async paste(view: EditorView, { focus = true, menu = false, asReference = false }: ClipboardActionOptions = {}) {
      if (!writable(view)) return;
      const before = view.state;
      const current = () => unchanged(view, before, menu) && writable(view);
      try {
        if (asReference) { await pasteAsReference(view); return; }
        let content: ClipboardContent | undefined;
        if (navigator.clipboard.read) {
          let items: ClipboardItems | undefined;
          try { items = await (isAndroid() ? settled(navigator.clipboard.read(), ANDROID_CLIPBOARD_TIMEOUT) : navigator.clipboard.read()); } catch { }
          if (items) {
            if (items.some(item => item.types.some(type => type.startsWith('image/')))) {
              const files: File[] = [];
              for (const item of items) {
                const type = item.types.find(type => type.startsWith('image/'));
                if (!type) continue;
                const blob = await item.getType(type);
                const extension = type === 'image/jpeg' ? 'jpg' : type === 'image/svg+xml' ? 'svg' : type.split('/')[1] || 'png';
                files.push(new File([blob], `image.${extension}`, { type }));
              }
              if (current()) {
                if (!view.state.selection.eq(before.selection)) view.dispatch({ selection: before.selection });
                await options.pasteImages?.(files, view);
              }
              return;
            }
            for (const item of items) if (item.types.includes('text/plain') || item.types.includes('text/html')) {
              const metadataType = item.types.find(type => type === browserMime || type === CONTENT_CLIPBOARD_MIME);
              const text = item.types.includes('text/plain') ? await (await item.getType('text/plain')).text() : '';
              const html = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : undefined;
              // An empty sanitized read is not authoritative; ask the host clipboard.
              if (text || html) content = { text, html, metadata: metadataType ? await (await item.getType(metadataType)).text() : undefined };
              break;
            }
          }
        }
        content ??= { text: await host.readClipboardText() };
        if (current()) { apply(view, content, before.selection); if (focus) view.focus(); }
      } catch (error) { options.reportError(error); }
    },
  };
  clipboard.extension = [extension, keymap.of([
    { mac: 'Ctrl-c', run: view => { void clipboard.copy(view); return true; } },
    { mac: 'Ctrl-x', run: view => { void clipboard.copy(view, true); return true; } },
    { mac: 'Ctrl-v', run: view => { void clipboard.paste(view); return true; } },
  ])];
  return clipboard;
}
