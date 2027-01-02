import { localFilePath } from './localFileLinks';
import { messageHeading } from './agentHeaderDecorations';
import { contentNumberBefore, EmbedSections, fragmentHeadings, numbered, projectedNumbers, sections, type ProjectionContext } from './contentReferenceProjection';
import { headingOffset } from './embedProperties';
import { originalMarkdown } from './embedProjection';
import { embedHeadingRequest, rewriteEmbedHeading, fenceKind, fenceLabels } from '@shale/markdown-core';
import { cells, cellView } from './tableNavigation';
import { formulaTargets } from './pointerActions';
import { mountHtmlAttachment } from './htmlAttachment';
import { convertCodeToHtml } from './codeHtmlAttachment';
import { answerTargetBefore, academicBlocks, contentReferenceLabel, contentCaption, htmlContents, htmlCaption, isHtmlTarget, parsePagedReference, type HtmlContent } from '@shale/markdown-core';
import { calloutConfigurationSnapshot, subscribeCalloutConfiguration } from './calloutConfiguration';
import { createPropertyEditor, disposePropertyEditor } from './propertyEditor';
import {
  Decoration,
  DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { EditorState, EditorSelection, MapMode, Prec, StateField, StateEffect, type ChangeDesc, type Range } from '@codemirror/state';
import { getIndentUnit, foldedRanges } from '@codemirror/language';
import { markdownListLine } from './listLayout';
import { calloutStyle } from './calloutStyles';
import { iconPaths, setIcon } from './icons';
import { diagramRenderer, watchDiagram } from './diagrams';
import { SvgDiagramWidget, bindSvgAttachment } from './svgDiagram';
import { openLightbox } from './imageLightbox';
import { imageMenuItems } from './imageMenu';
import { bindImageResize, bindFragmentImageResize } from './imageResize';
import { bindDarkMedia } from './mediaFilter';
import { resolveImageReference, subscribeImageReferences } from './imageReferences';
import { imageAt, imageCaption, imageEmbeds, imageReferenceText, isImageTarget, isTableCellRange, parseImageParameters, wikiLinkParts, type ImageEmbed } from '@shale/markdown-core';
import { applyImagePresentation, presentHtmlImages, markdownImageAt } from './imagePresentation';
import { VIDEO_EXT_RE, AUDIO_EXT_RE } from './media';
import { syntaxModel, blockModel, documentMetadata, embeddedFormulasField, setEmbeddedFormulas, sourceOf } from './syntaxModel';
import { compositionSelection, selectionForReveal } from './editorSelection';
import { sourceButton, sourceIsOpen, sourceOwns, forceRendered } from './sourceControls';
import { answerCopyButton, blockActionButton, blockControls, knownReferenceButtons, referenceButtons } from './blockControls';
import { livePreviewState, livePreviewReadonly, setLivePreviewEnabled, setLivePreviewReadonly, requestHtmlRender, htmlRenderedState } from './renderState';
export { livePreviewState, livePreviewReadonly, setLivePreviewEnabled, setLivePreviewReadonly, htmlRenderedState } from './renderState';
import { BODY_HEADING_NODE, BODY_HEADING_LEVEL, bodyHeadingParts, changeTable, deleteTableSelection, editTableCell, type SourceChange, type TableModel, type TableOperation, type SourceSpan, stripQuotePrefix, sourceLinePrefix, selectionTouches, selectionPartiallyTouches, sanitizeHtmlFragment as sanitizeHtml } from '@shale/markdown-core';
import { contextOf, renderContext, type FragmentController, type RenderMenuItem as LpMenuItem } from './renderContext';
import { followRenderedLink, revealNavigation } from './fragmentNavigation';
import { bindLinkActions } from './linkHotkeys';
import { bindRenderedLink } from './linkPreview';
import { renderMath, readMathMetrics, type MathMetrics, mathDefinitionContext, subscribeMathConfiguration } from './mathjax';
import { editorMathRegions, mathSourceVisible, mathPreview, mathPreviewTex } from './writing/latex/editor_context/mathPresentation';
import { decorationInputsChanged } from './decorationDependencies';
import { blockEffectOwns } from './blocks/model';
import { diagramLanguage, sourceBlockReplacement, sourceBlockPresentation } from './blockLayout';
import { RenderLifetime } from './shale/renderLifetime';
import { vimAllowsInsert } from './vimState';
import { vimSettings } from './vimSettings';
import { enterVimNormal } from './nativeVim';
import { createLoadingElement } from './loadingElement';
import { equationLabel, equationReferenceText, equationReferenceName, equationTarget, equationAt, equationOccurrenceBefore, embeddedFormulas, embedEquationContext, wikiDestination, parseLinkTarget, isGlobalContentTarget, contentTargets, type Equation, type EquationContext, type EquationOccurrence, type MarkdownModel } from '@shale/markdown-core';
import { PagedEmbedWidget } from './pagedEmbed';

/**
 * Live Preview for CodeMirror 6 — an Shale-style WYSIWYG editing mode.
 *
 * Formatting is *rendered* (bold is bold, italic italic, code monospaced, headings
 * sized, links/embeds/checkboxes become widgets) while the raw Markdown syntax is
 * concealed. Syntax for a given span is revealed only when the caret is inside
 * THAT span — not the whole paragraph — so editing one word never dumps raw
 * markup across the line. (PRD FR-2)
 */

/**
 * Start Shale's "Add file property" flow: focus a new property-key field in
 * the Properties widget and open the key suggester dropdown — the same UI the
 * widget's own "+ Add property" button drives. If the note has no frontmatter
 * yet, an empty block is created first so the widget (and its button) renders.
 * Requires Live Preview, non-readonly — the caller switches to live mode first.
 */
export function triggerAddProperty(view: EditorView): void {
  if (view.state.readOnly) return;
  const click = (): boolean => {
    const btn = view.dom.querySelector<HTMLElement>('.cm-props-add');
    if (!btn) return false;
    btn.scrollIntoView({ block: 'nearest' });
    btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    return true;
  };
  if (click()) return;
  if (!/^---\r?\n[\s\S]*?\r?\n---/.test(view.state.doc.toString())) {
    view.dispatch({ changes: { from: 0, to: 0, insert: '---\n\n---\n\n' } });
  }
  // The widget mounts on the next decoration build; poll briefly for its button.
  let tries = 0;
  const iv = window.setInterval(() => {
    if (click() || ++tries > 30) window.clearInterval(iv);
  }, 25);
}

/* ---------------- widgets ---------------- */

interface EquationLinkMount {
  controller: AbortController; stop?: () => void;
  read: () => { equation: Equation; model: MarkdownModel; path: string; length: number } | undefined;
}
const equationLinkMounts = new WeakMap<HTMLElement, EquationLinkMount>();

type HighlightRole = '' | 'mid' | 'start' | 'end' | 'solo';
function highlightClasses(role: HighlightRole): string {
  if (!role) return '';
  if (role === 'solo') return ' cm-highlight cm-highlight-start cm-highlight-end cm-highlight-solo';
  if (role === 'start') return ' cm-highlight cm-highlight-start';
  if (role === 'end') return ' cm-highlight cm-highlight-end';
  return ' cm-highlight';
}

class WikilinkWidget extends WidgetType {
  destroy(dom: HTMLElement) {
    const mount = equationLinkMounts.get(dom); equationLinkMounts.delete(dom);
    mount?.controller.abort(); mount?.stop?.();
  }
  /** `aria` = default display text, set when an alias overrides it (like Shale).
   * `local` = nearest preceding explicit formula instance in this note; it decides the shown number. */
  constructor(readonly target: string, readonly label: string, readonly embed: boolean, readonly aria: string | undefined, readonly alias: string | null, readonly sourceLength: number, readonly sourcePath?: string, readonly local?: EquationOccurrence, readonly previewFrom?: number, readonly highlight: HighlightRole = '', readonly contentNumber?: string) {
    super();
  }
  eq(o: WikilinkWidget) {
    return o.contentNumber === this.contentNumber && o.target === this.target && o.label === this.label && o.embed === this.embed && o.aria === this.aria && o.alias === this.alias && o.sourceLength === this.sourceLength && o.sourcePath === this.sourcePath
      && o.previewFrom === this.previewFrom && o.highlight === this.highlight && !o.local === !this.local && o.local?.number === this.local?.number;
  }
  toDOM(view: EditorView) {
    const a = document.createElement('a');
    a.className = 'cm-hmd-internal-link cm-wikilink internal-link' + (this.embed ? ' embed' : '') + highlightClasses(this.highlight);
    if (this.previewFrom !== undefined) {
      const from = this.previewFrom;
      a.textContent = this.label;
      a.href = '#';
      a.onmousedown = event => event.preventDefault();
      a.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        view.dispatch({ effects: EditorView.scrollIntoView(from, { y: 'center' }) });
      };
      return a;
    }
    a.dataset.menuLink = this.target;
    a.textContent = this.label;
    const destination = parseLinkTarget(this.target);
    if (isGlobalContentTarget(this.target)) {
      const context = contextOf(view), controller = new AbortController();
      const mount: EquationLinkMount = { controller, read: () => undefined }; equationLinkMounts.set(a, mount);
      if (context.answerMode === 'preview' && context.previewTarget) {
        void context.previewTarget(destination.fragment).then(target => {
          if (controller.signal.aborted) return;
          if (target) {
            const prefix = this.alias === null && (target.number || target.messageNumber) && target.sourcePath !== context.sourcePath
              ? sourceName(target.sourcePath) + '/' : '';
            a.textContent = prefix + contentReferenceLabel(target, this.alias, calloutConfigurationSnapshot().configuration);
          }
          a.classList.toggle('is-unresolved', !target);
          view.requestMeasure();
        }).catch(() => { if (!controller.signal.aborted) a.classList.add('is-unresolved'); });
      } else void context.renderEmbed(this.target, controller.signal).then(note => {
        if (controller.signal.aborted) return;
        const paint = () => {
          if (controller.signal.aborted) return;
          const data = note?.read(), model = data?.mathSource?.model;
          const original = model && contentTargets(model).targets.find(candidate => '^' + candidate.id === destination.fragment);
          const target = original && this.contentNumber ? { ...original, number: this.contentNumber } : original;
          const file = sourceName(note?.path ?? '');
          const external = target?.kind === 'message' ? note?.path !== context.sourcePath : target?.number && !this.contentNumber;
          const prefix = file && this.alias === null && external ? file + '/' : '';
          // A configured Callout may use an eq/fig/etc raw type. Resolve the
          // concrete structural kind before choosing equation presentation.
          const equation = target?.kind === 'equation' && data?.equations ? equationTarget(data.equations, destination.fragment) : undefined;
          mount.read = () => equation && model && note ? { equation, model, path: note.path, length: this.sourceLength } : undefined;
          a.toggleAttribute('data-equation-reference', !!equation);
          a.textContent = equation ? equationReferenceText(equation, this.alias, this.local, file)
            : target ? prefix + contentReferenceLabel(target, this.alias, calloutConfigurationSnapshot().configuration) : this.label;
          a.title = target?.label ?? this.target;
          a.classList.toggle('is-unresolved', !target);
          view.requestMeasure();
        };
        const stopNote = note?.subscribe(paint), stopConfiguration = subscribeCalloutConfiguration(paint);
        mount.stop = () => { stopNote?.(); stopConfiguration(); }; paint();
      }).catch(() => { if (!controller.signal.aborted) a.classList.add('is-unresolved'); });
    } else if (equationReferenceName(destination.fragment) !== undefined) a.classList.add('is-unresolved');
    if (this.aria && equationReferenceName(destination.fragment) === undefined) a.setAttribute('aria-label', this.aria);
    bindRenderedLink(a, view, this.target);
    return a;
  }
  ignoreEvent() {
    return false;
  }
}

const htmlWidgetHeights = new Map<string, number>();
function rememberHtmlHeight(key: string, height: number) {
  if (!Number.isFinite(height) || height <= 0) return;
  if (htmlWidgetHeights.size >= 500 && !htmlWidgetHeights.has(key)) {
    const oldest = htmlWidgetHeights.keys().next().value;
    if (oldest !== undefined) htmlWidgetHeights.delete(oldest);
  }
  htmlWidgetHeights.set(key, Math.round(height));
}
function hashHtmlKey(code: string): string {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) { h ^= code.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${code.length}:${(h >>> 0).toString(36)}`;
}

const htmlAttachmentMounts = new WeakMap<HTMLElement, { stop: () => void; revealed: boolean; length: number }>();
class HtmlAttachmentWidget extends WidgetType {
  constructor(readonly target: string, readonly length: number, readonly content: HtmlContent, readonly identity: object, readonly revealed: boolean) { super(); }
  private get heightKey() { return 'attach:' + (this.content.attachment?.id ?? this.target); }
  get estimatedHeight() {
    const fixed = this.content.attachment?.parameters.height;
    if (fixed) return fixed;
    return htmlWidgetHeights.get(this.heightKey) ?? -1;
  }
  eq(other: HtmlAttachmentWidget) { return other.target === this.target && other.length === this.length &&
    other.revealed === this.revealed && other.identity === this.identity && other.content.number === this.content.number && other.content.attachment?.rawAlias === this.content.attachment?.rawAlias && other.content.attachment?.id === this.content.attachment?.id; }
  updateDOM(wrap: HTMLElement, _view: EditorView, previous: HtmlAttachmentWidget) {
    if (previous.target !== this.target || previous.identity !== this.identity) return false;
    const mount = htmlAttachmentMounts.get(wrap);
    if (mount) { mount.revealed = this.revealed; mount.length = this.length; }
    if (this.revealed) wrap.dataset.imageSourceLength = String(this.length);
    else delete wrap.dataset.imageSourceLength;
    this.present(wrap); return true;
  }
  private present(wrap: HTMLElement) {
    const embed = this.content.attachment!;
    const parameters = embed.parameters;
    wrap.toggleAttribute('data-fixed-width', !!parameters.width);
    wrap.style.width = parameters.width ? `${parameters.width}px` : '100%';
    const content = wrap.querySelector<HTMLElement>(':scope > .cm-html-content');
    if (content) {
      content.style.height = parameters.height ? `${parameters.height}px` : '';
      content.style.overflow = parameters.height ? 'auto' : '';
    }
    wrap.dataset.imageAlign = parameters.align;
    wrap.toggleAttribute('data-image-center', parameters.align === 'center');
    wrap.toggleAttribute('data-image-full', parameters.full);
    const caption = wrap.querySelector<HTMLElement>(':scope > .cm-image-caption');
    if (caption) caption.textContent = htmlCaption(this.content);
  }
  ignoreEvent() { return true; }
  toDOM(view: EditorView) {
    const context = contextOf(view), doc = view.dom.ownerDocument, wrap = doc.createElement('div');
    wrap.className = 'cm-html-attachment cm-image-wrap';
    if (this.revealed) wrap.dataset.imageSourceLength = String(this.length);
    const content = doc.createElement('div'); content.className = 'cm-html-content';
    const mount = { stop: () => {}, revealed: this.revealed, length: this.length };
    const range = () => {
      const source = sourceOf(view.state), from = view.posAtDOM(wrap) - (mount.revealed ? mount.length : 0);
      const current = htmlContents(source.model).find(entry => entry.representation === 'attachment' && entry.from === source.from + from);
      if (!current) throw new Error('原 HTML 已变化，请重试');
      return { from, to: from + current.to - current.from };
    };
    const controls = blockControls(view, { range, kind: 'html' }, view.state.readOnly ? undefined : sourceButton(view, range, 'HTML 附件引用'));
    const caption = doc.createElement('span'); caption.className = 'cm-image-caption';
    wrap.append(controls, content, caption); this.present(wrap);
    const key = this.heightKey;
    const stopFrame = mountHtmlAttachment(content, context.rawUrl(this.target), this.target, () => view.requestMeasure(), undefined, {
      height: htmlWidgetHeights.get(key),
      measured: height => rememberHtmlHeight(key, height),
    });
    const stopResize = bindImageResize(view, wrap);
    mount.stop = () => { stopResize(); stopFrame(); };
    htmlAttachmentMounts.set(wrap, mount);
    return wrap;
  }
  destroy(dom: HTMLElement) { htmlAttachmentMounts.get(dom)?.stop(); htmlAttachmentMounts.delete(dom); }
}

const imageReferenceMounts = new WeakMap<HTMLElement, RenderLifetime>();
class ImageReferenceWidget extends WidgetType {
  constructor(readonly target: string, readonly alias: string | null, readonly length: number, readonly model: MarkdownModel, readonly at: number, readonly highlight: HighlightRole = '') { super(); }
  eq(other: ImageReferenceWidget) {
    return other.target === this.target && other.alias === this.alias && other.length === this.length && other.model === this.model && other.at === this.at && other.highlight === this.highlight;
  }
  destroy(element: HTMLElement) { imageReferenceMounts.get(element)?.unload(); imageReferenceMounts.delete(element); }
  toDOM(view: EditorView) {
    const anchor = view.dom.ownerDocument.createElement('a');
    anchor.className = 'cm-hmd-internal-link cm-wikilink internal-link' + highlightClasses(this.highlight); anchor.dataset.menuLink = this.target;
    anchor.dataset.imageReference = this.target;
    anchor.textContent = imageReferenceText(undefined, this.alias, this.target) ?? 'Fig. ?';
    anchor.href = this.target; anchor.dataset.previewLink = this.target;
    const lifetime = new RenderLifetime(); imageReferenceMounts.set(anchor, lifetime);
    let generation = 0;
    let resolved: Awaited<ReturnType<typeof resolveImageReference>> | undefined;
    bindLinkActions(anchor, intent => {
      if (resolved?.sourcePath && resolved.line !== undefined)
        contextOf(view).openLink(resolved.sourcePath, { ...intent, source: view, line: resolved.line });
      else followRenderedLink(view, this.target, intent);
    });
    const paint = () => {
      const version = ++generation, context = contextOf(view);
      void resolveImageReference(this.target + (this.alias === null ? '' : '|' + this.alias), context.sourcePath,
        this.model, this.at, lifetime.signal, context.files()).then(reference => {
        if (lifetime.signal.aborted || version !== generation) return;
        resolved = reference;
        anchor.textContent = reference.label ?? imageReferenceText(undefined, this.alias, this.target) ?? 'Fig. ?';
        anchor.classList.toggle('is-unresolved', this.alias === null && reference.status !== 'resolved');
        anchor.title = reference.image ? imageCaption(reference.image) : this.target;
        view.requestMeasure();
      }).catch(error => {
        if (!lifetime.signal.aborted) { anchor.classList.add('is-unresolved'); context.reportError?.(String(error)); }
      });
    };
    lifetime.register(subscribeImageReferences(paint)); paint();
    return anchor;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) {
    super();
  }
  eq(o: CheckboxWidget) {
    return o.checked === this.checked && o.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.className = 'cm-task-checkbox';
    box.checked = this.checked;
    box.onmousedown = (e) => {
      e.preventDefault();
      if (view.state.readOnly) return;
      view.dispatch({ changes: { from: this.pos, to: this.pos + 1, insert: this.checked ? ' ' : 'x' } });
    };
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

const imageMounts = new WeakMap<HTMLElement, RenderLifetime>();
class ImageWidget extends WidgetType {
  destroy(dom: HTMLElement) { const lifetime = imageMounts.get(dom); imageMounts.delete(dom); lifetime?.unload(); }
  /** `width`/`height` from the image attributes `![[img|#width=300#height=200]]`. */
  constructor(readonly src: string, readonly alt: string, readonly width?: number, readonly height?: number, readonly ro = false, readonly target = src, readonly image?: ImageEmbed, readonly sourceLength = 0) {
    super();
  }
  eq(o: ImageWidget) {
    return o.sourceLength === this.sourceLength && o.src === this.src && o.alt === this.alt && o.width === this.width && o.height === this.height && o.ro === this.ro && o.target === this.target && o.image?.number === this.image?.number && o.image?.rawAlias === this.image?.rawAlias;
  }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const wrap = doc.createElement('span');
    const lifetime = new RenderLifetime(); imageMounts.set(wrap, lifetime);
    if (this.sourceLength) wrap.dataset.imageSourceLength = String(this.sourceLength);
    applyImagePresentation(wrap, this.target, this.alt, this.image);
    lifetime.register(bindDarkMedia(wrap, () => wrap.hasAttribute('data-image-dark')));
    const img = doc.createElement('img');
    const context = contextOf(view);
    const local = context.localImage && localFilePath(this.target, context.agentPageId);
    if (local) {
      wrap.dataset.localTarget = this.target;
      wrap.dataset.renderPending = 'true';
      void context.localImage!(local).then(src => {
        delete wrap.dataset.renderPending;
        if (!lifetime.signal.aborted) img.src = src;
      }).catch(() => {
        delete wrap.dataset.renderPending;
        if (!lifetime.signal.aborted) img.dispatchEvent(new Event('error'));
      });
    } else img.src = this.src;
    img.alt = this.alt;
    img.className = 'cm-embed-image image-embed';
    img.draggable = false;
    img.addEventListener('load', () => view.requestMeasure(), { once: true, signal: lifetime.signal });
    if (this.width) img.width = this.width;
    if (this.height) {
      img.height = this.height;
      img.style.height = this.height + 'px';
    }
    // Missing attachment → Shale-style "could not be found" box.
    img.addEventListener('error', () => {
      img.remove();
      wrap.querySelectorAll('.cm-image-resize').forEach((h) => h.remove());
      wrap.dataset.renderError = 'image';
      const miss = doc.createElement('span');
      miss.textContent = '';
      wrap.appendChild(miss);
      embedNotFound(miss, this.alt);
    }, { once: true, signal: lifetime.signal });
    // Plain click (no drag) → full-screen zoom/pan viewer.
    img.addEventListener('click', (e) => {
      e.preventDefault();
      openLightbox(img.src, this.alt, this.image?.parameters ?? parseImageParameters(this.target, this.alt));
    }, { signal: lifetime.signal });
    wrap.prepend(img);
    if (wrap.hasAttribute('data-image-svg')) lifetime.register(bindSvgAttachment(wrap, img));

    if (this.image && !contextOf(view).sourceFragment) wrap.append(blockControls(view, {
      range: () => {
        const from = view.posAtDOM(wrap) - this.sourceLength, model = view.state.field(syntaxModel);
        const image = imageEmbeds(model).find(image => image.from === from);
        if (!image) throw new Error('原图片已变化，请重试');
        return image;
      }, kind: 'figure',
    }));

    lifetime.register(bindImageResize(view, wrap));
    return wrap;
  }
}

/** Embedded audio/video player for `![[clip.mp4]]` / `![[song.mp3]]` (FR-2). */
class MediaWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly kind: 'video' | 'audio',
    readonly width?: number,
  ) {
    super();
  }
  eq(o: MediaWidget) {
    return o.src === this.src && o.kind === this.kind && o.width === this.width;
  }
  // Let the native player controls receive pointer/keyboard events (same as the
  // note-embed widget) instead of CodeMirror handling them.
  ignoreEvent() {
    return true;
  }
  toDOM() {
    const wrap = document.createElement('span');
    wrap.className = `cm-media-wrap cm-media-${this.kind}`;
    const el = document.createElement(this.kind) as HTMLMediaElement;
    el.src = this.src;
    el.controls = true;
    el.preload = 'metadata';
    el.className = this.kind === 'video' ? 'cm-embed-video media-embed' : 'cm-embed-audio media-embed';
    if (this.kind === 'video' && this.width) (el as HTMLVideoElement).width = this.width;
    // Missing attachment → Shale-style "could not be found" box.
    el.onerror = () => {
      el.remove();
      const miss = document.createElement('span');
      wrap.appendChild(miss);
      embedNotFound(miss, this.alt);
    };
    wrap.appendChild(el);
    return wrap;
  }
}

