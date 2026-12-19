import { host } from './host';
import { isAndroid } from './platform';
import { EditorSelection, Prec, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { extractMetadata, type MarkdownModel, type SourceSpan } from '@shale/markdown-core';
import { writingOperation } from './writing/editing';
import { livePreviewState } from './renderState';
import { sourceIsOpen } from './sourceControls';

export interface ClipboardContent { text: string; html?: string }
export interface ClipboardActionOptions { focus?: boolean; menu?: boolean }
export interface ClipboardOptions {
  source: () => { model: MarkdownModel; offset: number };
  writable: () => boolean;
  format: (text: string, view: EditorView, html?: string, range?: SourceSpan) => string;
  pasteImages?: (files: readonly File[], view: EditorView) => void | Promise<void>;
  reportError: (error: unknown) => void;
}
/** Android WebView may leave the async clipboard promise pending; the host bridge is the fallback. */
const ANDROID_CLIPBOARD_TIMEOUT = 1500;
function settled<T>(promise: Promise<T>, timeout: number): Promise<T | undefined> {
  return Promise.race([promise, new Promise<undefined>(resolve => setTimeout(resolve, timeout))]);
}

export function contentClipboard(options: ClipboardOptions) {
  const writable = (view: EditorView) => !view.state.readOnly && options.writable();
  const capture = (view: EditorView) => {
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
    return { selection, text: view.state.sliceDoc(from, to) };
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
    const changes = before.changeByRange(range => {
      const text = options.format(content.text, view, content.html, range);
      // HTML-only data without a recoverable formula is not an empty-text paste.
      // Preserve the selection instead of deleting it when the plain fallback is absent.
      if (!text && !content.text) return { range };
      return { changes: { from: range.from, to: range.to, insert: text }, range: EditorSelection.cursor(range.from + text.length) };
    });
    view.dispatch({ ...changes, annotations: writingOperation.of('paste'), userEvent: 'input.paste', scrollIntoView: true });
    return true;
  };
  const extension: Extension = Prec.highest(EditorView.domEventHandlers({
    copy(event, view) {
      if (!event.clipboardData) return false;
      const content = capture(view);
      if (!content) return false;
      event.clipboardData.setData('text/plain', content.text);
      event.preventDefault();
      return true;
    },
    cut(event, view) {
      if (!writable(view)) { event.preventDefault(); event.stopPropagation(); return true; }
      if (!event.clipboardData) return false;
      const content = capture(view);
      if (!content) return false;
      event.clipboardData.setData('text/plain', content.text);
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
      const text = event.clipboardData.getData('text/plain');
      const html = event.clipboardData.getData('text/html');
      if (!text && !html) return false;
      event.preventDefault();
      try { apply(view, { text, html: html || undefined }); }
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
      const before = view.state, content = capture(view);
      if (!content) return;
      try {
        await navigator.clipboard.writeText(content.text);
        if (!unchanged(view, before, menu)) return;
        if (cut && writable(view)) remove(view, content.selection);
        if (focus) view.focus();
      } catch (error) { options.reportError(error); }
    },
    async paste(view: EditorView, { focus = true, menu = false }: ClipboardActionOptions = {}) {
      if (!writable(view)) return;
      const before = view.state;
      const current = () => unchanged(view, before, menu) && writable(view);
      try {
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
              const text = item.types.includes('text/plain') ? await (await item.getType('text/plain')).text() : '';
              const html = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : undefined;
              // An empty sanitized read is not authoritative; ask the host clipboard.
              if (text || html) content = { text, html };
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