/* ---------------- callouts (§21) — constants shared with Reading view ---------------- */

/** Presents the type token/separator; custom title text stays native and editable. */
class CalloutHeadWidget extends WidgetType {
  constructor(readonly icon: string, readonly type: string, readonly label: string, readonly hasTitle: boolean, readonly quoteGap: string) { super(); }
  eq(o: CalloutHeadWidget) { return o.icon === this.icon && o.type === this.type && o.label === this.label && o.hasTitle === this.hasTitle && o.quoteGap === this.quoteGap; }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-callout-head' + (this.hasTitle ? ' has-custom-title' : '');
    const icon = document.createElement('span');
    icon.className = 'cm-callout-icon';
    icon.dataset.quoteGap = this.quoteGap;
    icon.innerHTML = this.icon;
    span.appendChild(icon);
    const type = document.createElement('span');
    type.className = 'cm-callout-type' + (this.hasTitle ? '' : ' cm-callout-title');
    type.dataset.calloutType = this.type;
    type.textContent = this.label;
    span.appendChild(type);
    return span;
  }
  ignoreEvent(event: Event) { return event.type === 'mousedown'; }
}

/** Flex order puts the button after the title without a widget at the IME insertion point. */
class CalloutFoldWidget extends WidgetType {
  constructor(readonly folded: boolean, readonly titleFrom: number) { super(); }
  eq(o: CalloutFoldWidget) { return o.folded === this.folded && o.titleFrom === this.titleFrom; }
  toDOM(view: EditorView) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'cm-callout-fold' + (this.folded ? ' is-folded' : '');
    control.setAttribute('aria-label', this.folded ? '展开 Callout' : '折叠 Callout');
    control.setAttribute('aria-expanded', String(!this.folded));
    control.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + iconPaths['chevron-down'] + '</svg>';
    control.addEventListener('mousedown', event => { event.preventDefault(); });
    control.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      if (view.composing) return;
      const block = view.state.field(blockModel).containers.find(block => block.kind === 'callout' && block.from === this.titleFrom);
      const hidesCaret = !this.folded && block && view.state.selection.ranges.some(range => range.to >= block.bodyFrom && range.from <= block.to);
      view.dispatch({ effects: toggleCalloutFold.of(this.titleFrom),
        ...(hidesCaret ? { selection: { anchor: view.state.doc.lineAt(this.titleFrom).to } } : {}),
      });
    });
    return control;
  }
  ignoreEvent() { return true; }
}

/** Smallest code block or Callout containing a control's own position, read at click time. */
function containerAt(view: EditorView, dom: HTMLElement, kind: 'code' | 'callout'): SourceSpan {
  const at = view.posAtDOM(dom);
  const owner = view.state.field(blockModel).containers.filter(block => block.kind === kind && block.from <= at && at <= block.to)
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0];
  return owner ?? { from: at, to: at };
}

/** Reference buttons for an editable code block, placed on its first line. */
class CodeReferenceWidget extends WidgetType {
  constructor(readonly kind: ReturnType<typeof fenceKind>, readonly answer?: SourceSpan) { super(); }
  eq(other: CodeReferenceWidget) { return this.kind === other.kind && this.answer === other.answer; }
  toDOM(view: EditorView) {
    const controls = blockControls(view);
    controls.append(...referenceButtons(view, { range: () => this.answer ?? containerAt(view, controls, 'code'), kind: this.kind }));
    return controls;
  }
  ignoreEvent() { return true; }
}

/** Callout actions apply only to the owning Callout, never to its child blocks. */
class CalloutControlsWidget extends WidgetType {
  constructor(readonly reference: boolean, readonly canEditSource: boolean, readonly answer?: SourceSpan) { super(); }
  eq(other: CalloutControlsWidget) {
    return other.answer === this.answer && other.reference === this.reference && other.canEditSource === this.canEditSource;
  }
  toDOM(view: EditorView) {
    const controls = document.createElement('span'); controls.className = 'cm-callout-controls';
    const range = () => containerAt(view, controls, 'callout');
    if (this.reference) controls.append(...referenceButtons(view, { range: () => this.answer ?? range(), kind: 'callout' }));
    if (this.canEditSource) controls.appendChild(sourceButton(view, range, 'Callout'));
    return controls;
  }
  ignoreEvent() { return true; }
}

/* ---------------- math (locally bundled MathJax, loaded on demand) ---------------- */

// CM can transfer equal widgets' DOM to a new WidgetType instance. Resources
// belong to that DOM mount, so destroy must not depend on the creator instance.
interface MathMount {
  controller?: AbortController; stop: () => void;
  measure(): MathMetrics | undefined;
  render(metrics: MathMetrics): void;
  update(widget: MathWidget): void;
}
const mathMounts = new WeakMap<HTMLElement, MathMount>();
const mathMeasureKey = {};
function scheduleMathMeasure(view: EditorView) {
  view.requestMeasure({ key: mathMeasureKey, read: () => {
    const changes: { dom: HTMLElement; mount: MathMount; metrics: MathMetrics }[] = [];
    for (const dom of view.contentDOM.querySelectorAll<HTMLElement>('.cm-math-rendered')) {
      if (dom.closest('.cm-content') !== view.contentDOM) continue;
      const mount = mathMounts.get(dom), metrics = mount?.measure();
      if (mount && metrics) changes.push({ dom, mount, metrics });
    }
    return changes;
  }, write: changes => {
    for (const { dom, mount, metrics } of changes) if (mathMounts.get(dom) === mount && dom.isConnected) mount.render(metrics);
  } });
}
class MathWidget extends WidgetType {
  destroy(dom: HTMLElement) {
    const mount = mathMounts.get(dom); mathMounts.delete(dom);
    mount?.controller?.abort(); mount?.stop();
  }
  constructor(readonly tex: string, readonly display: boolean, readonly range?: { from: number; to: number }, readonly number?: string, readonly anchor?: string, readonly definitions: readonly string[] = [], readonly preview = false, readonly highlight: HighlightRole = '') {
    super();
  }
  eq(o: MathWidget) {
    return o.tex === this.tex && o.display === this.display && o.range?.from === this.range?.from && o.range?.to === this.range?.to && o.number === this.number && o.anchor === this.anchor && o.preview === this.preview && o.highlight === this.highlight && o.definitions.length === this.definitions.length && o.definitions.every((d,i) => d === this.definitions[i]);
  }
  updateDOM(dom: HTMLElement, _view: EditorView, previous: MathWidget) {
    const mount = mathMounts.get(dom);
    if (!mount || this.display !== previous.display || !this.range || !previous.range || (this.range.from !== previous.range.from && this.tex !== previous.tex)) return false;
    mount.update(this);
    return true;
  }
  toDOM(view: EditorView) {
    const span = document.createElement('span');
    span.className = 'cm-math-rendered' + (this.display ? ' math-block' : ' math-inline');
    const body = document.createElement('span');
    body.className = 'cm-math-body';
    body.dataset.mathFontMetrics = '';
    const status = document.createElement('span'); status.className = 'cm-math-status';
    status.setAttribute('role', 'status'); status.setAttribute('aria-label', '正在渲染公式');
    status.replaceChildren(createLoadingElement(document, { size: 'inline', label: '正在渲染公式' }));
    body.appendChild(status); span.appendChild(body);
    span.dataset.renderPending = 'true';
    span.setAttribute('aria-busy', 'true');
    let widget: MathWidget = this, previous: MathMetrics | undefined, invalid = true;
    formulaTargets.set(span, () => widget);
    const present = () => {
      span.classList.toggle('cm-math-edit-preview', widget.preview);
      span.classList.toggle('cm-numbered-equation', Boolean(widget.number));
      span.classList.toggle('cm-highlight', Boolean(widget.highlight));
      span.classList.toggle('cm-highlight-start', widget.highlight === 'start' || widget.highlight === 'solo');
      span.classList.toggle('cm-highlight-end', widget.highlight === 'end' || widget.highlight === 'solo');
      span.classList.toggle('cm-highlight-solo', widget.highlight === 'solo');
      if (widget.anchor) span.dataset.equationId = widget.anchor;
      else delete span.dataset.equationId;
      span.querySelector(':scope > .cm-equation-number')?.remove();
      if (widget.number) {
        const label = document.createElement('span'); label.className = 'cm-equation-number'; label.textContent = widget.number;
        span.appendChild(label);
      }
      span.querySelector(':scope > .cm-block-controls')?.remove();
      if (widget.display && widget.range && !widget.preview) {
        const range = widget.range, formula = editorMathRegions(view.state).find(region => region.from === range.from && region.to === range.to);
        const equation = equationAt(projectedNumbers(view.state).equations, range.from);
        const controls = blockControls(view,
          widget.display && equation?.referenceable && !equation.ambiguous ? { range: () => widget.range!, kind: 'equation' } : undefined,
          view.state.readOnly ? undefined : sourceButton(view, () => widget.range!, '公式', {
            selection: formula ? { from: formula.bodyFrom, to: formula.bodyTo } : range }));
        if (contextOf(view).answerMode && !controls.childElementCount)
          controls.append(answerCopyButton(view, () => widget.range!, '复制公式'));
        span.appendChild(controls);
      } else if (widget.range && !widget.preview && contextOf(view).answerMode) {
        const controls = blockControls(view);
        controls.append(answerCopyButton(view, () => widget.range!, '复制公式'));
        span.appendChild(controls);
      }
    };
    const mount: MathMount = {
      stop: () => {},
      update: next => {
        const changed = widget.tex !== next.tex || widget.preview !== next.preview ||
          widget.definitions.length !== next.definitions.length || widget.definitions.some((definition, index) => definition !== next.definitions[index]);
        widget = next; present();
        if (changed) {
          mount.controller?.abort(); invalid = true;
          span.dataset.renderPending = 'true'; span.setAttribute('aria-busy', 'true');
          scheduleMathMeasure(view);
        }
      },
      measure: () => {
        const container = widget.display ? span.parentElement : view.contentDOM;
        if (!container) return;
        if (!span.isConnected || !container.clientWidth) return;
        const metrics = readMathMetrics(body, container);
        if (!invalid && previous?.em === metrics.em && previous.ex === metrics.ex && previous.containerWidth === metrics.containerWidth && previous.family === metrics.family) return;
        return metrics;
      },
      render: metrics => {
        previous = metrics; invalid = false;
        mount.controller?.abort();
        const controller = new AbortController(); mount.controller = controller;
        span.dataset.renderPending = 'true';
        span.setAttribute('aria-busy', 'true');
        if (body.querySelector('[data-mathjax-version]')) status.remove();
        else {
          status.setAttribute('role', 'status'); status.setAttribute('aria-label', '正在渲染公式');
          status.replaceChildren(createLoadingElement(document, { size: 'inline', label: '正在渲染公式' }));
          body.replaceChildren(status);
        }
        const { model, from } = sourceOf(view.state);
        void renderMath(body, widget.tex, widget.display, controller.signal, { transient: widget.preview,
          sourcePath: contextOf(view).sourcePath, definitions: mathDefinitionContext(model, (widget.range?.from ?? 0) + from), metrics })
        .then(() => { if (!controller.signal.aborted) { span.classList.remove('mod-error'); span.removeAttribute('title'); } })
        .catch(error => {
          if (controller.signal.aborted) return;
          span.classList.add('mod-error');
          span.title = `Formula rendering failed: ${error instanceof Error ? error.message : String(error)}`;
          const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'btn secondary'; retry.textContent = '重试';
          retry.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
          retry.addEventListener('click', event => {
            event.preventDefault(); event.stopPropagation(); invalid = true; scheduleMathMeasure(view);
          });
          status.setAttribute('role', 'alert'); status.removeAttribute('aria-label');
          status.replaceChildren('公式渲染失败 ', retry); body.appendChild(status);
        })
        .finally(() => {
          if (controller.signal.aborted) return;
          // The SVG changes line heights. Ready means CM has measured those
          // heights too, so the next native pointer event uses current geometry.
          view.requestMeasure({ read: () => undefined, write: () => {
            if (!controller.signal.aborted) { delete span.dataset.renderPending; span.removeAttribute('aria-busy'); }
          } });
        });
      },
    };
    mathMounts.set(span, mount);
    mount.stop = subscribeMathConfiguration(() => { invalid = true; scheduleMathMeasure(view); });
    present();
    scheduleMathMeasure(view);
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-hr-widget';
    span.appendChild(document.createElement('hr'));
    return span;
  }
}

/* ---------------- note embeds (transclusion, like Shale ![[note]]) ---------------- */

function embedNotFound(el: HTMLElement, target: string) {
  el.classList.add('cm-embed-missing');
  el.textContent = `"${target}" could not be found.`;
}

function sourceName(path: string) {
  return path.split(/[\\/]/).pop()!.replace(/\.(?:md|markdown|board)$/i, '');
}

const sameInstances = (a: readonly EquationOccurrence[], b: readonly EquationOccurrence[]) =>
  a.length === b.length && a.every((instance, index) => instance.number === b[index].number && instance.source === b[index].source && instance.id === b[index].id);

const heldHeights = new WeakMap<HTMLElement, object>();
/** Keeps `element` at its current height until `host` has no pending nested render (or a timeout). */
function holdHeight(element: HTMLElement, host: HTMLElement, signal: AbortSignal, released: () => void, timeout = 2000) {
  const height = element.offsetHeight;
  if (!height) return;
  // A newer hold on the same element (the next re-render) owns min-height from here on.
  const token = {}; heldHeights.set(element, token);
  element.style.minHeight = `${height}px`;
  const win = element.ownerDocument.defaultView ?? window;
  let done = false, frame = 0;
  const observer = new MutationObserver(() => check());
  const finish = () => {
    if (done) return; done = true;
    observer.disconnect(); win.clearTimeout(timer); win.cancelAnimationFrame(frame); signal.removeEventListener('abort', finish);
    if (heldHeights.get(element) === token) { heldHeights.delete(element); element.style.removeProperty('min-height'); }
    if (!signal.aborted) released();
  };
  // Nested widgets mark themselves pending a moment after mounting, so look again after a frame.
  const check = () => { win.cancelAnimationFrame(frame); frame = win.requestAnimationFrame(() => {
    if (!host.querySelector('[data-render-pending]')) finish();
  }); };
  const timer = win.setTimeout(finish, timeout);
  signal.addEventListener('abort', finish, { once: true });
  observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-render-pending'] });
  check();
}

interface NoteEmbedMount { lifetime: RenderLifetime; setInstances: (instances: readonly EquationOccurrence[]) => void }
const noteEmbedMounts = new WeakMap<HTMLElement, NoteEmbedMount>();
class NoteEmbedWidget extends WidgetType {
  destroy(dom: HTMLElement) {
    const mount = noteEmbedMounts.get(dom); noteEmbedMounts.delete(dom); mount?.lifetime.unload();
  }
  /** `instances` = the formulas this embed shows, numbered as instances of the host note. */
  constructor(readonly target: string, readonly length: number, readonly requested: number, readonly revealed: boolean, readonly numbers: Map<number, string> | undefined, readonly instances: readonly EquationOccurrence[] = []) {
    super();
  }
  get numberingKey() { return this.numbers && JSON.stringify([...this.numbers]); }
  eq(o: NoteEmbedWidget) {
    return o.target === this.target && o.length === this.length && o.numberingKey === this.numberingKey && o.requested === this.requested && o.revealed === this.revealed && sameInstances(o.instances, this.instances);
  }
  /** Renumbering keeps the mounted fragment (and any active edit); only the label changes. */
  updateDOM(dom: HTMLElement, _view: EditorView, from: WidgetType) {
    const mount = noteEmbedMounts.get(dom);
    if (!mount || !(from instanceof NoteEmbedWidget) || from.target !== this.target || from.length !== this.length || from.numberingKey !== this.numberingKey || from.requested !== this.requested) return false;
    dom.dataset.sourceLength = String(this.revealed ? this.length : 0);
    mount.setInstances(this.instances); return true;
  }
  ignoreEvent() {
    return true;
  }
  toDOM(view: EditorView) {
    const document = view.dom.ownerDocument;
    const box = document.createElement('div');
    box.className = 'internal-embed markdown-embed cm-note-embed';
    const open = document.createElement('span');
    open.className = 'markdown-embed-link';
    open.title = '打开链接';
    open.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>';
    open.addEventListener('mousedown', (e) => {
      e.preventDefault();
      contextOf(view).openLink(this.target);
    });
    // `</>` reveals the `![[…]]` link itself; the pencil edits the embedded content.
    const length = this.length;
    box.dataset.sourceLength = String(this.revealed ? length : 0);
    const range = () => {
      const from = view.posAtDOM(box) - Number(box.dataset.sourceLength);
      return { from, to: from + length };
    };
    // The widget DOM survives read-only toggles, so the button always exists; CSS hides it in read-only content.
    const controls = blockControls(view, undefined, sourceButton(view, range, '嵌入链接'));
    controls.prepend(open);
    // Copying an embedded typed target yields the original object's references, never this embed's position.
    const destination = parseLinkTarget(this.target);
    if (/^\^(?:svg|mermaid|html|fig)-/.test(destination.fragment)) box.classList.add('cm-visual-embed');
    if (destination.fragment.startsWith('^table-')) box.classList.add('cm-table-embed');
    if (isGlobalContentTarget(destination.fragment)) controls.prepend(...knownReferenceButtons(destination.fragment.slice(1)));
    const content = document.createElement('div');
    content.className = 'markdown-embed-content';
    content.append(createLoadingElement(document, { size: 'inline', label: '正在加载嵌入内容' }));
    box.append(controls, content);
    const lifetime = new RenderLifetime(); void lifetime.load();
    let instances = this.instances, applyInstances = () => {};
    noteEmbedMounts.set(box, { lifetime, setInstances: next => { instances = next; applyInstances(); } });
    // Tell the host which formulas this embed shows; the host numbers them and hands the numbers back.
    const reportKey = wikiDestination(this.target);
    const report = (items: ReturnType<typeof embeddedFormulas>) => queueMicrotask(() => {
      if (lifetime.signal.aborted || !box.isConnected) return;
      const current = view.state.field(embeddedFormulasField, false);
      if (!current || JSON.stringify(current.get(reportKey) ?? null) === JSON.stringify(items)) return;
      view.dispatch({ effects: setEmbeddedFormulas.of({ key: reportKey, items }) });
    });
    const context = contextOf(view);
    const embedKey = (path: string, fragment: string) => {
      try { fragment = decodeURIComponent(fragment); } catch {}
      return JSON.stringify([path, fragment]);
    };
    const trail = context.embedTrail ?? [embedKey(context.sourcePath, '')];
    let active: RenderLifetime | undefined, pending: RenderLifetime | undefined;
    lifetime.register(() => { pending?.unload(); active?.unload(); delete box.dataset.renderPending; });
    if (trail.length > 4) { content.textContent = '嵌入层级已达上限'; return box; }
    box.dataset.renderPending = 'true';
    void context.renderEmbed(this.target, lifetime.signal).then(res => {
      if (lifetime.signal.aborted) return;
      if (!res) { embedNotFound(content, this.target); return; }
      let previous: string | undefined, revision: string | undefined, editing = false, composing = false, sourcePath = res.path;
      let sourceSession = res.edit?.session;
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'cm-reference-button cm-embed-edit';
      edit.title = '编辑嵌入内容'; edit.setAttribute('aria-label', edit.title);
      edit.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/></svg>';
      // Like `</>`: no "done" control; leaving the embed (focus elsewhere or Escape) returns to the rendered view.
      const setEditing = (next: boolean) => {
        if (next === editing || composing || lifetime.signal.aborted) return;
        editing = next; box.dataset.embedEditing = String(editing); previous = undefined; refresh();
      };
      box.addEventListener('compositionstart', () => { composing = true; }, { signal: lifetime.signal });
      box.addEventListener('compositionend', () => {
        composing = false;
        queueMicrotask(() => { refresh(); if (editing) leave(); });
      }, { signal: lifetime.signal });
      // A press elsewhere moves focus on pointerdown, but CodeMirror resolves the click position again on
      // mouseup; swapping the embed's editor before release would shift the layout under that click.
      const ownerDocument = box.ownerDocument;
      let pressed = false;
      ownerDocument.addEventListener('pointerdown', () => { pressed = true; }, { capture: true, signal: lifetime.signal });
      const released = () => {
        if (!pressed) return; pressed = false;
        if (editing) setTimeout(leave);
      };
      ownerDocument.addEventListener('pointerup', released, { capture: true, signal: lifetime.signal });
      ownerDocument.addEventListener('pointercancel', released, { capture: true, signal: lifetime.signal });
      // Window switches keep activeElement inside the embed; only a real focus move ends editing.
      const leave = () => { if (!pressed && box.isConnected && !box.contains(ownerDocument.activeElement)) setEditing(false); };
      box.addEventListener('focusout', event => {
        if (!editing || (event.relatedTarget instanceof Node && box.contains(event.relatedTarget))) return;
        queueMicrotask(leave);
      }, { signal: lifetime.signal });
      box.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !editing || event.defaultPrevented || composing) return;
        event.preventDefault(); event.stopPropagation(); setEditing(false);
      }, { signal: lifetime.signal });
      edit.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
      edit.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation(); setEditing(true);
      });
      let caret: number | undefined;
      const editableHost = () => !view.state.readOnly && !view.composing && !lifetime.signal.aborted && box.isConnected;
      const expand = blockActionButton('转为原始文本', 'file-text', () => {
        if (!editableHost()) return;
        const fragment = res.read();
        if (!fragment || fragment.source !== previous || composing) return;
        const span = range();
        let insert = originalMarkdown(fragment.source);
        if (view.state.sliceDoc(span.to, span.to + 1) === '\n') insert = insert.replace(/\n$/, '');
        const prefix = sourceLinePrefix(view.state.doc.lineAt(span.from).text);
        if (prefix) insert = insert.replace(/\n(?=.)/g, () => '\n' + prefix);
        view.dispatch({ changes: { ...span, insert }, selection: { anchor: span.from + insert.length }, userEvent: 'input.expand-reference' });
        view.focus();
      });
      content.addEventListener('click', event => {
        const target = event.target as Element;
        if (editing || !res.edit || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
            target.closest('.cm-note-embed') !== box || target.closest('button,a,input,textarea,select,video,audio,.cm-block-controls,.cm-image-wrap,[data-menu-link]') ||
            !ownerDocument.getSelection()?.isCollapsed) return;
        const child = EditorView.findFromDOM(target as HTMLElement);
        if (!child || child === view || !child.state.selection.main.empty) return;
        caret = child.posAtCoords({ x: event.clientX, y: event.clientY }) ?? undefined;
        event.preventDefault(); event.stopPropagation(); setEditing(true);
      }, { signal: lifetime.signal });
      box.addEventListener('contextmenu', event => {
        const target = event.target as Element;
        if (!editableHost() || editing || target.closest('.cm-note-embed') !== box ||
            target.closest('a,button,.cm-image-wrap,[data-menu-link]')) return;
        const fragment = res.read();
        if (!fragment) return;
        const headings = fragmentHeadings(fragment);
        if (!headings.some(h => h.level < 7)) return;
        event.preventDefault(); event.stopPropagation();
        const before = view.state.doc, span = range(), raw = view.state.sliceDoc(span.from, span.to);
        const offset = headingOffset(this.requested, headings);
        const action = (label: string, delta: number) => {
          const next = delta ? headingOffset(offset + delta, headings) : 0;
          return { label, disabled: delta ? next === offset : !this.requested, onClick: () => {
            if (!editableHost() || view.state.doc !== before || res.read()?.source !== fragment.source) return;
            view.dispatch({ changes: { ...span, insert: rewriteEmbedHeading(raw, next) }, userEvent: 'input.embed-heading' });
          } };
        };
        context.openMenu({ x: event.clientX, y: event.clientY, items: [
          action('嵌入标题提升一级', -1), action('嵌入标题降低一级', 1), action('恢复原始标题级别', 0),
          { label: '转为原始文本', onClick: () => expand.click() },
        ] });
      }, { capture: true, signal: lifetime.signal });
      const refresh = () => {
        if (lifetime.signal.aborted) return;
        if (composing) return;
        if (sourcePath !== res.path || sourceSession !== res.edit?.session) {
          sourceSession = res.edit?.session;
          sourcePath = res.path; editing = false; previous = undefined;
          box.dataset.embedEditing = 'false';
        }
        const key = embedKey(res.path, destination.fragment);
        const cyclic = !!res.path && trail.includes(key);
        const fragment = cyclic ? null : res.read();
        if (destination.fragment.startsWith('^msg-')) {
          const model = fragment?.mathSource?.model;
          const target = model && contentTargets(model).targets.find(t => t.kind === 'message' && '^' + t.id === destination.fragment);
          box.classList.toggle('cm-message-frame', !!target);
          box.querySelector(':scope > .cm-message-heading')?.remove();
          if (target) content.before(messageHeading(document, target));
        }
        report(fragment?.equations ? embeddedFormulas(fragment.equations, fragment.from, fragment.from + fragment.source.length) : []);
        if (fragment && !view.state.readOnly) {
          if (expand.parentNode !== controls) controls.prepend(expand);
        } else expand.remove();
        if (res.edit && fragment) { if (edit.parentNode !== controls) controls.prepend(edit); } else edit.remove();
        if (!fragment) {
          editing = false; box.dataset.embedEditing = 'false';
          pending?.unload(); pending = undefined; active?.unload(); active = undefined;
          previous = undefined; revision = undefined; delete box.dataset.renderPending;
          const missing = document.createElement('span'); missing.setAttribute('role', 'alert');
          missing.textContent = cyclic ? '循环嵌入：' + res.path : '找不到嵌入的章节或块'; content.replaceChildren(missing); view.requestMeasure(); return;
        }
        if (editing && active && box.dataset.embedEditing === 'true' && previous !== undefined) return;
        const equations = fragment.equations && embedEquationContext(fragment.equations, instances, destination.fragment);
        // An Agent appending another paragraph changes the whole document's
        // revision. Only the table's own projection belongs to this reader.
        let keyRevision = equations?.revision;
        if (!editing && destination.fragment.startsWith('^table-') && fragment.mathSource) {
          const target = contentTargets(fragment.mathSource.model).targets.find(t => t.id === destination.fragment.slice(1));
          keyRevision = JSON.stringify([fragment.from, target?.number, target?.caption,
            instances.map(i => [i.source, i.number]), equations?.equations
              .filter(e => e.from >= fragment.from && e.to <= fragment.from + fragment.source.length)
              .map(e => [e.from, e.number])]);
        }
        if (fragment.source === previous && (keyRevision === revision || /^\^(?:svg|mermaid|html)-/.test(destination.fragment))) return;
        previous = fragment.source; revision = keyRevision; pending?.unload();
        const render = new RenderLifetime(); void render.load(); pending = render;
        box.dataset.renderPending = 'true';
        const host = document.createElement('div'); host.className = 'cm-note-fragment';
        if (fragmentHeadings(fragment).length) host.classList.add('cm-typed-heading-fragment');
        Object.assign(host.style, { height: '0', overflow: 'hidden', visibility: 'hidden', pointerEvents: 'none' });
        content.appendChild(host);
        render.register(() => host.remove());
        const failed = (error: unknown) => {
          if (render.signal.aborted || lifetime.signal.aborted || pending !== render) return;
          render.unload(); pending = undefined; previous = undefined; revision = undefined;
          delete box.dataset.renderPending;
          const status = document.createElement('span'); status.setAttribute('role', 'alert');
          status.textContent = '无法加载嵌入内容';
          if (!active) content.replaceChildren(status);
          else { content.querySelector(':scope > [role="alert"]')?.remove(); content.appendChild(status); }
          context.reportError?.(String(error)); view.requestMeasure();
        };
        const embeddedContext = res.context;
        const projectedContext = { ...embeddedContext, embedTrail: [...trail, key], headingRequest: this.requested, instanceNumbers: this.numbers };
        const options = { id: res.path, answerPreview: embeddedContext.agentHtmlPreview, sourceFrom: fragment.from, equations,
          projectEquations: (context: EquationContext) => embedEquationContext(context, instances, destination.fragment), mathSource: fragment.mathSource,
          mode: editing ? 'live' as const : 'reading' as const, edit: editing ? res.edit : undefined, autoFocus: editing,
          context: projectedContext,
          onError: failed,
          onReady: () => {
            if (render.signal.aborted || lifetime.signal.aborted || pending !== render) return;
            // Hold the previous height until nested math/diagrams finish: a half-rendered fragment is
            // shorter, and that transient shrink above the viewport made CodeMirror's scroll anchor
            // push the page down one line per keystroke (same-note embeds re-render on every edit).
            if (content.childNodes.length > 1) holdHeight(content, host, render.signal, () => view.requestMeasure());
            active?.unload(); active = render; pending = undefined;
            // Keep `host` attached: detaching it would blur an auto-focused editor and end editing.
            host.removeAttribute('style');
            if (editing && caret !== undefined) {
              const child = EditorView.findFromDOM(host.querySelector('.cm-editor')!);
              if (child) child.dispatch({ selection: { anchor: Math.min(child.state.doc.length, caret) } });
              caret = undefined;
            }
            for (const node of [...content.childNodes]) if (node !== host) node.remove();
            delete box.dataset.renderPending; view.requestMeasure();
          },
        };
        try {
          const stop = context.mountFragment?.(host, fragment.source, options);
          if (!stop) { failed(new Error('Markdown fragment renderer is unavailable')); return; }
          render.register(stop);
        } catch (error) { failed(error); }
      };
      applyInstances = refresh;
      lifetime.register(res.subscribe(refresh)); refresh();
    }).catch(error => {
      if (!lifetime.signal.aborted) { content.textContent = '无法加载嵌入内容'; context.reportError?.(String(error)); view.requestMeasure(); }
    }).finally(() => {
      if (!lifetime.signal.aborted && !pending) { delete box.dataset.renderPending; view.requestMeasure(); }
    });
    return box;
  }
}

/* ---------------- mermaid (lazy, like Shale) ---------------- */

let mermaidSeq = 0;
const mermaidMounts = new WeakMap<HTMLElement, { update: (widget: MermaidWidget) => void; destroy: () => void }>();

class CaptionedSvg extends SvgDiagramWidget {
  constructor(code: string, range: SourceSpan, readonly caption: string) { super(code, range); }
  eq(other: CaptionedSvg) { return this.caption === other.caption && super.eq(other); }
  toDOM(view: EditorView) {
    const host = super.toDOM(view);
    const label = host.ownerDocument.createElement('span');
    label.className = 'cm-image-caption'; label.textContent = this.caption; host.append(label);
    return host;
  }
}

class MermaidWidget extends WidgetType {
  constructor(readonly code: string, readonly range?: { from: number; to: number }, readonly caption = '') {
    super();
  }
  eq(o: MermaidWidget) {
    return this.caption === o.caption && o.code === this.code && o.range?.from === this.range?.from && o.range?.to === this.range?.to;
  }
  ignoreEvent() {
    return true;
  }
  updateDOM(dom: HTMLElement) {
    const mount = mermaidMounts.get(dom);
    if (!mount) return false;
    mount.update(this); return true;
  }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const div = doc.createElement('div');
    div.className = 'mermaid cm-mermaid';
    const body = doc.createElement('div');
    div.appendChild(body);
    let widget: MermaidWidget = this, current: RenderLifetime | undefined;
    const status = doc.createElement('span');
    const render = () => {
      current?.unload();
      const lifetime = new RenderLifetime(), renderId = `cm-mmd-${++mermaidSeq}`;
      current = lifetime; void lifetime.load();
      const code = widget.code;
      div.dataset.renderPending = 'true'; div.setAttribute('aria-busy', 'true');
      div.classList.remove('mod-error'); div.removeAttribute('title');
      // A previous diagram stays until replaced; the loader's own svg does not count.
      if (body.querySelector(':scope > svg')) status.remove();
      else {
        status.setAttribute('role', 'status');
        status.replaceChildren(createLoadingElement(doc, { size: 'inline', label: '正在渲染图表' })); body.replaceChildren(status);
      }
      void diagramRenderer.render(renderId, code, div, lifetime.signal)
        .then(({ svg }) => {
          if (!lifetime.signal.aborted) { body.innerHTML = svg; view.requestMeasure(); }
        })
        .catch((err) => {
          if (lifetime.signal.aborted) return;
          div.classList.add('mod-error');
          div.title = String(err?.message ?? err);
          status.setAttribute('role', 'alert'); status.textContent = '图表渲染失败';
          body.appendChild(status);
          view.requestMeasure();
        }).finally(() => {
          if (lifetime.signal.aborted || current !== lifetime) return;
          delete div.dataset.renderPending; div.removeAttribute('aria-busy'); view.requestMeasure();
        });
    };
    const caption = doc.createElement('span'); caption.className = 'cm-image-caption'; div.append(caption);
    const present = () => {
      caption.textContent = widget.caption;
      div.querySelector(':scope > .cm-block-controls')?.remove();
      if (widget.range) div.appendChild(blockControls(view, { range: () => widget.range!, kind: 'mermaid' },
        view.state.readOnly ? undefined : sourceButton(view, widget.range, '图表')));
    };
    const stop = watchDiagram(div, render);
    mermaidMounts.set(div, {
      update: next => { const changed = widget.code !== next.code; widget = next; present(); if (changed) render(); },
      destroy: () => { stop(); current?.unload(); delete div.dataset.renderPending; div.removeAttribute('aria-busy'); },
    });
    div.dataset.renderPending = 'true'; present();
    return div;
  }
  destroy(dom: HTMLElement) {
    const mount = mermaidMounts.get(dom); mermaidMounts.delete(dom); mount?.destroy();
  }
}

function graphicPresentation(state: EditorState, range: SourceSpan, widget: WidgetType, revealed: boolean) {
  return revealed ? Decoration.widget({ widget: sourceBlockPresentation(state, range, widget).widget,
    block: true, side: 1 }).range(range.to) : sourceBlockReplacement(state, range, widget, { graphic: true });
}

function buildDiagrams(state: EditorState): DecorationSet {
  if (!state.field(livePreviewState, false)) return Decoration.none;
  const ro = state.field(livePreviewReadonly, false) ?? false;
  const ranges: Range<Decoration>[] = [];
  for (const block of state.field(blockModel).containers) {
    if (block.kind !== 'code') continue;
    const language = diagramLanguage(state, block);
    if (!language) continue;
    if (blockEffectOwns(state, block)) continue;
    const revealed = sourceIsOpen(state, block) || (!forceRendered(state, block) && selectionPartiallyTouches(block, selectionForReveal(state).ranges, ro));
    const source = sourceOf(state);
    const entry = numbered(state, academicBlocks(source.model).find(item => item.kind === language && item.from === source.from + block.from));
    const caption = entry ? fenceLabels[language] + ' ' + entry.number : '';
    const widget = language === 'svg' ? new CaptionedSvg(block.body, block, caption) : new MermaidWidget(block.body, block, caption);
    ranges.push(graphicPresentation(state, block, widget, revealed));
  }
  return Decoration.set(ranges, true);
}

function buildMathBlocks(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const preview = mathPreview(state);
  if (state.field(livePreviewState, false)) for (const region of state.field(blockModel).mathRanges) {
    if (region.closed && region.kind === 'dollar' && (region.block || region.tex.includes('\n')) &&
      (!region.delimiter || region.tex.trim()) &&
      !blockEffectOwns(state, region)) {
      if (!mathSourceVisible(state, region)) decorations.push(sourceBlockReplacement(state, region, numberedMath(state, region.tex, true, region)));
      else if (region.block && preview?.region.from !== region.from) {
        const widget = numberedMath(state, region.tex, true, region, true);
        decorations.push(Decoration.widget({ widget: sourceBlockPresentation(state, region, widget).widget, block: true, side: 1 }).range(region.to));
      }
    }
  }
  if (preview?.placement === 'document' && !blockEffectOwns(state, preview.region)) {
    const widget = numberedMath(state, mathPreviewTex(state, preview.region), true, preview.region, true);
    const block = state.field(blockModel).math.some(formula => formula.from === preview.region.from);
    decorations.push(Decoration.widget({ widget: block ? sourceBlockPresentation(state, preview.region, widget).widget : widget,
      block: true, side: 1 }).range(preview.region.to));
  }
  return Decoration.set(decorations, true);
}
function numberedMath(state: EditorState, tex: string, display: boolean, range: { from: number; to: number }, preview = false, highlight: HighlightRole = '') {
  const context = projectedNumbers(state).equations;
  const equation = display ? equationAt(context, range.from) : undefined;
  const { model, from } = sourceOf(state);
  const definitions = mathDefinitionContext(model, range.from + from);
  return new MathWidget(tex, display, range, equation && !equation.tag ? equationLabel(equation) ?? undefined : undefined,
    preview || equation?.ambiguous ? undefined : equation?.id, definitions, preview, highlight);
}
export const mathBlockField = StateField.define<DecorationSet>({
  create: buildMathBlocks, update: (value, transaction) => decorationInputsChanged(transaction) ? buildMathBlocks(transaction.state) : value,
  provide: (field) => EditorView.decorations.from(field),
});

export const diagramField = StateField.define<DecorationSet>({
  create: buildDiagrams,
  update(value, tr) {
    if (decorationInputsChanged(tr, { selection: true, context: ['allowBlockEffects', 'allowScriptExecution', 'answerMode'], latex: false })) {
      return buildDiagrams(tr.state);
    }
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/* ---------------- ```html preview (Render HTML button) ---------------- */

/** Notes opt in manually. Answers only preview inside an additional navigation sandbox. */
const htmlPreviewMounts = new WeakMap<HTMLElement, { stop: () => void; range: SourceSpan }>();
class HtmlPreviewWidget extends WidgetType {
  private readonly heightKey: string;

  constructor(readonly code: string, readonly range: { from: number; to: number }, readonly rendered: boolean, readonly caption = '', readonly agent = false) {
    super();
    this.heightKey = rendered ? 'preview:' + hashHtmlKey(code) : '';
  }
  get estimatedHeight() {
    return this.rendered ? (htmlWidgetHeights.get(this.heightKey) ?? -1) : -1;
  }
  eq(o: HtmlPreviewWidget) {
    return o.range.from === this.range.from && o.range.to === this.range.to && o.rendered === this.rendered && o.code === this.code && o.caption === this.caption && o.agent === this.agent;
  }
  updateDOM(dom: HTMLElement, view: EditorView, previous: HtmlPreviewWidget) {
    const mount = htmlPreviewMounts.get(dom);
    if (!mount || !this.rendered || !previous.rendered || this.code !== previous.code || this.agent !== previous.agent) return false;
    mount.range = this.range;
    const source = sourceOf(view.state), html = htmlContents(source.model).find(entry => entry.from === source.from + this.range.from);
    const caption = dom.querySelector('.cm-html-caption');
    if (caption && html) caption.textContent = htmlCaption(numbered(view.state, html));
    return true;
  }
  ignoreEvent() {
    // Rendered HTML cards keep controls/iframe interactive without accidentally unfolding 100+ lines of raw HTML on margin clicks.
    return this.rendered;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-html-preview' + (this.rendered ? ' is-rendered' : '');
    if (this.rendered) {
      const mount = { stop: () => {}, range: this.range };
      const range = () => mount.range;
      const controls = blockControls(view, { range, kind: 'html' },
        view.state.readOnly ? undefined : sourceButton(view, range, 'HTML'));
      if (!view.state.readOnly && !contextOf(view).sourceFragment) {
        const convert = blockActionButton('转为 HTML 附件并保留显式引用', 'file-code', () => {
          convert.disabled = true;
          const html = /^\s*<!doctype html[\s>]/i.test(this.code) ? this.code : `<!doctype html><html><body>${this.code}</body></html>`;
          void convertCodeToHtml(view, range(), html, 'interactive-diagram.html')
            .catch(error => contextOf(view).reportError?.(String(error))).finally(() => { convert.disabled = false; });
        });
        controls.insertBefore(convert, controls.querySelector('.cm-source-toggle'));
      }
      const content = document.createElement('div'), caption = document.createElement('div');
      caption.className = 'cm-html-caption';
      const source = sourceOf(view.state), html = htmlContents(source.model).find(entry => entry.from === source.from + this.range.from);
      if (html) caption.textContent = htmlCaption(numbered(view.state, html));
      wrap.append(controls, content, caption);
      const key = this.heightKey;
      mount.stop = mountHtmlAttachment(content, '/', 'HTML', () => view.requestMeasure(), this.code, {
        agent: this.agent,
        height: htmlWidgetHeights.get(key),
        measured: height => rememberHtmlHeight(key, height),
      });
      htmlPreviewMounts.set(wrap, mount);
    } else {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cm-html-render-btn';
      button.textContent = 'Render HTML';
      button.addEventListener('mousedown', event => {
        event.preventDefault(); event.stopPropagation();
        view.dispatch({ effects: requestHtmlRender.of(this.range.from) });
      });
      wrap.appendChild(button);
    }
    return wrap;
  }
  destroy(dom: HTMLElement) {
    const cleanup = htmlPreviewMounts.get(dom); htmlPreviewMounts.delete(dom); cleanup?.stop();
  }
}

function buildHtmlPreview(state: EditorState): DecorationSet {
  const context = state.facet(renderContext);
  const agent = context.agentHtmlPreview === true && state.field(livePreviewReadonly, false) === true;
  if (!state.field(livePreviewState, false) || !(agent || context.allowHtmlExecution)) return Decoration.none;
  const renderedKeys = state.field(htmlRenderedState, false) ?? [];
  const revealRanges = selectionForReveal(state).ranges;
  const ranges: Range<Decoration>[] = [];
  for (const block of state.field(blockModel).containers) {
    if (block.kind !== 'code' || block.language.toLowerCase() !== 'html' || !block.closed || blockEffectOwns(state, block)) continue;
    const range = { from: block.from, to: block.to };
    const revealed = sourceIsOpen(state, range) || (!forceRendered(state, range) && selectionPartiallyTouches(range, revealRanges, !!state.field(livePreviewReadonly, false)));
    const rendered = agent || renderedKeys.includes(block.from);
    const source = sourceOf(state), html = htmlContents(source.model).find(entry => entry.from === source.from + range.from);
    if (rendered) {
      ranges.push(graphicPresentation(state, range, new HtmlPreviewWidget(block.body, range, true, html ? htmlCaption(numbered(state, html)) : '', agent), revealed));
    } else {
      // Button ABOVE the fence (side:-1) — html blocks can be huge (a whole saved
      // page), so a button after the block would sit off-screen and be unreachable.
      ranges.push(
        Decoration.widget({ widget: new HtmlPreviewWidget('', range, false), block: true, side: -1 }).range(block.from),
      );
    }
  }
  return Decoration.set(ranges, true);
}

export const htmlPreviewField = StateField.define<DecorationSet>({
  create: (state) => buildHtmlPreview(state),
  update(value, tr) {
    if (
      decorationInputsChanged(tr) || tr.effects.some((e) => e.is(requestHtmlRender))
    ) {
      return buildHtmlPreview(tr.state);
    }
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/* ---------------- callout folding (only `-` defaults to folded) ---------------- */

export const toggleCalloutFold = StateEffect.define<number>();

const QUOTE_MARKERS_RE = /^(?: {0,3}> ?)+/;

/**
 * Positions (title-line starts) whose fold state the user TOGGLED. The effective
 * state is `default(- = folded) XOR toggled`, so `[!x]-` callouts are folded by
 * default no matter when the document content arrives (async load, sync, …).
 */
export const calloutFoldState = StateField.define<readonly number[]>({
  create: () => [],
  update(value, tr) {
    let v = value;
    if (tr.docChanged && value.length) {
      const starts = new Set(tr.state.field(blockModel).containers.filter(block => block.kind === 'callout').map(block => block.from));
      // A deleted header must not donate its override to the next block at the
      // mapped boundary. A quote that loses its type marker also loses its override.
      v = value.flatMap(from => {
        const mapped = tr.changes.mapPos(from, 1, MapMode.TrackAfter);
        return mapped !== null && starts.has(mapped) ? [mapped] : [];
      });
    }
    for (const e of tr.effects) {
      if (e.is(toggleCalloutFold)) {
        v = v.includes(e.value) ? v.filter((x) => x !== e.value) : [...v, e.value];
      }
      if (e.is(revealNavigation)) for (const block of tr.state.field(blockModel).containers) {
        if (block.kind !== 'callout' || e.value.to < block.bodyFrom || e.value.from > block.to) continue;
        const toggled = v.includes(block.from);
        if ((block.fold === '-') !== toggled) v = toggled ? v.filter(pos => pos !== block.from) : [...v, block.from];
      }
    }
    // A caret must never remain hidden in a collapsed body, including after a
    // separator deletion merges quotes. Closing via the button already moves
    // an interior selection to the title in this same transaction.
    if ((tr.docChanged || tr.selection) && tr.state.field(livePreviewState) && !tr.state.field(livePreviewReadonly)) {
      const containers = tr.state.field(blockModel).containers;
      for (const range of tr.newSelection.ranges) {
        if (!range.empty) continue;
        for (let node = tr.state.field(syntaxModel).tree.resolveInner(range.head, -1); node; node = node.parent!) {
          if (node.name !== 'Blockquote') continue;
          const from = tr.newDoc.lineAt(node.from).from;
          // Containers are source-ordered; inspect only this caret's ancestors.
          let lo = 0, hi = containers.length;
          while (lo < hi) { const mid = (lo + hi) >>> 1; if (containers[mid].from < from) lo = mid + 1; else hi = mid; }
          for (let i = lo; i < containers.length && containers[i].from === from; i++) {
            const block = containers[i];
            if (block.kind !== 'callout' || block.to !== node.to || range.head < block.bodyFrom || range.head > block.to) continue;
            const toggled = v.includes(block.from);
            if ((block.fold === '-') !== toggled) v = toggled ? v.filter(pos => pos !== block.from) : [...v, block.from];
          }
        }
      }
    }
    return v;
  },
});

/** Effective fold state of the callout whose title line starts at `titleFrom`. */
function isCalloutFolded(state: EditorState, titleFrom: number, foldChar: string): boolean {
  const toggled = (state.field(calloutFoldState, false) ?? []).includes(titleFrom);
  return (foldChar === '-') !== toggled;
}

function buildCalloutFolds(state: EditorState): DecorationSet {
  if (!state.field(livePreviewState, false)) return Decoration.none;
  const claimed: { from: number; to: number }[] = [];
  const ranges: Range<Decoration>[] = [];
  for (const block of state.field(blockModel).containers) {
    if (block.kind !== 'callout' || !isCalloutFolded(state, block.from, block.fold) || sourceIsOpen(state, block) || blockEffectOwns(state, block)) continue;
    if (block.bodyFrom >= block.to) continue;
    const from = Math.max(block.from, block.bodyFrom - 1);
    if (from >= block.to || claimed.some((outer) => from >= outer.from && block.to <= outer.to)) continue;
    claimed.push({ from, to: block.to });
    // Keep the trailing title control outside the folded body boundary.
    ranges.push(Decoration.replace({ block: true, inclusiveStart: false }).range(from, block.to));
  }
  return Decoration.set(ranges, true);
}

export const calloutFoldDeco = StateField.define<DecorationSet>({
  create: (state) => buildCalloutFolds(state),
  update(value, tr) {
    if (decorationInputsChanged(tr, { selection: false, context: ['allowBlockEffects', 'allowScriptExecution'], latex: false }) || tr.startState.field(calloutFoldState) !== tr.state.field(calloutFoldState)) {
      return buildCalloutFolds(tr.state);
    }
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/* ---------------- tables ---------------- */

type TableBlock = TableModel;

interface TableMount {
  lifetime: RenderLifetime;
  block: TableBlock;
  sync: (next: TableBlock, view: EditorView) => void;
}

const tableMounts = new WeakMap<HTMLElement, TableMount>();
const tableHeights = new Map<string, number>();
const MAX_TABLE_HEIGHT_CACHE = 200;

function rememberTableHeight(key: string, height: number) {
  if (!Number.isFinite(height) || height <= 0) return;
  const rounded = Math.ceil(height);
  if (tableHeights.has(key)) tableHeights.delete(key);
  else if (tableHeights.size >= MAX_TABLE_HEIGHT_CACHE) {
    const oldest = tableHeights.keys().next().value;
    if (oldest !== undefined) tableHeights.delete(oldest);
  }
  tableHeights.set(key, rounded);
}

function editAfterTable(view: EditorView, table: TableBlock): boolean {
  const { state } = view;
  if (state.readOnly || view.composing || !state.field(livePreviewState) || state.field(livePreviewReadonly) ||
      sourceIsOpen(state, table) || state.sliceDoc(table.from, table.to) !== table.key) return false;
  const { model, from: offset } = sourceOf(state);
  const target = contentTargets(model).targets.find(target => target.kind === 'table' && target.focus.from === table.from + offset);
  const anchor = target ? target.to - offset : table.to;
  // A projected note may contain the table without its external ID line.
  const line = state.doc.lineAt(anchor <= state.doc.length ? anchor : table.to), prefix = table.rows.at(-1)!.prefix;
  const quote = prefix.replace(/[ \t]/g, '');
  const blank = (number: number) => {
    if (number > state.doc.lines) return;
    const next = state.doc.line(number);
    if (next.text.replace(/[ \t]/g, '') === quote) return next;
  };
  // A single blank line is the table separator. Typing on that line
  // would let the GFM parser consume the new text as another table row.
  const separator = blank(line.number + 1);
  const existing = separator && blank(line.number + 2);
  const from = existing?.from ?? separator?.to ?? line.to;
  const insert = existing ? prefix : (separator ? '' : state.lineBreak + prefix.trimEnd()) + state.lineBreak + prefix;
  view.dispatch({
    changes: existing?.text.startsWith(prefix) ? undefined : { from, to: existing?.to ?? from, insert },
    selection: { anchor: from + state.toText(insert).length },
    scrollIntoView: true,
    userEvent: 'input',
  });
  view.focus();
  return true;
}

function enterAfterTable(view: EditorView): boolean {
  const { state } = view, { ranges, main } = state.selection;
  if (!vimAllowsInsert(view) || ranges.length !== 1 || !main.empty) return false;
  const table = state.field(blockModel).tables.find(table => table.to === main.head && !blockEffectOwns(state, table));
  return !!table && editAfterTable(view, table);
}

const tableCaptionMeasureKey = {};
function scheduleTableCaptionMeasure(view: EditorView) {
  view.requestMeasure({ key: tableCaptionMeasureKey, read: () => {
    const scroll = view.scrollDOM, content = view.contentDOM;
    const padding = parseFloat(getComputedStyle(content).paddingRight) || 0;
    // clientWidth and CSS constraints are in layout pixels. Never feed a
    // transformed board width into the next caption measurement.
    const scale = view.scaleX || 1;
    const right = Math.min(scroll.getBoundingClientRect().left / scale + scroll.clientWidth,
      content.getBoundingClientRect().right / scale + scroll.scrollLeft - padding);
    return [...view.contentDOM.querySelectorAll<HTMLElement>('caption.cm-table-caption')]
      .filter(caption => caption.closest('.cm-content') === view.contentDOM)
      .map(caption => {
        const width = Math.max(1, Math.floor(right - caption.getBoundingClientRect().left / scale - scroll.scrollLeft));
        const table = caption.closest('table')!, frame = table.parentElement!;
        const firstRow = table.tHead?.rows[0] ?? table.rows[0];
        return { caption, width, minimum: Math.min(width, table.offsetWidth), frame,
          offset: firstRow ? (firstRow.getBoundingClientRect().top - frame.getBoundingClientRect().top) / view.scaleY : 0 };
      });
  }, write: captions => {
    for (const { caption, width, minimum, frame, offset } of captions) if (caption.isConnected) {
      const value = `${width}px`;
      if (caption.style.maxWidth !== value) caption.style.maxWidth = value;
      const min = `${minimum}px`;
      if (caption.style.minWidth !== min) caption.style.minWidth = min;
      frame.style.setProperty('--table-body-top', `${offset}px`);
    }
  } });
}
class TableWidget extends WidgetType {
  constructor(
    readonly block: TableBlock,
    readonly ro: boolean,
    readonly mathDependencies: string,
    readonly captionKey = '',
  ) { super(); }
  eq(o: TableWidget) {
    return o.block.key === this.block.key
      && o.block.from === this.block.from
      && o.ro === this.ro
      && o.mathDependencies === this.mathDependencies
      && o.captionKey === this.captionKey;
  }
  get estimatedHeight() { return tableHeights.get(this.block.key) ?? -1; }
  ignoreEvent() { return true; }
  destroy(dom: HTMLElement) {
    const mount = tableMounts.get(dom);
    tableMounts.delete(dom);
    if (mount && !dom.querySelector('[data-render-pending]')) {
      rememberTableHeight(mount.block.key, dom.offsetHeight);
    }
    mount?.lifetime.unload();
  }
  updateDOM(dom: HTMLElement, view: EditorView, prev: TableWidget) {
    const mount = tableMounts.get(dom);
    if (!mount) return false;
    if (this.ro !== prev.ro
      || this.block.editable !== prev.block.editable
      || this.block.align.length !== prev.block.align.length
      || this.mathDependencies !== prev.mathDependencies) {
      return false;
    }
    mount.sync(this.block, view);
    return true;
  }
  toDOM(view: EditorView) {
    const context = contextOf(view);
    const ro = this.ro;
    const wrap = document.createElement('div');
    wrap.className = 'cm-table-wrap';
    wrap.dataset.tableFrom = String(this.block.from);
    const cachedHeight = tableHeights.get(this.block.key);
    if (cachedHeight && cachedHeight > 0) wrap.style.minHeight = `${cachedHeight}px`;
    const lifetime = new RenderLifetime();
    let currentBlock = this.block;
    const controls = blockControls(view, { range: () => currentBlock, kind: 'table' }, ro ? undefined : sourceButton(view, () => currentBlock, '表格'));
    const frame = document.createElement('div'); frame.className = 'cm-table-frame';
    frame.appendChild(controls); wrap.appendChild(frame);
    const table = document.createElement('table'); table.className = 'cm-table'; frame.appendChild(table);
    let captionEl: HTMLTableCaptionElement | null = null;
    let captionTextNode: Text | null = null;
    const resolveCaption = (block: TableBlock, targetView: EditorView) => {
      const source = sourceOf(targetView.state);
      const academic = numbered(targetView.state, academicBlocks(source.model).find(item => item.kind === 'table' && item.from === block.from + source.from));
      if (!academic) return null;
      const target = contentTargets(source.model).targets.find(item => item.kind === 'table' && item.focus.from === block.from + source.from);
      const title = academic.caption?.trim() === '~' ? '' : academic.caption?.trim() ?? '';
      return target ? contentCaption({ ...target, number: academic.number }) : `Table ${academic.number}${title ? ' ' + title : ''}`;
    };
    const syncCaption = (block: TableBlock, targetView: EditorView) => {
      const nextText = resolveCaption(block, targetView);
      if (nextText != null) {
        if (!captionEl) {
          captionEl = document.createElement('caption');
          captionEl.className = 'cm-table-caption';
          captionTextNode = document.createTextNode(nextText);
          captionEl.append(captionTextNode, controls);
          table.prepend(captionEl);
          return true;
        }
        if (captionTextNode && captionTextNode.data !== nextText) {
          captionTextNode.data = nextText;
          return true;
        }
        return false;
      }
      if (captionEl) {
        frame.prepend(controls);
        captionEl.remove();
        captionEl = null;
        captionTextNode = null;
        return true;
      }
      return false;
    };
    syncCaption(currentBlock, view);

    const apply = (changes: SourceChange[], model = currentBlock) => {
      if (!view.dom.isConnected || view.state.readOnly || view.state.sliceDoc(model.from, model.to) !== model.key) return;
      if (changes.length) view.dispatch({ changes, userEvent: 'input.table' });
    };
    const structural = (operation: TableOperation) => apply(changeTable(currentBlock, operation));
    const cellAt = (target: EventTarget | null) => {
      const cell = target instanceof Element ? target.closest<HTMLTableCellElement>('td,th') : null;
      return cell?.closest('table') === table ? cell : null;
    };
    type Cell = { row: number; col: number };
    const position = (cell: HTMLTableCellElement): Cell => ({
      row: (cell.parentElement as HTMLTableRowElement).rowIndex, col: cell.cellIndex,
    });
    let anchor: Cell | undefined;
    let selected: HTMLTableCellElement[] = [];
    const select = (end?: Cell) => {
      for (const cell of selected) cell.classList.remove('cm-cell-selected');
      selected = [];
      if (!anchor || !end) return;
      for (let row = Math.min(anchor.row, end.row); row <= Math.max(anchor.row, end.row); row++) {
        for (let col = Math.min(anchor.col, end.col); col <= Math.max(anchor.col, end.col); col++) {
          const cell = table.rows[row]?.cells[col];
          if (!cell) continue;
          cell.classList.add('cm-cell-selected');
          selected.push(cell);
        }
      }
    };
    const tableCells = () => selected.map(position);
    const clearCells = (model: TableBlock, list: Cell[]) => apply(list
      .filter(({ row, col }) => model.rows[row]?.cells[col]?.text)
      .map(({ row, col }) => editTableCell(model, row, col, '')), model);
    let dragSelected = false;

    const releaseMinHeight = () => {
      if (!wrap.style.minHeight) return;
      if (!wrap.querySelector('[data-render-pending]')) wrap.style.minHeight = '';
    };
    if (cachedHeight && cachedHeight > 0) {
      const releaseTimer = window.setTimeout(() => { wrap.style.minHeight = ''; }, 400);
      lifetime.register(() => window.clearTimeout(releaseTimer));
    }
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        if (lifetime.signal.aborted || wrap.querySelector('[data-render-pending]')) return;
        rememberTableHeight(currentBlock.key, wrap.offsetHeight);
      });
      observer.observe(wrap);
      lifetime.register(() => observer.disconnect());
    }

    interface CellMount {
      cell: HTMLTableCellElement;
      sync: (block: TableBlock, row: TableBlock['rows'][number], col: number, targetView: EditorView) => void;
      dispose: () => void;
    }
    interface RowMount {
      tr: HTMLTableRowElement;
      cells: CellMount[];
    }
    const rowMounts: RowMount[] = [];

    // No editor per cell for simple read-only answer tables. Use the same
    // formula regions, MathWidget and copy ranges as the surrounding message.
    // Anything that can carry Markdown syntax still goes through the fragment.
    const inlineCell = (host: HTMLElement, raw: string, offset: number, life: RenderLifetime) => {
      if (!ro || !context.answerMode || view.state.sliceDoc(offset, offset + raw.length) !== raw) return false;
      const end = offset + raw.length;
      const regions = editorMathRegions(view.state).filter(r => r.from >= offset && r.to <= end);
      const plain = (text: string) => /^[\p{L}\p{N} ,，。！？、：；（）()]*$/u.test(text);
      let at = offset;
      for (const region of regions) {
        if (!region.closed || region.display || region.kind !== 'dollar' ||
            !plain(raw.slice(at-offset,region.from-offset))) return false;
        at = region.to;
      }
      if (!plain(raw.slice(at-offset))) return false;
      at = offset;
      host.className = 'cm-answer-cell';
      host.dataset.sourceFrom = String(offset);
      for (const region of regions) {
        const math = numberedMath(view.state, region.tex, false, region);
        const span = math.toDOM(view);
        host.append(raw.slice(at-offset,region.from-offset), span);
        life.register(() => math.destroy(span));
        at = region.to;
      }
      host.append(raw.slice(at-offset));
      return true;
    };

    const createCell = (ri: number, col: number, row: TableBlock['rows'][number]): CellMount => {
      const cell = document.createElement(ri === 0 ? 'th' : 'td');
      cell.className = 'cm-cell-edit';
      cell.style.textAlign = currentBlock.align[col] ?? '';
      const content = document.createElement('div');
      content.className = 'cm-table-cell-content';
      cell.appendChild(content);
      let token = row.cells[col];
      let rowTo = row.to;
      let raw = token?.text ?? '';
      let fragment: RenderLifetime | undefined;
      let controller: FragmentController | undefined;
      let hostEl: HTMLDivElement | undefined;
      let editing = false;
      const info: { parent: EditorView; from: number; to: number; offset: number; edit?: (pos?: number) => void } = {
        parent: view, from: currentBlock.from, to: currentBlock.to, offset: token?.from ?? rowTo,
      };
      cells.set(cell, info);
      const mount = (mode: 'live' | 'reading', pos?: number) => {
        fragment?.unload();
        controller = undefined;
        if (lifetime.signal.aborted) return;
        const rendering = fragment = new RenderLifetime();
        content.replaceChildren();
        const host = hostEl = document.createElement('div');
        content.appendChild(host);
        const source = sourceOf(view.state);
        const offset = token?.from ?? rowTo;
        if (mode === 'reading' && inlineCell(host,raw,offset,rendering)) {
          releaseMinHeight();
          return;
        }
        const stop = context.mountFragment?.(host, raw, {
          context: { ...context, cellNumbers: projectedNumbers(view.state) } as ProjectionContext,
          id: context.sourcePath + ':cell:' + ri + ':' + col,
          sourceFrom: offset,
          equations: { ...projectedNumbers(view.state).equations, from: projectedNumbers(view.state).equations.from + offset },
          mathSource: { model: source.model, from: source.from + offset },
          mode,
          autoFocus: mode === 'live',
          onController: mode === 'reading' ? (ctrl) => {
            if (!rendering.signal.aborted) controller = ctrl;
          } : undefined,
          onReady: () => {
            if (mode === 'live' && pos !== undefined && !rendering.signal.aborted) {
              const inner = cellView(cell);
              if (inner) inner.dispatch({ selection: { anchor: Math.min(pos, inner.state.doc.length) }, scrollIntoView: true });
            }
            if (mode === 'reading' && !ro && token && !rendering.signal.aborted) {
              rendering.register(bindFragmentImageResize(host, view, () => token?.from ?? rowTo, () => raw));
            }
            if (mode === 'reading') releaseMinHeight();
          },
          onCommit: mode === 'live' ? (value) => {
            if (lifetime.signal.aborted || rendering.signal.aborted) return;
            rendering.unload();
            editing = false;
            controller = undefined;
            if (value !== raw) {
              apply([editTableCell(currentBlock, ri, col, value)]);
              if (!lifetime.signal.aborted && !editing && fragment === rendering) mount('reading');
            } else {
              mount('reading');
            }
          } : undefined,
        });
        if (stop) rendering.register(stop);
        if (!stop) {
          host.textContent = raw;
          releaseMinHeight();
        }
      };
      mount('reading');
      if (!ro && currentBlock.editable) {
        if (ri === 0 || col === 0) {
          const handle = document.createElement('button'); handle.type = 'button';
          handle.className = ri === 0 ? 'cm-col-handle' : 'cm-row-handle';
          handle.dataset.axis = ri === 0 ? 'column' : 'row';
          handle.dataset.index = String(ri === 0 ? col : ri - 1);
          handle.textContent = '⠿';
          handle.title = ri === 0 ? `Move column ${col + 1}` : `Move row ${ri}`;
          handle.setAttribute('aria-label', handle.title);
          handle.setAttribute('aria-keyshortcuts', ri === 0 ? 'ArrowLeft ArrowRight' : 'ArrowUp ArrowDown');
          handle.setAttribute('aria-pressed', 'false');
          cell.appendChild(handle);
        }
        const edit = (pos?: number) => {
          if (editing) return;
          editing = true; mount('live', pos);
        };
        info.edit = edit;
        cell.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).closest('a,button,input,.cm-image-resize') || e.shiftKey || dragSelected) return;
          edit();
        });
        cell.addEventListener('keydown', (e) => {
          if ((e.target as HTMLElement).closest('.cm-col-handle,.cm-row-handle')) return;
          if ((e.key === 'Enter' && !e.shiftKey || e.key === 'Escape') && !e.isComposing) {
            e.preventDefault(); e.stopPropagation();
            // With Vim, Escape means "leave Insert": keep the draft and return
            // to the document's single Vim engine in Normal mode.
            if (e.key === 'Escape' && !vimSettings().vimEnabled) { editing = false; mount('reading'); }
            else {
              (wrap.ownerDocument.activeElement as HTMLElement)?.blur();
              if (e.key === 'Escape') queueMicrotask(() => { if (view.dom.isConnected) { view.focus(); enterVimNormal(view); } });
            }
          }
        }, true);
        cell.addEventListener('contextmenu', (e) => {
          const image = (e.target as Element).closest<HTMLElement>('.cm-image-wrap');
          e.preventDefault(); e.stopPropagation();
          if (!editing && image && token) {
            const editor = image.closest<HTMLElement>('.cm-editor');
            const frag = editor ? EditorView.findFromDOM(editor) : undefined;
            const pos = frag ? token.from + frag.posAtDOM(image) : undefined;
            const items = pos === undefined ? undefined : imageMenuItems(view, image, pos);
            if (items) {
              context.openMenu({ x: e.clientX, y: e.clientY, items });
              return;
            }
          }
          const targetCells = selected.includes(cell) ? tableCells() : [{ row: ri, col }];
          const active = wrap.ownerDocument.activeElement;
          if (active instanceof HTMLElement && wrap.contains(active) && active.isContentEditable) active.blur();
          // The fragment commits on blur. Resolve the new table before taking
          // the snapshot that menu actions must still match when invoked.
          queueMicrotask(() => {
            const model = view.state.field(blockModel).tables.find(item => item.from === currentBlock.from);
            if (!model?.editable || !model.rows[ri]?.cells[col] || !view.dom.isConnected) return;
            const item = (label: string, op: TableOperation, disabled = false, danger = false) => ({
              label, disabled, danger, onClick: () => apply(changeTable(model, op), model),
            });
            context.openMenu({ x: e.clientX, y: e.clientY, items: [
              item('在上方插入行', { kind: 'insertRow', row: ri - 1 }, ri === 0),
              item('在下方插入行', { kind: 'insertRow', row: ri }),
              item('删除行', { kind: 'deleteRow', row: ri - 1 }, ri === 0, true),
              { label: '', separator: true },
              item('在左侧插入列', { kind: 'insertColumn', column: col }),
              item('在右侧插入列', { kind: 'insertColumn', column: col + 1 }),
              item('删除列', { kind: 'deleteColumn', column: col }, model.align.length === 1, true),
              { label: '', separator: true },
              item('上移行', { kind: 'moveRow', row: ri - 1, to: ri - 2 }, ri <= 1),
              item('下移行', { kind: 'moveRow', row: ri - 1, to: ri }, ri === 0 || ri === model.rows.length - 1),
              item('左移列', { kind: 'moveColumn', column: col, to: col - 1 }, col === 0),
              item('右移列', { kind: 'moveColumn', column: col, to: col + 1 }, col === model.align.length - 1),
              ...(['left', 'center', 'right'] as const).map((align, i) =>
                item(['左对齐', '居中对齐', '右对齐'][i], { kind: 'align', column: col, align })),
              { label: targetCells.length > 1 ? '清空选中的单元格' : '清空单元格', onClick: () => clearCells(model, targetCells) },
            ] });
          });
        }, true);
      }
      return {
        cell,
        sync(nextBlock, nextRow, nextCol, targetView) {
          cell.style.textAlign = nextBlock.align[nextCol] ?? '';
          const nextToken = nextRow.cells[nextCol];
          const nextRowTo = nextRow.to;
          const nextOffset = nextToken?.from ?? nextRowTo;
          const nextRaw = nextToken?.text ?? '';
          token = nextToken;
          rowTo = nextRowTo;
          info.from = nextBlock.from;
          info.to = nextBlock.to;
          info.offset = nextOffset;
          if (nextRaw !== raw || (hostEl?.classList.contains('cm-answer-cell') &&
              hostEl.dataset.sourceFrom !== String(nextOffset))) {
            raw = nextRaw;
            if (!editing) {
              if (controller) {
                const source = sourceOf(targetView.state);
                const projected = projectedNumbers(targetView.state);
                controller.update({
                  source: nextRaw,
                  sourceFrom: nextOffset,
                  equations: { ...projected.equations, from: projected.equations.from + nextOffset },
                  mathSource: { model: source.model, from: source.from + nextOffset },
                });
              } else if (!context.mountFragment && hostEl) {
                hostEl.textContent = nextRaw;
              } else {
                mount('reading');
              }
            }
          } else if (!editing && hostEl) {
            hostEl.dataset.sourceFrom = String(nextOffset);
          }
        },
        dispose() {
          fragment?.unload();
          fragment = undefined;
          controller = undefined;
        },
      };
    };

    const appendRow = (ri: number, row: TableBlock['rows'][number]) => {
      const section = ri === 0
        ? table.tHead ?? document.createElement('thead')
        : table.tBodies[0] ?? document.createElement('tbody');
      const tr = document.createElement('tr');
      const mountedCells: CellMount[] = [];
      for (let col = 0; col < currentBlock.align.length; col++) {
        const cm = createCell(ri, col, row);
        mountedCells.push(cm);
        tr.appendChild(cm.cell);
      }
      section.appendChild(tr);
      if (!section.parentNode) table.appendChild(section);
      rowMounts.push({ tr, cells: mountedCells });
    };

    currentBlock.rows.forEach((row, ri) => appendRow(ri, row));
    lifetime.register(() => {
      for (const rm of rowMounts) {
        for (const cm of rm.cells) cm.dispose();
      }
      rowMounts.length = 0;
    });

    const mountRecord: TableMount = {
      lifetime,
      block: currentBlock,
      sync(nextBlock, targetView) {
        currentBlock = nextBlock;
        mountRecord.block = nextBlock;
        wrap.dataset.tableFrom = String(nextBlock.from);
        if (syncCaption(nextBlock, targetView)) scheduleTableCaptionMeasure(targetView);
        const shared = Math.min(rowMounts.length, nextBlock.rows.length);
        for (let ri = 0; ri < shared; ri++) {
          const row = nextBlock.rows[ri];
          const mounted = rowMounts[ri];
          for (let col = 0; col < nextBlock.align.length; col++) {
            mounted.cells[col]?.sync(nextBlock, row, col, targetView);
          }
        }
        if (nextBlock.rows.length > rowMounts.length) {
          for (let ri = rowMounts.length; ri < nextBlock.rows.length; ri++) {
            appendRow(ri, nextBlock.rows[ri]);
          }
        } else if (nextBlock.rows.length < rowMounts.length) {
          wrap.style.minHeight = '';
          while (rowMounts.length > nextBlock.rows.length) {
            const removed = rowMounts.pop()!;
            for (const cm of removed.cells) cm.dispose();
            removed.tr.remove();
          }
          select();
        }
      },
    };
    tableMounts.set(wrap, mountRecord);

    if (!ro && currentBlock.editable) {
      frame.tabIndex = -1;
      let selecting: number | undefined;
      const document = wrap.ownerDocument;
      const stopSelect = () => { selecting = undefined; };
      table.addEventListener('pointerdown', event => {
        const target = event.target as Element;
        const cell = cellAt(target);
        const editor = target.closest('[contenteditable="true"]');
        if (!cell || event.button !== 0 || (editor && cell.contains(editor)) || target.closest('a,button,input,.cm-image-resize')) return;
        dragSelected = false;
        if (event.shiftKey && anchor) {
          event.preventDefault(); frame.focus({ preventScroll: true }); select(position(cell));
          return;
        }
        anchor = position(cell); select();
        if (event.pointerType === 'mouse') {
          selecting = event.pointerId;
          if (!table.querySelector('[contenteditable="true"]')) event.preventDefault();
        }
      });
      document.addEventListener('pointermove', event => {
        if (selecting !== event.pointerId || !anchor) return;
        const cell = cellAt(document.elementFromPoint(event.clientX, event.clientY));
        if (!cell) return;
        const end = position(cell);
        if (!dragSelected && end.row === anchor.row && end.col === anchor.col) return;
        if (!dragSelected) {
          frame.focus({ preventScroll: true }); document.getSelection()?.removeAllRanges();
        }
        dragSelected = true;
        select(end);
      }, { signal: lifetime.signal });
      document.addEventListener('pointerup', stopSelect, { signal: lifetime.signal });
      document.addEventListener('pointercancel', stopSelect, { signal: lifetime.signal });
      document.addEventListener('pointerdown', event => {
        if (!wrap.contains(event.target as Node)) { anchor = undefined; select(); }
      }, { capture: true, signal: lifetime.signal });
      frame.addEventListener('keydown', event => {
        if (event.target !== frame || !selected.length) return;
        if (event.key === 'Escape') select();
        else if ((event.key === 'Delete' || event.key === 'Backspace') && !event.isComposing) {
          const selection = tableCells();
          const changes = event.key === 'Delete' && deleteTableSelection(currentBlock, selection[0], selection.at(-1)!);
          if (changes) apply(changes); else clearCells(currentBlock, selection);
          view.focus();
        }
        else return;
        event.preventDefault(); event.stopPropagation();
      });
      frame.addEventListener('copy', event => {
        if (!selected.length || event.target !== frame || !event.clipboardData) return;
        const rows = new Map<number, string[]>();
        for (const { row, col } of tableCells()) {
          if (!rows.has(row)) rows.set(row, []);
          rows.get(row)!.push(currentBlock.rows[row]?.cells[col]?.text ?? '');
        }
        event.clipboardData.setData('text/plain', [...rows.values()].map(columns => columns.join('\t')).join('\n'));
        event.preventDefault(); event.stopPropagation();
      });
      // A gesture only changes DOM feedback. The existing core operations supply
      // all source patches together on drop, preserving one shared undo step.
      let drag: { pointer: number; axis: 'row' | 'column'; from: number; to: number;
        handle: HTMLButtonElement; items: HTMLElement[]; bounds: DOMRect[];
        startX: number; startY: number; moved: boolean } | undefined;
      const feedback = () => {
        frame.querySelectorAll('.cm-cell-dragging,.cm-table-drop-before,.cm-table-drop-after').forEach(element =>
          element.classList.remove('cm-cell-dragging', 'cm-table-drop-before', 'cm-table-drop-after'));
        if (!drag) return;
        const { axis, from, to, items } = drag;
        const dragCells = axis === 'row' ? [...items[from].children] : [...table.rows].map(row => row.cells[from]);
        dragCells.forEach(cell => cell.classList.add('cm-cell-dragging'));
        if (to !== from && to >= 0) items[to].classList.add(to < from ? 'cm-table-drop-before' : 'cm-table-drop-after');
      };
      const finish = (commit: boolean) => {
        const current = drag; if (!current) return;
        drag = undefined; feedback(); frame.classList.remove('is-dragging-row', 'is-dragging-column');
        wrap.ownerDocument.defaultView!.removeEventListener('scroll', cancelDrag, true); wrap.ownerDocument.defaultView!.removeEventListener('keydown', cancelKey);
        current.handle.setAttribute('aria-pressed', 'false');
        if (frame.hasPointerCapture(current.pointer)) frame.releasePointerCapture(current.pointer);
        if (commit && current.moved && current.to >= 0 && current.from !== current.to) structural(current.axis === 'row'
          ? { kind: 'moveRow', row: current.from, to: current.to }
          : { kind: 'moveColumn', column: current.from, to: current.to });
      };
      frame.addEventListener('pointerdown', event => {
        const handle = (event.target as Element).closest<HTMLButtonElement>('.cm-col-handle,.cm-row-handle');
        if (!handle || event.button !== 0 || drag) return;
        event.preventDefault(); event.stopPropagation();
        // Do not reorder a stale table while a cell owns an uncommitted draft.
        if (wrap.querySelector('[contenteditable="true"]')) { (wrap.ownerDocument.activeElement as HTMLElement)?.blur(); return; }
        const axis = handle.dataset.axis as 'row' | 'column';
        const items = axis === 'row' ? [...(table.tBodies[0]?.rows ?? [])] : [...table.tHead!.rows[0].cells];
        const index = Number(handle.dataset.index);
        drag = { pointer: event.pointerId, axis, from: index, to: index, handle, items,
          bounds: items.map(item => item.getBoundingClientRect()), startX: event.clientX, startY: event.clientY, moved: false };
        handle.setAttribute('aria-pressed', 'true'); frame.classList.add('is-dragging-' + axis);
        frame.setPointerCapture(event.pointerId); feedback();
        wrap.ownerDocument.defaultView!.addEventListener('scroll', cancelDrag, true); wrap.ownerDocument.defaultView!.addEventListener('keydown', cancelKey);
      });
      frame.addEventListener('pointermove', event => {
        if (!drag || drag.pointer !== event.pointerId) return;
        event.preventDefault();
        drag.moved ||= Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4;
        const box = table.getBoundingClientRect();
        const inside = event.clientX >= box.left - 24 && event.clientX <= box.right + 24 && event.clientY >= box.top - 24 && event.clientY <= box.bottom + 24;
        let to = inside ? drag.bounds.findIndex(rect => drag!.axis === 'row' ? event.clientY < rect.bottom : event.clientX < rect.right) : -1;
        if (inside && to < 0) to = drag.items.length - 1;
        if (to !== drag.to) { drag.to = to; feedback(); }
      });
      frame.addEventListener('pointerup', event => { if (drag?.pointer === event.pointerId) finish(true); });
      frame.addEventListener('pointercancel', () => finish(false));
      frame.addEventListener('lostpointercapture', () => finish(false));
      const cancelDrag = () => finish(false);
      const cancelKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && drag) { event.preventDefault(); finish(false); } };
      lifetime.register(() => finish(false));
      frame.addEventListener('keydown', event => {
        const handle = (event.target as Element).closest<HTMLButtonElement>('.cm-col-handle,.cm-row-handle');
        if (!handle || wrap.querySelector('[contenteditable="true"]')) return;
        const axis = handle.dataset.axis, from = Number(handle.dataset.index);
        const step = axis === 'row' ? event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
          : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
        if (!step) return;
        event.preventDefault(); event.stopPropagation();
        const to = from + step;
        structural(axis === 'row' ? { kind: 'moveRow', row: from, to } : { kind: 'moveColumn', column: from, to });
        view.dom.querySelector<HTMLButtonElement>(`.cm-table-wrap[data-table-from="${currentBlock.from}"] button[data-axis="${axis}"][data-index="${to}"]`)?.focus();
      });
      for (const [className, title, operation] of [
        ['cm-table-addrow', 'Add row', (model: TableBlock): TableOperation => ({ kind: 'insertRow', row: model.rows.length - 1 })],
        ['cm-table-addcol', 'Add column', (model: TableBlock): TableOperation => ({ kind: 'insertColumn', column: model.align.length })],
      ] as const) {
        const button = document.createElement('button'); button.type = 'button'; button.className = className; button.title = title; button.textContent = '+';
        button.setAttribute('aria-label', title);
        button.onmousedown = event => event.preventDefault();
        button.onclick = () => {
          if (!view.dom.isConnected || view.state.sliceDoc(currentBlock.from, currentBlock.to) !== currentBlock.key) return;
          const active = document.activeElement;
          if (active instanceof HTMLElement && wrap.contains(active) && active.isContentEditable) active.blur();
          // A cell commits in a blur microtask and may replace this widget. Use
          // the latest source model after that commit, rather than dropping the
          // click or applying a structural patch to the pre-edit snapshot.
          queueMicrotask(() => {
            const model = view.state.field(blockModel).tables.find(item => item.from === currentBlock.from);
            if (model?.editable) apply(changeTable(model, operation(model)), model);
          });
        };
        frame.appendChild(button);
      }
    }
    return wrap;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-bullet';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
}

/* ---------------- raw HTML blocks ---------------- */

// Strip scripts/handlers/dangerous URLs from raw note HTML before rendering it
// inline (Shale renders embedded HTML, e.g. CKEditor/Trilium tables, the same).
class HtmlBlockWidget extends WidgetType {
  destroy(dom: HTMLElement) { const lifetime = imageMounts.get(dom); imageMounts.delete(dom); lifetime?.unload(); }
  /** `referenceable` marks a real HTML block; whole-line inline HTML has no `html-` identity. */
  constructor(readonly html: string, readonly range?: { from: number; to: number }, readonly referenceable = false, readonly caption = '') {
    super();
  }
  eq(o: HtmlBlockWidget) {
    return o.html === this.html && o.range?.from === this.range?.from && o.range?.to === this.range?.to && o.referenceable === this.referenceable && o.caption === this.caption;
  }
  toDOM(view: EditorView) {
    const div = document.createElement('div');
    div.className = 'cm-html-block';
    const lifetime = new RenderLifetime(); imageMounts.set(div, lifetime);
    const imageTargets: string[] = [];
    const resolveRawUrl = contextOf(view).rawUrl;
    div.innerHTML = sanitizeHtml(this.html, target => {
      imageTargets.push(target);
      return resolveRawUrl(target);
    });
    presentHtmlImages(div, imageTargets, () => view.requestMeasure(), lifetime.signal);
    const range = this.range;
    if (range && this.referenceable) {
      const source = sourceOf(view.state), html = htmlContents(source.model).find(entry => entry.representation === 'block' && entry.from === range.from + source.from);
      if (html) { const caption = document.createElement('div'); caption.className = 'cm-html-caption'; caption.textContent = htmlCaption(numbered(view.state, html)); div.append(caption); }
    }
    if (range && (this.referenceable || !view.state.readOnly)) div.appendChild(blockControls(view,
      this.referenceable ? { range: () => range, kind: 'html' } : undefined,
      view.state.readOnly ? undefined : sourceButton(view, range, 'HTML')));
    for (const anchor of div.querySelectorAll('a[href]'))
      bindLinkActions(anchor as HTMLAnchorElement, intent => followRenderedLink(view, anchor.getAttribute('href')!, intent));
    return div;
  }
  ignoreEvent() {
    return false;
  }
}

/** Locate raw HTML blocks (whole-line ranges) via the markdown syntax tree. */
function scanHtmlBlocks(state: EditorState): { from: number; to: number }[] {
  return state.field(syntaxModel).htmlBlocks.map((range) => ({
    from: state.doc.lineAt(range.from).from,
    to: state.doc.lineAt(Math.max(range.from, range.to - 1)).to,
  }));
}

class FrontmatterWidget extends WidgetType {
  constructor(readonly yaml: string, readonly ro: boolean, readonly types: Record<string, string>) { super(); }
  eq(other: FrontmatterWidget) { return other.yaml === this.yaml && other.ro === this.ro && other.types === this.types; }
  ignoreEvent() { return true; }
  destroy(dom: HTMLElement) { disposePropertyEditor(dom); }
  toDOM(view: EditorView) {
    const range = view.state.field(syntaxModel).frontmatter;
    return createPropertyEditor(this.yaml, this.ro, {
      context: contextOf(view), text: () => view.state.doc.toString(), readOnly: () => view.state.readOnly,
      apply: changes => view.dispatch({ changes, userEvent: 'input.properties' }), focus: () => view.focus(),
      sourceEntry: range ? () => sourceButton(view, range, '属性') : undefined,
    });
  }
}

/* ---------------- helpers ---------------- */

// Shale line/span classes (§20): HyperMD-header-N lines, cm-header-N spans.
const HEADING_LEVEL: Record<string, number> = {
  ATXHeading1: 1, ATXHeading2: 2, ATXHeading3: 3,
  ATXHeading4: 4, ATXHeading5: 5, ATXHeading6: 6,
};

const EMPHASIS_CLASS: Record<string, string> = {
  StrongEmphasis: 'cm-strong',
  Emphasis: 'cm-em',
  InlineCode: 'cm-inline-code cm-code',
  Strikethrough: 'cm-strikethrough cm-strike',
};

const hidden = Decoration.replace({});
/** Renderable syntax shown as source (caret on it) uses the faint ^id colour, like Shale. */
const sourceSyntax = (kind: string) => Decoration.mark({ class: 'cm-formatting cm-formatting-' + kind });

function attachmentUrl(target: string, view: EditorView): string {
  return contextOf(view).rawUrl(target);
}

// Standalone page references can themselves host tables and interactive
// diagrams. Keep the most recently resolved pages across viewport changes,
// without mounting unseen notes or retaining every page of a large index.
const diagramLines = StateField.define<readonly number[]>({
  create: () => [],
  update(lines, tr) {
    if (!tr.state.field(livePreviewState)) return [];
    const resolved = tr.state.field(embeddedFormulasField);
    if (!tr.docChanged && resolved === tr.startState.field(embeddedFormulasField) &&
        tr.startState.field(livePreviewState)) return lines;
    const positions: number[] = [];
    const recent = new Set([...resolved.keys()].slice(-6));
    for (const link of tr.state.field(documentMetadata).linkOccurrences) {
      if (!link.embed) continue;
      const isDiagramRef = /^\^(?:svg|mermaid|html)-/.test(link.target) && resolved.has(link.target);
      const isHtmlFile = /\.html?(?:[|#?]|$)/i.test(link.target);
      if (!isDiagramRef && !isHtmlFile && !recent.has(wikiDestination(link.target))) continue;
      const line = tr.state.doc.lineAt(link.from);
      if (line.from === link.from && line.to === link.to) positions.push(line.from);
    }
    return positions;
  },
  provide: field => EditorView.decorations.compute([field], state => {
    const shaleDiagramLines = state.field(field);
    // Never attach view-specific data to CodeMirror's shared empty set.
    return shaleDiagramLines.length ? Object.assign(Decoration.set(shaleDiagramLines.map(pos =>
      Decoration.line({}).range(pos))), { shaleDiagramLines }) : Decoration.none;
  }),
});

function buildDecorations(view: EditorView, previous?: DecorationSet, changes?: ChangeDesc): DecorationSet {
  const all: Range<Decoration>[] = [];
  const composition = view.state.field(compositionSelection);
  const sel = selectionForReveal(view.state);
  const doc = view.state.doc;
  const requested = (contextOf(view) as ProjectionContext).headingRequest;
  const shift = requested ? headingOffset(requested, view.state.field(documentMetadata).headings) : 0;
  const htmlPrior = new Map<string, HtmlAttachmentWidget>();
  previous?.between(0, changes?.length ?? doc.length, (from, to, decoration) => {
    const widget = decoration.spec.widget;
    if (widget instanceof HtmlAttachmentWidget) htmlPrior.set(`${changes?.mapPos(from, 1) ?? from}:${changes?.mapPos(to, -1) ?? to}`, widget);
  });
  const htmlWidget = (target: string, from: number, to: number) => {
    if (!contextOf(view).allowHtmlExecution) return;
    const source = sourceOf(view.state), content = numbered(view.state, htmlContents(source.model).find(entry => entry.representation === 'attachment' && entry.from === source.from + from));
    if (!content) return;
    const prior = htmlPrior.get(`${from}:${to}`), identity = prior?.target === target ? prior.identity : {};
    return new HtmlAttachmentWidget(target, to - from, content, identity, partiallyTouches(from, to));
  };

  // Overlap guard: two content-replacing decorations may not overlap, or CM
  // throws and the whole plugin is disabled. Track claimed replace ranges and
  // skip any new replace that collides. Marks/line decos don't need this.
  const replaced: { from: number; to: number; hidden: boolean }[] = [];
  const pushReplace = (from: number, to: number, deco: Decoration) => {
    if (from >= to) return;
    for (const r of replaced) if (from < r.to && to > r.from) return;
    replaced.push({ from, to, hidden: !deco.spec.widget });
    all.push(deco.range(from, to));
  };

  // selection overlaps [from,to] (inclusive) → reveal raw syntax for that span.
  // In reading mode (readonly) nothing is ever revealed — same render, no edit.
  const readonly = view.state.field(livePreviewReadonly, false) ?? false;
  const touches = (from: number, to: number, keepClosingMark = false) => {
    if (readonly || forceRendered(view.state, { from, to })) return false;
    return selectionTouches({ from, to }, sel.ranges) ||
      (keepClosingMark && composition.active && composition.left.ranges.some(range => range.empty && range.head === to));
  };
  const partiallyTouches = (from: number, to: number) => {
    if (readonly || forceRendered(view.state, { from, to })) return false;
    return selectionPartiallyTouches({ from, to }, sel.ranges);
  };
  const visualReplace = (from: number, to: number, widget: WidgetType) => {
    if (partiallyTouches(from, to)) all.push(Decoration.widget({ widget, side: 1 }).range(to));
    else pushReplace(from, to, Decoration.replace({ widget }));
  };
  const lineActive = (pos: number) => {
    if (readonly) return false;
    const line = doc.lineAt(pos);
    return touches(line.from, line.to);
  };

  const { commentLines, inlineMathByLine, mathRanges } = view.state.field(blockModel);
  // Frontmatter range (rendered by frontmatterField) — the regex passes skip it.
  const fmEnd = view.state.field(syntaxModel).frontmatter?.to ?? 0;

  // Tables are rendered as block widgets by `tableField`. When a table is shown
  // (selection not inside it) the plugin must NOT decorate inside its range, or
  // its inline replaces would collide with the block widget. Editable tables
  // (selection inside) get normal raw-markdown handling.
  const tables = view.state.field(blockModel).tables.filter((table) => !sourceIsOpen(view.state, table));
  const renderedTable = (from: number, to: number) =>
    tables.some((t) => from >= t.from && to <= t.to);

  // Raw HTML blocks are rendered by `htmlBlockField` (block widget). Same rule as
  // tables: skip plugin decorations inside a block that's shown (caret outside).
  const htmlBlocks = scanHtmlBlocks(view.state);
  const renderedHtml = (from: number, to: number) =>
    htmlBlocks.some((h) => from >= h.from && to <= h.to && !partiallyTouches(h.from, h.to));

  // Inline code and code blocks are literal — wikilink/embed/link/tag syntax
  // inside them must stay raw (e.g. `![[file]]` in backticks is not an embed).
  const model = view.state.field(syntaxModel);
  const links = view.state.field(documentMetadata).linkOccurrences;
  const referenceImages = [...imageEmbeds(sourceOf(view.state).model), ...htmlContents(sourceOf(view.state).model).flatMap(entry => entry.attachment ? [entry.attachment] : [])]
    .filter(image => image.kind === 'reference').sort((a, b) => a.from - b.from);
  let nextReferenceImage = 0;
  const lineExcludedRanges = [...model.html, ...model.entities];
  const codeRanges = [...model.literal, ...lineExcludedRanges, ...view.state.field(blockModel).math];
  const inCode = (from: number, to: number, ignoreMath = false) => {
    for (const r of codeRanges) if (from < r.to && to > r.from) return true;
    return !ignoreMath && mathRanges.some(r => r.kind === 'dollar' && from < r.to && to > r.from);
  };

  const tree = view.state.field(syntaxModel).tree;
  const boundaryMarkers = contentTargets(model).targets.flatMap(target => target.kind === 'range' ? target.protectedSpans : []);

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        const name = node.name;
        const codeSource = name === 'FencedCode' || name === 'CodeBlock';
        if (blockEffectOwns(view.state, node) || (!codeSource && sourceOwns(view.state, node)) ||
          mathRanges.some(formula => formula.kind === 'dollar' && node.from >= formula.from && node.to <= formula.to)) return false;

        // Only block code excludes whole lines before structural prefixes.
        // InlineCode is already in model.literal and can contain QuoteMark.
        if (name === 'FencedCode' || name === 'CodeBlock') {
          lineExcludedRanges.push({ from: node.from, to: node.to });
        }

        // Don't decorate inside a rendered table/HTML block — their fields own it.
        if (renderedTable(node.from, node.to) || renderedHtml(node.from, node.to)) return;

        // The grammar owns thematic breaks, including quoted/nested rules.
        // Replace only the rule node; structural > text keeps its own layout.
        if (name === 'HorizontalRule') {
          if (!inCode(node.from, node.to)) {
            const line = doc.lineAt(node.from);
            all.push(Decoration.line({ class: 'HyperMD-hr' }).range(line.from));
            if (!lineActive(line.from)) {
              pushReplace(node.from, node.to, Decoration.replace({ widget: new HrWidget() }));
            }
          }
          return false;
        }

        // Code block lines: HyperMD-codeblock(-begin/-end) like Shale.
        // Indented code (4 spaces): mono font, NO background — just the indent
        // guide on the leading unit, like Shale.
        if (name === 'CodeBlock') {
          const first = doc.lineAt(node.from).number;
          const last = doc.lineAt(Math.min(node.to, doc.length)).number;
          for (let i = first; i <= last; i++) {
            const l = doc.line(i);
            all.push(Decoration.line({ class: 'HyperMD-codeblock' }).range(l.from, l.from));
            const ws = l.text.match(/^(\t| {4})/);
            if (ws) all.push(Decoration.mark({ class: 'cm-indent' }).range(l.from, l.from + ws[1].length));
          }
          return;
        }

        if (name === 'FencedCode') {
          const explicitSource = sourceOwns(view.state, node);
          const first = doc.lineAt(node.from).number;
          const last = doc.lineAt(Math.min(node.to, doc.length)).number;
          const blockTouched = !readonly && !forceRendered(view.state, node) &&
            sel.ranges.some(range => range.from <= node.to && range.to >= node.from);
          const fences: { from: number; to: number }[] = [];
          for (let child = node.node.firstChild; child; child = child.nextSibling) {
            if (child.name === 'CodeMark') fences.push(child);
          }
          const code = view.state.field(blockModel).containers.find((block) => block.kind === 'code' && block.from === doc.line(first).from);
          const lang = code?.language ?? '';
          for (let i = first; i <= last; i++) {
            const l = doc.line(i);
            const logical = stripQuotePrefix(l.text, code?.depth ?? 0);
            const prefixLength = l.text.length - logical.length;
            const fence = fences.find(mark => mark.from >= l.from && mark.from <= l.to);
            all.push(
              Decoration.line({
                class:
                  'HyperMD-codeblock HyperMD-codeblock-bg' +
                  (i === first ? ' HyperMD-codeblock-begin' : '') +
                  (i === last ? ' HyperMD-codeblock-end' : ''),
                attributes: !explicitSource && !blockTouched && i === first && lang ? { 'data-lang': lang } : undefined,
              }).range(l.from, l.from),
            );
            if (explicitSource) continue;
            if (i === first && !blockTouched && code?.closed && (!contextOf(view).sourceFragment || contextOf(view).answerMode))
              all.push(Decoration.widget({ widget: new CodeReferenceWidget(fenceKind(lang), contextOf(view).answerMode ? code : undefined), side: 1 }).range(l.to));
            if (readonly && fence) pushReplace(l.from, l.to, hidden);
            else {
              if (!blockTouched && prefixLength) pushReplace(l.from, l.from + prefixLength, hidden);
              if (fence) all.push(Decoration.mark({ class: 'cm-formatting cm-formatting-code-block',
                attributes: blockTouched ? undefined : { style: 'color: transparent' },
              }).range(fence.from, l.to));
            }
          }
          return;
        }

        // Body-local titles keep native text/caret ownership and ordinary link targets.
        if (name === BODY_HEADING_NODE) {
          const line = doc.lineAt(node.from);
          const parts = bodyHeadingParts(doc.sliceString(node.from, node.to))!;
          all.push(Decoration.line({ class: 'cm-body-heading', attributes: {
            role: 'heading', 'aria-level': String(BODY_HEADING_LEVEL),
          } }).range(line.from));
          const marks = [{ from: node.from, to: node.from + parts.contentFrom }];
          if (parts.closingFrom !== null) marks.push({ from: node.from + parts.closingFrom, to: node.to });
          for (const mark of marks) {
            if (!lineActive(node.from)) pushReplace(mark.from, mark.to, hidden);
            else if (mark.to > mark.from) all.push(Decoration.mark({ class: 'cm-formatting cm-formatting-header' }).range(mark.from, mark.to));
          }
          return;
        }

        // Headings: size the line; conceal "# " unless caret on the line.
        if (HEADING_LEVEL[name]) {
          const line = doc.lineAt(node.from);
          const lv = HEADING_LEVEL[name] + shift;
          all.push(
            Decoration.line({ class: `cm-h${lv} HyperMD-header HyperMD-header-${lv}${!doc.sliceString(fmEnd, line.from).trim() ? ' cm-leading-heading' : ''}` }).range(line.from, line.from),
          );
          const m = doc.sliceString(line.from, line.to).match(/^((?: {0,3}> ?)*)(#{1,6}\s+)/);
          if (m) {
            if (!lineActive(node.from)) pushReplace(line.from + m[1].length, line.from + m[1].length + m[2].length, hidden);
            else
              all.push(
                Decoration.mark({ class: 'cm-formatting cm-formatting-header' }).range(
                  line.from + m[1].length,
                  line.from + m[1].length + m[2].length,
                ),
              );
          }
          return;
        }

        // Inline emphasis / code / strikethrough: always style; conceal marks
        // only when the caret is outside the span.
        if (EMPHASIS_CLASS[name]) {
          const marks: { from: number; to: number }[] = [];
          const markName = name === "InlineCode" ? "CodeMark" :
            name === "Strikethrough" ? "StrikethroughMark" : "EmphasisMark";
          for (let child = node.node.firstChild; child; child = child.nextSibling) {
            // Multiline inline nodes can also contain structural QuoteMark/ListMark.
            if (child.name === markName) marks.push(child);
          }
          // Markdown may pair TeX's ^* markers across two different formulas.
          // Their delimiter tokens belong to math even when this node spans both.
          // Skip this node's decoration, but still visit unrelated child syntax.
          if (marks.some(mark => mathRanges.some(formula => formula.kind === 'dollar' &&
            mark.from < formula.to && mark.to > formula.from))) return;
          all.push(Decoration.mark({ class: EMPHASIS_CLASS[name] }).range(node.from, node.to));
          const ownsCaret = touches(node.from, node.to, true) && !model.nodes.some((child) =>
            EMPHASIS_CLASS[child.name] && child.from >= node.from && child.to <= node.to &&
            (child.from !== node.from || child.to !== node.to) && touches(child.from, child.to, true));
          if (!ownsCaret) {
            for (const mark of marks) pushReplace(mark.from, mark.to, hidden);
          } else {
            const kind = name === 'InlineCode' ? 'code' : name === 'Strikethrough' ? 'strikethrough' : 'em';
            for (const mark of marks) if (mark.to > mark.from) all.push(sourceSyntax(kind).range(mark.from, mark.to));
          }
          return;
        }
      },
    });
  }

  // Regex passes (links, images, wikilinks, tasks, bullets, blockquotes, tags).
  const ranges = [...view.visibleRanges];
  for (const from of view.state.field(diagramLines)) {
    const fold = foldedRanges(view.state).iter(from);
    if (!view.visibleRanges.some(r => r.from <= from && from <= r.to) &&
        !(fold.value && fold.from <= from && fold.to > from)) {
      ranges.push(doc.lineAt(from));
    }
  }
  // Hidden spans can split a single line across visible ranges. Visit each
  // line once, in source order, including any offscreen diagram lines.
  if (ranges.length > view.visibleRanges.length) ranges.sort((a, b) => a.from - b.from);
  let lastLine = 0;
  for (const { from, to } of ranges) {
    const startLine = Math.max(lastLine + 1, doc.lineAt(from).number);
    const endLine = doc.lineAt(to).number;
    if (endLine < startLine) continue;
    lastLine = endLine;
    for (let ln = startLine; ln <= endLine; ln++) {
      const line = doc.line(ln);
      const text = line.text;
      if (blockEffectOwns(view.state, line)) continue;
      const sourceLine = sourceOwns(view.state, line) && !/^\s*!\[\[/.test(text);
      if (sourceLine) {
        // Source entry owns the body, but an enclosing quote still owns its
        // structural prefix unless that whole quote was also opened as source.
        let quoted = false;
        for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(line.to, -1); node; node = node.parent) {
          if (node.name === 'Blockquote' && !sourceOwns(view.state, {
            from: doc.lineAt(node.from).from, to: node.to,
          })) { quoted = true; break; }
        }
        if (!quoted) continue;
      }

      // Skip lines covered by a rendered table / HTML block widget.
      if (!sourceLine && !lineActive(line.from)) for (const boundary of boundaryMarkers) {
        if (boundary.from >= line.from && boundary.to <= line.to) pushReplace(boundary.from, boundary.to, Decoration.replace({}));
      }
      if (renderedTable(line.from, line.to) || renderedHtml(line.from, line.to)) continue;
      // Skip the frontmatter block (rendered by frontmatterField).
      if (line.to <= fmEnd) continue;
      // Block code / HTML owns the whole line. Math source still has structural
      // quote prefixes; its literal body is excluded after prefix layout below.
      if (lineExcludedRanges.some((r) => r.from <= line.from && r.to >= line.to)) continue;
      // Whole-line %% block comment region → grey out, keep raw.
      if (commentLines.has(ln)) {
        all.push(Decoration.line({ class: 'cm-comment' }).range(line.from, line.from));
        continue;
      }

      // Inline-HTML paragraph line (e.g. `<u>…</u> và <mark>…`): Lezer only marks
      // block-level openers as HTMLBlock, so render whole-line inline HTML here.
      if (!sourceLine && /^<[a-zA-Z][^>]*>/.test(text) && !lineActive(line.from) && !inCode(line.from, line.to) && !view.state.field(syntaxModel).html.some((tag) => tag.from >= line.from && tag.to <= line.to)) {
        pushReplace(line.from, line.to, Decoration.replace({ widget: new HtmlBlockWidget(text, { from: line.from, to: line.to }) }));
        continue;
      }

      // Blockquote / callout (callout regex + colors/icons per §7/§21).
      // `bodyStart` = offset past the `>` markers so list/task handling below
      // also works INSIDE quotes and callouts.
      let bodyStart = 0;
      const quotePrefix = text.match(QUOTE_MARKERS_RE);
      const header = quotePrefix ? view.state.field(blockModel).containers.find((block) => block.kind === 'callout' && block.from === line.from) : undefined;
      if (quotePrefix) {
        const prefix = quotePrefix[0];
        bodyStart = prefix.length;
        // Every structural quote prefix, including a Callout title, retains its
        // own native width and reveal policy independently of the type marker.
        all.push(Decoration.line({ attributes: { 'data-prefix-layout': String(line.from) } }).range(line.from));
        // A revealed type token shows the whole header as source: its `>` too.
        const headerSource = !!header && !sourceLine && touches(header.markerFrom, header.titleFrom);
        const end = line.from + bodyStart;
        const reveal = touches(line.from, end) && sel.ranges.some(range =>
          range.empty ? range.head >= line.from && (range.head < end || range.head === end && !prefix.endsWith(' ')) : range.from < end && range.to > line.from);
        all.push(Decoration.mark({ class: 'cm-quote-prefix' +
          (headerSource || reveal ? ' is-revealed' : '') }).range(line.from, end));
        // Chromium can append preedit to the last text node. Only the marker
        // is hidden. The separator must inherit the body's visible text color.
        if (!readonly && prefix.endsWith(' ')) {
          all.push(Decoration.mark({ class: 'cm-quote-space' }).range(end - 1, end));
        }
        if (header && !sourceLine) {
          const folded = isCalloutFolded(view.state, header.from, header.fold);
          // Source-revealed headers drop the title presentation (CSS keys off this class).
          if (headerSource) {
            all.push(Decoration.line({ class: 'cm-callout-source' }).range(line.from));
            if (header.titleFrom > header.markerFrom) all.push(sourceSyntax('callout').range(header.markerFrom, header.titleFrom));
          }
          if (!headerSource) {
            const quoteGap = text.slice(0, header.markerFrom - line.from).split('>').at(-1)!;
            all.push(Decoration.mark({ class: 'cm-callout-heading', inclusive: true }).range(header.markerFrom, line.to));
            pushReplace(header.markerFrom, header.titleFrom, Decoration.replace({
              widget: new CalloutHeadWidget(calloutStyle(header.type).icon, header.type, `${calloutStyle(header.type).label} ${numbered(view.state, academicBlocks(sourceOf(view.state).model).find(block => block.kind === 'callout' && block.from === sourceOf(view.state).from + header.from))?.number ?? ''}`.trim(), Boolean(header.title), quoteGap),
            }));
          }
          // Without title text the trailing widget supplies the editable
          // boundary after the replaced marker (including after Escape).
          const controlAt = header.title ? line.from : line.to;
          const side = header.title ? -1 : 1;
          all.push(Decoration.widget({
            widget: new CalloutFoldWidget(folded, header.from), side,
          }).range(controlAt));
          const editable = !readonly && !view.state.readOnly;
          const answer = contextOf(view).answerMode ? header : undefined;
          const reference = !!answer || !contextOf(view).sourceFragment;
          if (editable || reference) {
            all.push(Decoration.line({ attributes: { style: `--callout-controls:${Number(editable) + (answer ? 3 : reference ? 2 : 0)}` } }).range(line.from));
            all.push(Decoration.widget({ widget: new CalloutControlsWidget(reference, editable, answer), side }).range(controlAt));
          }
          if (header.title && header.titleFrom < line.to) all.push(Decoration.mark({ class: 'cm-callout-title', inclusiveEnd: true }).range(header.titleFrom, line.to));
          bodyStart = header.titleFrom - line.from;
        }
      }

      if (sourceLine) continue;

      // Task checkbox + bullet — applied to the line body (works in quotes /
      // callouts too). Per §7 any single char is a valid status and any
      // non-space status counts as checked (no hard-coded custom-state list).
      const body = bodyStart ? text.slice(bodyStart) : text;
      const bodyFrom = line.from + bodyStart;
      // A Callout header isn't a list marker, even inside a parent ListItem.
      // Its quote prefix above still follows the shared native layout.
      const list = header ? null : markdownListLine(view.state, line);
      const prefix = list?.header ? body.match(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[.\][ \t]+)?/) : null;
      if (list) {
        all.push(Decoration.line({ class: 'HyperMD-list-line', attributes: { 'data-prefix-layout': String(line.from) } }).range(line.from));
        const from = line.from + list.quoteTo;
        const to = prefix ? bodyFrom + prefix[0].length : line.from + list.indentTo;
        // Inclusive edges keep marker replacement widgets inside the measured
        // prefix box instead of leaving a bullet/checkbox outside its advance.
        if (to > from) all.push(Decoration.mark({ class: 'cm-list-prefix', inclusive: true }).range(from, to));
        if (list.header && list.item.parent?.name === 'OrderedList') {
          const marker = list.item.getChild('ListMark');
          if (marker) all.push(Decoration.mark({ class: 'cm-list-number' }).range(marker.from, marker.to));
        }
      }
      // Use the same indentation unit as contextual Tab, not a fixed four spaces.
      if (list) {
        const ws = text.slice(list.quoteTo, list.indentTo);
        let i = 0, column = 0;
        const unit = getIndentUnit(view.state);
        while (i < ws.length) {
          let end = i;
          const nextColumn = (Math.floor(column / unit) + 1) * unit;
          while (end < ws.length && column < nextColumn) {
            column += ws[end++] === '\t' ? view.state.tabSize - column % view.state.tabSize : 1;
          }
          all.push(Decoration.mark({ class: 'cm-indent' }).range(line.from + list.quoteTo + i, line.from + list.quoteTo + end));
          i = end;
        }
      }
      const task = prefix ? body.match(/^([ \t]*)([-*+])[ \t]+\[(.)\][ \t]/) : null;
      if (task) {
        all.push(
          Decoration.line({
            class: 'HyperMD-list-line HyperMD-task-line',
            attributes: { 'data-task': task[3] },
          }).range(line.from, line.from),
        );
        const boxPos = bodyFrom + task[0].length - 3;
        if (!touches(line.from, boxPos + 2)) {
          pushReplace(bodyFrom + task[1].length, boxPos + 2, Decoration.replace({ widget: new CheckboxWidget(task[3] !== ' ', boxPos) }));
        } else all.push(sourceSyntax('task').range(bodyFrom + task[1].length, boxPos + 2));
      } else {
        const bullet = prefix ? body.match(/^([ \t]*)([-*+])([ \t]+)/) : null;
        if (bullet) {
          // Replace only the marker. Source whitespace keeps the same column
          // widths in live and source mode, including tab-aligned list bodies.
          const start = bodyFrom + bullet[1].length;
          const markerEnd = start + 1;
          if (!touches(start, markerEnd)) {
            pushReplace(start, markerEnd, Decoration.replace({ widget: new BulletWidget() }));
          } else all.push(sourceSyntax('list').range(start, markerEnd));
        }
      }

      // A multiline inline-code span can cover a whole continuation line.
      // Its quote/list prefixes still belong to the structural layout above;
      // only the remaining body passes must stay literal.
      if (codeRanges.some((r) => r.from <= line.from && r.to >= line.to)) continue;

      // Inline tags → pill styling. Charset per §7; an editor tag must contain a
      // letter and a pure-number tag (#123) is not a tag.
      const tagRe = /(^|\s)(#[^ -⁯⸀-⹿'!"#$%&()*+,.:;<=>?@^`{|}~[\]\\\s]+)/g;
      let tm: RegExpExecArray | null;
      while ((tm = tagRe.exec(text))) {
        const tag = tm[2];
        if (/^#\d+$/.test(tag) || !/\p{L}/u.test(tag)) continue;
        const s = line.from + tm.index + tm[1].length;
        if (inCode(s, s + tag.length)) continue;
        all.push(Decoration.mark({ class: 'cm-hashtag cm-hashtag-begin cm-tag', attributes: { 'data-native-tag': tag.slice(1) } }).range(s, s + 1));
        all.push(Decoration.mark({ class: 'cm-hashtag cm-hashtag-end cm-tag', attributes: { 'data-native-tag': tag.slice(1) } }).range(s + 1, s + tag.length));
      }

      // ==Highlight== → LaTeX \boxed-style; conceal the markers when the caret is outside.
      const lineHighlights: { from: number; to: number }[] = [];
      const hlRe = /==(?![\s=])(.+?)==/g;
      let m: RegExpExecArray | null;
      while ((m = hlRe.exec(text))) {
        const s = line.from + m.index;
        const e = s + m[0].length;
        // Only delimiters declare highlighting; a contained formula keeps its own renderer.
        if (inCode(s, s + 2, true) || inCode(e - 2, e, true)) continue;
        lineHighlights.push({ from: s + 2, to: e - 2 });
        if (!touches(s, e)) {
          pushReplace(s, s + 2, hidden);
          pushReplace(e - 2, e, hidden);
        } else {
          all.push(Decoration.mark({ class: 'cm-formatting cm-formatting-highlight' }).range(s, s + 2));
          all.push(Decoration.mark({ class: 'cm-formatting cm-formatting-highlight' }).range(e - 2, e));
        }
      }
      const isHiddenRange = (from: number, to: number): boolean => {
        let pos = from;
        while (pos < to) {
          const hit = replaced.find(r => r.hidden && r.from <= pos && r.to > pos);
          if (!hit) return false;
          pos = hit.to;
        }
        return true;
      };
      const highlightRoleFor = (from: number, to: number): HighlightRole => {
        const host = lineHighlights.find(h => from >= h.from && to <= h.to);
        if (!host) return '';
        const start = isHiddenRange(host.from, from);
        const end = isHiddenRange(to, host.to);
        if (start && end) return 'solo';
        if (start) return 'start';
        if (end) return 'end';
        return 'mid';
      };

      // %%Comment%% — greyed out (dropped from reading view, visible faint in editor).
      const cmtRe = /%%(.+?)%%/g;
      while ((m = cmtRe.exec(text))) {
        const s = line.from + m.index;
        const e = s + m[0].length;
        if (inCode(s, e) || boundaryMarkers.some(marker => marker.from === s && marker.to === e)) continue;
        all.push(Decoration.mark({ class: 'cm-comment' }).range(s, e));
      }

      // Formula boundaries are shared with snippets, diagnostics and formatting.
      for (const formula of inlineMathByLine.get(line.number) ?? []) {
        const s=formula.from,e=formula.to;
        if(inCode(s,e,true))continue;
        if(!mathSourceVisible(view.state,formula))pushReplace(s,e,Decoration.replace({widget:numberedMath(view.state,formula.tex,formula.display,formula,false,highlightRoleFor(s,e))}));
        else all.push(Decoration.mark({class:'cm-math'}).range(s,e));
      }

      // Wikilinks / embeds — alias after the FIRST `|`; default display text
      // `href.split('#').filter(Boolean).join(' > ')`; nested `[[` rejected (§7).
      let hasRenderedImage = false;
      const wikiRe = /(!?)\[\[(.+?)\]\]/g;
      while ((m = wikiRe.exec(text))) {
        const s = line.from + m.index;
        const e = s + m[0].length;
        if (inCode(s, e)) continue;
        let low = 0, high = links.length;
        while (low < high) { const middle = (low + high) >>> 1; if (links[middle].from < s) low = middle + 1; else high = middle; }
        const semantic = links[low];
        if (semantic?.from !== s || semantic.to !== e || semantic.kind !== 'wiki') continue;
        const inner = m[2];
        if (inner.includes('[[')) continue;
        const isEmbed = m[1] === '!';
        const source = sourceOf(view.state), tableCell = isTableCellRange(source.model, source.from + s, source.from + e);
        const parts = wikiLinkParts(inner, tableCell), pi = parts.dividerFrom;
        const href = (tableCell ? wikiDestination(inner, true) : semantic.target)
          .replace(/\\$/, '')
          .replace(/ /g, ' ')
          .trim()
          .normalize('NFC');
        const alias = parseLinkTarget(inner, tableCell).alias?.trim() ?? null;
        const defaultDisplay = href.split('#').filter(Boolean).join(' > ');
        const destination = parseLinkTarget(href);
        const paged = isEmbed ? parsePagedReference(destination.path, destination.fragment) : undefined;
        const bitmap = isEmbed && /\.(bmp|png|jpe?g|gif|svg|webp|avif)$/i.test(href.split(/[?#]/)[0]);
        const blockEmbed = isEmbed && /^(?:[ \t]*> ?)*[ \t]*$/.test(text.slice(0, m.index)) && /^[ \t]*(?:\^[^\s]+)?$/.test(text.slice(m.index + m[0].length));
        if (!paged && !bitmap && !blockEmbed && touches(s, e)) {
          const open = s + m[1].length + 2;
          all.push(sourceSyntax('link').range(s, pi > 0 ? open + parts.dividerTo : open));
          all.push(sourceSyntax('link').range(e - 2, e));
          continue;
        }
        if (paged) {
          hasRenderedImage = true;
          visualReplace(s, e, new PagedEmbedWidget(href, alias ?? '', paged, contextOf(view).files, contextOf(view).sourcePath));
          continue;
        }
        if (bitmap) {
          const image = numbered(view.state, imageAt(source.model, source.from + s));
          const parameters = image?.parameters ?? parseImageParameters(href, alias);
          hasRenderedImage = true;
          visualReplace(s, e, new ImageWidget(attachmentUrl(parameters.target, view), alias ?? '',
            parameters.width, parameters.height, readonly, href, image, partiallyTouches(s, e) ? e - s : 0));
        } else if (isEmbed && (VIDEO_EXT_RE.test(href) || AUDIO_EXT_RE.test(href))) {
          // `![[clip.mp4]]` / `![[song.mp3]]` → native HTML5 player like Shale.
          const kind = VIDEO_EXT_RE.test(href) ? 'video' : 'audio';
          // width param (video only): last `|` segment `300` / `300x200`
          let w: number | undefined;
          if (kind === 'video' && pi > 0) {
            const segs = inner.split('|');
            const sm = segs[segs.length - 1].match(/^\s*([0-9]+)\s*(?:x\s*[0-9]+\s*)?$/);
            if (sm) w = Number(sm[1]);
          }
          visualReplace(s, e, new MediaWidget(attachmentUrl(href, view), href, kind, w));
        } else if (isEmbed && /\.html?$/i.test(href.split('#')[0]) && contextOf(view).allowHtmlExecution) {
          const widget = htmlWidget(href, s, e);
          if (widget) { hasRenderedImage = true; visualReplace(s, e, widget); }
        } else if (isEmbed && (/\.(?:md|markdown|board)$/i.test(href.split('#')[0]) || !/\.[a-z0-9]{1,5}$/i.test(href.split('#')[0]))) {
          if (/^\^(?:svg|mermaid|html|fig)-/.test(destination.fragment)) hasRenderedImage = true;
          // `![[note]]` (no binary extension) → real transclusion like Shale.
          const formulas = projectedNumbers(view.state).equations;
          const instances = formulas.occurrences.filter(occurrence => occurrence.embed && occurrence.from === formulas.from + s);
          visualReplace(s, e, new NoteEmbedWidget(href, e - s, embedHeadingRequest(parts.alias), partiallyTouches(s, e), projectedNumbers(view.state).instances.get(s), instances));
        } else {
          // LP shows the raw target text (`Note#Head`); the `Note > Head` display
          // form is reading-view behaviour and goes into aria-label like Shale.
          const referenceName = equationReferenceName(destination.fragment);
          const formulas = referenceName !== undefined ? projectedNumbers(view.state).equations : undefined;
          const local = formulas && equationOccurrenceBefore(formulas, 'eq-' + referenceName, formulas.from + s);
          const localNumber = !isEmbed && isGlobalContentTarget(href) && alias === null
            ? contentNumberBefore(view.state, destination.fragment.slice(1), s) : undefined;
          const label = alias || (alias === '' && referenceName !== undefined ? referenceName : href);
          const live = !isEmbed && contextOf(view).answerMode === 'preview' && isGlobalContentTarget(href)
            ? answerTargetBefore(model, destination.fragment.slice(1), s) : undefined;
          const hlRole = highlightRoleFor(s, e);
          const widget = live
            ? new WikilinkWidget(href, contentReferenceLabel(live, alias, calloutConfigurationSnapshot().configuration),
                false, undefined, alias, e - s, undefined, undefined, live.focus.from, hlRole)
            : !isEmbed && isImageTarget(href)
            ? new ImageReferenceWidget(href, alias, e - s, source.model, source.from + s, hlRole)
            : new WikilinkWidget(href, label, isEmbed, defaultDisplay !== label ? defaultDisplay : undefined, alias, e - s, referenceName !== undefined ? contextOf(view).sourcePath : undefined, local, undefined, hlRole, localNumber);
          pushReplace(s, e, Decoration.replace({ widget }));
        }
      }

      // Markdown images ![alt](url) — URL may contain spaces (real-world vaults)
      const imgRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
      const imageSpans: { from: number; to: number }[] = [];
      while ((m = imgRe.exec(text))) {
        const s = line.from + m.index;
        const parsed = markdownImageAt(model, s);
        const e = parsed?.to ?? s + m[0].length;
        if (e > line.to) continue;
        // Reuse parser-owned bounds; a data URL can contain balanced rgb(...).
        // The old match remains a fallback for Vault filenames containing spaces.
        imgRe.lastIndex = e - line.from;
        imageSpans.push({ from: m.index, to: e - line.from });
        if (inCode(s, e)) continue;
        const source = sourceOf(view.state), image = numbered(view.state, imageAt(source.model, source.from + s));
        const alt = parsed?.alt ?? m[1];
        const url = parsed?.target ?? m[2].replace(/\s+"[^"]*"$/, '').trim();
        if (isHtmlTarget(url)) {
          const widget = htmlWidget(url, s, e);
          if (widget) { hasRenderedImage = true; visualReplace(s, e, widget); }
          continue;
        }
        const parameters = image?.parameters ?? parseImageParameters(url, alt);
        const webLoadable = /^(https?|data|blob|file):/i.test(parameters.target);
        const src = webLoadable ? parameters.target : attachmentUrl(parameters.target, view);
        hasRenderedImage = true;
        visualReplace(s, e, new ImageWidget(src, alt, parameters.width, parameters.height, readonly, url, image, partiallyTouches(s, e) ? e - s : 0));
      }

      // Reference-style images share the same per-instance alt properties; their
      // destination definition is never rewritten by a resize.
      const referenceOffset = sourceOf(view.state).from;
      while (nextReferenceImage < referenceImages.length && referenceImages[nextReferenceImage].from < referenceOffset + line.from) nextReferenceImage++;
      for (let ri = nextReferenceImage; ri < referenceImages.length && referenceImages[ri].from < referenceOffset + line.to; ri++) {
        const image = numbered(view.state, referenceImages[ri]), from = image.from - referenceOffset, to = image.to - referenceOffset;
        if (to > line.to || inCode(from, to)) continue;
        if (isHtmlTarget(image.target)) {
          const widget = htmlWidget(image.target, from, to);
          if (widget) {
            hasRenderedImage = true; imageSpans.push({ from: from - line.from, to: to - line.from });
            visualReplace(from, to, widget);
          }
          continue;
        }
        const parameters = image.parameters;
        const src = /^(https?|data|blob|file):/i.test(parameters.target) ? parameters.target : attachmentUrl(parameters.target, view);
        hasRenderedImage = true; imageSpans.push({ from: from - line.from, to: to - line.from });
        visualReplace(from, to, new ImageWidget(src, image.rawAlias ?? '', parameters.width,
          parameters.height, readonly, image.target, image, partiallyTouches(from, to) ? to - from : 0));
      }
      imageSpans.sort((a, b) => a.from - b.from);

      let withoutImages = text;
      const rowSpans = [...imageSpans, ...view.state.field(documentMetadata).blockIds.filter(id => id.from >= line.from && id.to <= line.to)
        .map(id => ({ from: id.from - line.from, to: id.to - line.from }))].sort((a, b) => a.from - b.from);
      for (let i = rowSpans.length - 1; i >= 0; i--) {
        const span = rowSpans[i];
        withoutImages = withoutImages.slice(0, span.from) + withoutImages.slice(span.to);
      }
      const imageOnly = withoutImages.replace(/^(?: {0,3}> ?)*/, '')
        .replace(/!\[\[[^\]]+\]\]/g, '').trim() === '';
      if (imageOnly && hasRenderedImage) all.push(Decoration.line({
        class: lineActive(line.from) ? 'cm-embed-source-row' : 'cm-image-row',
      }).range(line.from));

      // Markdown escapes `\.` `\*` … — conceal the backslash like Shale LP
      // (e.g. Trilium/turndown exports escape `2\.` to avoid list parsing).
      // MUST run LAST: pushReplace's overlap guard would otherwise block math/
      // link widgets whose range contains an escape (e.g. `\,` inside $$…$$).
      {
        const active = lineActive(line.from);
        const escRe = /\\([!"#$%&'()*+,\-./:;<=>?@[\]^_`{|}~])/g;
        let em: RegExpExecArray | null;
        while ((em = escRe.exec(text))) {
          const s = line.from + em.index;
          if (inCode(s, s + 2)) continue;
          if (active) all.push(sourceSyntax('escape').range(s, s + 1));
          else pushReplace(s, s + 1, hidden);
        }
      }

      // Emit seamless boxed highlight decorations after all hidden marks & widgets on this line are known.
      for (const h of lineHighlights) {
        let visFrom = h.from, visTo = h.to;
        for (let moved = true; moved && visFrom < visTo; ) {
          moved = false;
          for (const r of replaced) {
            if (r.hidden && r.from <= visFrom && r.to > visFrom) { visFrom = r.to; moved = true; }
            if (r.hidden && r.from < visTo && r.to >= visTo) { visTo = r.from; moved = true; }
          }
        }
        if (visFrom >= visTo) continue;
        const widgets = [
          ...replaced.filter(r => !r.hidden && r.from >= visFrom && r.to <= visTo),
          ...links.filter(link => link.kind !== 'wiki' && !touches(link.from, link.to) && link.from >= visFrom && link.to <= visTo),
        ];
        const splits = new Set<number>([visFrom, visTo]);
        for (const w of widgets) {
          if (w.from > visFrom && w.from < visTo) splits.add(w.from);
          if (w.to > visFrom && w.to < visTo) splits.add(w.to);
        }
        const sorted = [...splits].sort((a, b) => a - b);
        const widgetCovers = (from: number, to: number) =>
          widgets.some(w => w.from <= from && w.to >= to);
        const last = sorted.length - 1;
        const startWidget = widgetCovers(sorted[0], sorted[1]);
        const endWidget = widgetCovers(sorted[last - 1], sorted[last]);
        const segFrom = startWidget ? visFrom : h.from;
        const segTo = endWidget ? visTo : h.to;
        if (last === 1) {
          if (!startWidget && !endWidget)
            all.push(Decoration.mark({ tagName: 'mark', class: 'cm-highlight cm-highlight-start cm-highlight-end' }).range(segFrom, segTo));
        } else {
          if (!startWidget)
            all.push(Decoration.mark({ tagName: 'mark', class: 'cm-highlight cm-highlight-start' }).range(segFrom, sorted[1]));
          for (let i = 1; i < last - 1; i++) {
            if (!widgetCovers(sorted[i], sorted[i + 1]))
              all.push(Decoration.mark({ tagName: 'mark', class: 'cm-highlight' }).range(sorted[i], sorted[i + 1]));
          }
          if (!endWidget)
            all.push(Decoration.mark({ tagName: 'mark', class: 'cm-highlight cm-highlight-end' }).range(sorted[last - 1], segTo));
        }
      }
    }
  }

  return Decoration.set(all, true);
}

/* ---------------- frontmatter (block widget; needs a StateField) ---------------- */

function buildFrontmatter(state: EditorState): DecorationSet {
  if (!state.field(livePreviewState, false)) return Decoration.none;
  const text = state.doc.toString();
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/);
  if (!fm) return Decoration.none;
  const end = fm[0].length;
  const blockEnd = text[end - 1] === '\n' ? end - 1 : end;
  if (sourceIsOpen(state, { from: 0, to: blockEnd })) return Decoration.none;
  // Always show the interactive Properties editor (like Shale); editing happens
  // in the widget, so the caret no longer reveals raw YAML in Live mode.
  const ro = state.field(livePreviewReadonly, false) ?? false;
  return Decoration.set([
    Decoration.replace({ widget: new FrontmatterWidget(fm[1], ro, state.facet(renderContext).propertyTypes()), block: true }).range(0, blockEnd),
  ]);
}

/* ---------------- inline title (note filename, Shale-style) ---------------- */

export const setNoteTitle = StateEffect.define<string>();

export const noteTitleField = StateField.define<string>({
  create: () => '',
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setNoteTitle)) return e.value;
    return value;
  },
});

function inlineTitleText(state: EditorState): string {
  if (!state.field(livePreviewState, false) && !state.facet(renderContext).renameTitle) return '';
  const title = state.field(noteTitleField, false) ?? '';
  if (!title) return '';
  if (state.facet(renderContext).renameTitle) return title;
  // Skip when the note already opens with an H1 equal to the title — the Trilium
  // export repeats the title as a heading, and Shale would otherwise show it twice.
  const head = state.doc.sliceString(0, Math.min(state.doc.length, 2000));
  const noFm = head.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, '');
  const firstLine = noFm.split(/\r?\n/).find((l) => l.trim() !== '');
  const h1 = firstLine?.match(/^#\s+(.+?)\s*$/);
  return h1 && h1[1].trim().toLowerCase() === title.trim().toLowerCase() ? '' : title;
}

// A block decoration at source position 0 is inside any first-block wrapper,
// regardless of its side. The filename belongs to the scroll area, not the source.
export const inlineTitle = ViewPlugin.fromClass(class {
  readonly row: HTMLDivElement;
  readonly title: HTMLDivElement;
  pending = false;
  disposed = false;
  constructor(readonly view: EditorView) {
    const doc = view.dom.ownerDocument;
    this.row = doc.createElement('div');
    this.row.className = 'cm-note-title-row';
    this.title = this.row.appendChild(doc.createElement('div'));
    this.title.className = 'cm-inline-title';
    this.title.setAttribute('aria-label', '笔记标题');
    this.title.setAttribute('aria-multiline', 'false');
    this.title.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Enter') { event.preventDefault(); this.title.blur(); }
      if (event.key === 'Escape') {
        event.preventDefault();
        this.title.textContent = inlineTitleText(this.view.state);
        this.title.blur(); this.view.focus();
      }
    });
    this.title.addEventListener('blur', () => { void this.commit(); });
    this.title.addEventListener('paste', event => event.stopPropagation());
    this.title.addEventListener('drop', event => { event.preventDefault(); event.stopPropagation(); });
    this.sync();
  }
  update(update: ViewUpdate) {
    if (update.docChanged || update.startState.facet(renderContext) !== update.state.facet(renderContext) || update.transactions.some(tr =>
      tr.effects.some(e => e.is(setNoteTitle) || e.is(setLivePreviewEnabled)))) this.sync();
  }
  sync() {
    const title = inlineTitleText(this.view.state);
    const context = this.view.state.facet(renderContext);
    const editable = !!context.renameTitle && !context.sourceFragment && !context.embedTrail?.length && !this.pending;
    this.title.contentEditable = editable ? 'plaintext-only' : 'false';
    if (editable) this.title.setAttribute('role', 'textbox'); else this.title.removeAttribute('role');
    if (this.title.ownerDocument.activeElement === this.title) return;
    if (this.title.textContent === title && !!this.row.parentNode === !!title) return;
    this.title.textContent = title;
    if (title) {
      if (!this.row.parentNode) this.view.scrollDOM.prepend(this.row);
    } else {
      this.row.remove();
    }
    this.view.scrollDOM.classList.toggle('cm-has-inline-title', !!title);
    this.view.requestMeasure();
  }
  async commit() {
    const rename = this.view.state.facet(renderContext).renameTitle;
    const title = this.title.textContent ?? '';
    if (!rename || this.pending || title === inlineTitleText(this.view.state)) return;
    this.pending = true;
    this.title.contentEditable = 'false';
    this.title.setAttribute('aria-busy', 'true');
    try { await rename(title); }
    catch (error) { if (!this.disposed) this.view.state.facet(renderContext).reportError?.(String(error)); }
    finally {
      this.pending = false;
      if (!this.disposed) { this.title.removeAttribute('aria-busy'); this.sync(); }
    }
  }
  destroy() {
    this.disposed = true;
    this.row.remove();
    this.view.scrollDOM.classList.remove('cm-has-inline-title');
  }
});

export const frontmatterField = StateField.define<DecorationSet>({
  create: (state) => buildFrontmatter(state),
  update(value, tr) {
    if (decorationInputsChanged(tr, false)) {
      return buildFrontmatter(tr.state);
    }
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

/* ---------------- tables (block widgets; need a StateField) ---------------- */

function buildTables(state: EditorState): DecorationSet {
  if (!state.field(livePreviewState, false)) return Decoration.none;
  const tables = state.field(blockModel).tables.filter((table) => !sourceIsOpen(state, table) && !blockEffectOwns(state, table));
  if (!tables.length) return Decoration.none;
  const ro = state.field(livePreviewReadonly, false) ?? false;
  const source = sourceOf(state), model = source.model;
  const equations = projectedNumbers(state).equations;
  // Source version alone changes on every keystroke. Cells depend on prior
  // definitions and reference presentation, not unrelated paragraph edits.
  const referenceKey = tables.some(t => t.key.includes('[[')) ? JSON.stringify(
    [equations.equations.map(e => [e.id, e.number, e.ambiguous, e.tex]), equations.occurrences.map(o => [o.id, o.number, o.embed]),
      [...projectedNumbers(state).references], imageEmbeds(model).map(image => [image.target, numbered(state, image).number, image.alias])]) : '';
  // Like Shale, tables are ALWAYS shown as the interactive widget (never as raw
  // pipes) — editing happens in-cell, so the selection no longer reveals raw.
  const ranges: Range<Decoration>[] = tables.map((t) => {
    const academic = numbered(state, academicBlocks(model).find(block => block.kind === 'table' && block.from === t.from + source.from));
    const target = contentTargets(model).targets.find(target => target.kind === 'table' && target.focus.from === t.from + source.from);
    // An exact table transclusion retains the source ID for numbering but has
    // no editable lines after the table. Fold its separator and anchor together.
    const compact = ro && !!state.facet(renderContext).embedTrail?.length && target &&
      target.from === source.from && target.to === source.from + state.doc.length;
    const range = { from: academic?.captionRange ? academic.captionRange.from - source.from : t.from,
      to: compact ? state.doc.length : t.to };
    return sourceBlockReplacement(state, range, new TableWidget(
      t,
      ro,
      JSON.stringify([t.key.includes('[[') ? referenceKey : '', mathDefinitionContext(model, t.to + source.from)]),
      JSON.stringify([academic?.number, academic?.caption, target?.id]),
    ), { sourceNavigation: false, tableFrom: t.from });
  });
  return Decoration.set(ranges, true);
}

export const tableField = StateField.define<DecorationSet>({
  create: (state) => buildTables(state),
  update(value, tr) {
    if (decorationInputsChanged(tr, false)) {
      return buildTables(tr.state);
    }
    return value.map(tr.changes);
  },
  provide: (field) => [EditorView.decorations.from(field), Prec.highest(keymap.of([{ key: 'Enter', run: enterAfterTable }]))],
});

/* ---------------- raw HTML blocks (block widgets; need a StateField) ---------------- */

function buildHtmlBlocks(state: EditorState): DecorationSet {
  if (!state.field(livePreviewState, false)) return Decoration.none;
  const blocks = scanHtmlBlocks(state);
  if (!blocks.length) return Decoration.none;
  const ro = state.field(livePreviewReadonly, false) ?? false;
  const revealRanges = selectionForReveal(state).ranges;
  const ranges: Range<Decoration>[] = [];
  for (const b of blocks) {
    if (blockEffectOwns(state, b)) continue;
    const touched = !forceRendered(state, b) &&
      selectionPartiallyTouches(b, revealRanges, ro);
    const depth = sourceLinePrefix(state.doc.lineAt(b.from).text).split('>').length - 1;
    const html = state.doc.sliceString(b.from, b.to).split('\n').map(line => stripQuotePrefix(line, depth)).join('\n');
    const source = sourceOf(state), content = htmlContents(source.model).find(entry => entry.from === source.from + b.from);
    ranges.push(graphicPresentation(state, b, new HtmlBlockWidget(html, b, true, content ? htmlCaption(numbered(state, content)) : ''), touched || sourceIsOpen(state, b)));
  }
  return Decoration.set(ranges, true);
}

export const htmlBlockField = StateField.define<DecorationSet>({
  create: (state) => buildHtmlBlocks(state),
  update(value, tr) {
    if (decorationInputsChanged(tr)) {
      return buildHtmlBlocks(tr.state);
    }
    return value.map(tr.changes);
  },
  provide: (f) => EditorView.decorations.from(f),
});

export const livePreviewPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    private embeds: EmbedSections;
    destroy() { this.embeds.destroy(); }
    constructor(view: EditorView) {
      this.embeds = new EmbedSections(view);
      this.decorations = view.state.field(livePreviewState) ? buildDecorations(view) : Decoration.none;
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.embeds.sync();
      if (u.geometryChanged) { scheduleMathMeasure(u.view); scheduleTableCaptionMeasure(u.view); }
      if (!u.state.field(livePreviewState)) {
        this.decorations = Decoration.none;
        return;
      }
      const ended = u.startState.field(compositionSelection).active && !u.state.field(compositionSelection).active;
      if (u.viewportChanged || ended ||
        u.transactions.some((tr) => decorationInputsChanged(tr) ||
          tr.effects.some(effect => effect.is(toggleCalloutFold) || effect.is(requestHtmlRender))) ||
        foldedRanges(u.startState) !== foldedRanges(u.state)) {
        this.decorations = buildDecorations(u.view, this.decorations, u.changes);
      }
    }
    docViewUpdate(view: EditorView) { scheduleMathMeasure(view); scheduleTableCaptionMeasure(view); }
  },
  { decorations: (v) => v.decorations, provide: () => [sections, diagramLines, EditorState.transactionFilter.of(tr => {
    const state = tr.startState;
    if (tr.docChanged || !tr.selection || !tr.isUserEvent('select.pointer') || state.readOnly ||
      !state.field(livePreviewState, false) || state.field(livePreviewReadonly, false) ||
      state.field(compositionSelection).active) return tr;
    const model = state.field(syntaxModel), prior = state.field(compositionSelection).selection.ranges;
    let changed = false;
    const ranges = tr.newSelection.ranges.map(range => {
      if (!range.empty) return range;
      let head = range.head;
      for (const node of model.nodes) {
        if (!EMPHASIS_CLASS[node.name] || selectionTouches(node, prior) || sourceIsOpen(state, node)) continue;
        const close = model.tree.resolveInner(Math.max(node.from, node.to - 1), 1);
        if (close && /^(?:EmphasisMark|CodeMark|StrikethroughMark)$/.test(close.name) && close.from === range.head)
          head = Math.max(head, close.to);
      }
      const line = state.doc.lineAt(range.head);
      for (const match of line.text.matchAll(/==(?![\s=])(.+?)==/g)) {
        const from = line.from + match.index!, to = from + match[0].length;
        if (to - 2 === range.head && !selectionTouches({ from, to }, prior) &&
          !model.literal.some(span => from < span.to && to > span.from)) head = Math.max(head, to);
      }
      if (head === range.head) return range;
      changed = true; return EditorSelection.cursor(head, range.assoc, range.bidiLevel ?? undefined);
    });
    return changed ? [tr, { selection: EditorSelection.create(ranges, tr.newSelection.mainIndex), sequential: true }] : tr;
  })] },
);

export const livePreviewTheme = EditorView.baseTheme({
  '.cm-embed-source-row > :is(.cm-image-wrap, .cm-paged-embed, .media-embed)': { display: 'block', width: 'fit-content' },
  // Heading sizes/weights come from the stylesheet (.cm-s-shale .HyperMD-header-N,
  // §19 tokens). The theme only strips CodeMirror's default heading underline.
  '.cm-h1, .cm-h2, .cm-h3, .cm-h4, .cm-h5, .cm-h6': { textDecoration: 'none' },
  '.cm-h1 span, .cm-h2 span, .cm-h3 span, .cm-h4 span, .cm-h5 span, .cm-h6 span': {
    textDecoration: 'none !important',
  },
  // Filename title is a separate scrolling row, outside source block wrappers.
  '.cm-scroller.cm-has-inline-title': { flexWrap: 'wrap', alignContent: 'flex-start' },
  '.cm-note-title-row': { flex: '0 0 100%', minWidth: '0' },
  '.cm-scroller.cm-has-inline-title > .cm-content': { paddingTop: '0', minHeight: '0' },
  '.cm-inline-title': {
    fontSize: 'var(--h1-size)',
    fontWeight: 'var(--h1-weight)',
    lineHeight: 'var(--line-height-tight)',
    letterSpacing: '-0.015em',
    color: 'var(--text-normal)',
    overflowWrap: 'anywhere',
  },
  '.cm-em': { fontStyle: 'italic' },
  '.cm-strike': { textDecoration: 'line-through' },
  '.cm-code': {
    fontFamily: 'var(--font-mono)',
    background: 'var(--document-surface)',
    borderRadius: '4px',
    padding: '0.5px 4px',
    fontSize: 'var(--font-smaller)',
  },
  '.cm-bullet, .cm-list-number': { color: 'var(--text-faint)' },
  // Links: accent-coloured and underlined like Shale. `inline-block` gives the
  // browser a soft-wrap opportunity after the widget, so text glued to `]]` in the
  // source (e.g. `]]and`) can still wrap onto the next line as it does in Shale.
  '.cm-wikilink, .cm-md-link': {
    color: 'var(--text-accent)',
    cursor: 'pointer',
    textDecoration: 'underline',
    textDecorationThickness: '1px',
    textUnderlineOffset: '2px',
    display: 'inline-block',
    verticalAlign: 'baseline',
  },
  '.cm-wikilink:hover, .cm-md-link:hover': { textDecoration: 'underline' },
  // External-link arrow glyph trailing http(s) links.
  '.cm-external-icon': {
    width: '0.78em',
    height: '0.78em',
    display: 'inline-block',
    verticalAlign: 'baseline',
    margin: '0 1px 0 3px',
    position: 'relative',
    top: '1px',
  },
  '.cm-task-checkbox': { verticalAlign: 'middle', marginRight: '4px', cursor: 'pointer' },
  '.cm-properties': { margin: '4px 0 18px' },
  // Markdown tables — mirror Shale's table CSS variables
  // (https://docs.obsidian.md/Reference/CSS+variables/Editor/Table): 1px border,
  // left-aligned + top-valigned cells, semibold header with a subtle background.
  '.cm-table': { borderCollapse: 'collapse', margin: '0', width: 'auto' },
  '.cm-table th, .cm-table td': {
    border: '1px solid var(--bg-modifier-border)',
    padding: '4px 10px',
    textAlign: 'left',
    verticalAlign: 'top',
    lineHeight: '1.5',
    position: 'relative',
  },
  '.cm-table th': { fontWeight: '600', background: 'var(--bg-secondary)' },
  // Interactive table editor (Shale-style): click-to-edit cells + hover controls.
  '.cm-cell-edit': { outline: 'none', cursor: 'text', minWidth: '1em' },
  '.cm-cell-edit:focus-within': { boxShadow: 'inset 0 0 0 2px var(--interactive-accent)' },
  '.cm-table-addcol, .cm-table-addrow': {
    position: 'absolute',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    color: 'var(--text-faint)',
    background: 'var(--bg-secondary)',
    border: '1px solid var(--bg-modifier-border)',
    borderRadius: '4px',
    opacity: '0',
    fontSize: '14px',
    lineHeight: '1',
    userSelect: 'none',
    transition: 'opacity 0.1s',
  },
  '.cm-table-addrow': { left: '0', bottom: '-16px', height: '14px', width: '100%', padding: '0' },
  '.cm-table-addcol': { right: '-16px', top: 'var(--table-body-top, 0px)', bottom: '0', width: '14px', padding: '0' },
  '.cm-table-wrap:hover :is(.cm-table-addcol, .cm-table-addrow)': { opacity: '1' },
  '.cm-table-addcol:hover, .cm-table-addrow:hover': {
    color: 'var(--text-accent)',
    background: 'var(--bg-modifier-hover)',
    borderColor: 'var(--interactive-accent)',
  },
  // Raw embedded HTML (e.g. CKEditor/Trilium tables) — table metrics match the
  // reading view (4px 10px cells, semibold header) so both modes look alike.
  '.cm-html-block': { margin: '6px 0' },
  '.cm-html-block table': { borderCollapse: 'collapse', margin: '4px 0', width: 'auto' },
  '.cm-html-block th, .cm-html-block td': {
    border: '1px solid var(--bg-modifier-border)',
    padding: '4px 10px',
    textAlign: 'left',
    verticalAlign: 'top',
    lineHeight: '1.5',
  },
  '.cm-html-block th': { fontWeight: '600', background: 'var(--bg-secondary)' },
  '.cm-html-block ul, .cm-html-block ol': { paddingLeft: '1.4em', margin: '2px 0' },
  '.cm-html-block a': { color: 'var(--text-accent)', textDecoration: 'underline', cursor: 'pointer' },
});
