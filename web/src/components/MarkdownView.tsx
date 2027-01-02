import { isAndroid } from '../lib/platform';
import { linkActionItems } from '../lib/linkHotkeys';
import { blockActions } from '../lib/pointerActions';
import { excerptItems, selectedText } from '../lib/splitExcerpt';
import { markCalloutTypeEditing, synchronizeCalloutReferences } from '../lib/calloutReferenceTransactions';
import { calloutReferenceEditing } from '../lib/calloutReferenceEditing';
import { copyContentReference } from '../lib/contentReferenceCommands';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import '../styles/equations.css';
import { codeBlocks, pluginPostProcessing } from '../lib/shale/markdown';
import { mountMarkdownFragment } from './MarkdownFragment';
import { Annotation, Compartment, EditorState, Prec } from '@codemirror/state';
import { EditorView, keymap, type KeyBinding } from '@codemirror/view';
import { agentHeaderDecorations } from '../lib/agentHeaderDecorations';
import { installReader } from '../lib/agentVim';
import { useVimSettings } from '../lib/vimSettings';
import { nativeVimExtensions } from '../lib/nativeVim';
import { vimEditOrigin, vimAllowsInsert } from '../lib/vimState';
import { isMacOS } from '../lib/platform';
import { resolveTarget } from '@shale/markdown-core';
import { editorSelection, selectDocumentBody } from '../lib/editorSelection';
import { editorDebugging } from '../lib/editorDebug';
import { bindMarkdownWheelZoom } from '../lib/markdownWheelZoom';
import { imageMenuItems } from '../lib/imageMenu';
import { insertImageFiles } from '../lib/attachmentImages';
import { bindNoteReading } from '../lib/agentScroll';
import { bindEditorMode } from '../lib/activeEditor';
import { editorPhrases } from '../lib/editorPhrases';
import { bindFragmentNavigation, navigationExtensions, followRenderedLink } from '../lib/fragmentNavigation';
import { linkPreview } from '../lib/linkPreview';
import { footnoteEditor, insertFootnote, editFootnoteTarget } from '../lib/footnoteEditor';
import { autoBracketExtensions } from '../lib/autoBrackets';
import { nativeWritingExtensions } from '../lib/writing/extensions';
import { mathEditingExtensions } from '../lib/writing/latex/editor_extensions/math_tooltip';
import { captureWritingState, restoreWritingState, snippetChangeEffects, writingOperation, snippetGroup, type WritingViewState } from '../lib/writing/editing';
import { formatPaste } from '../lib/writing/format';
import { mathClipboardText } from '../lib/mathClipboard';
import { editorLineNumbers } from '../lib/editorLineNumbers';
import { contentClipboard } from '../lib/contentClipboard';
import { adoptTouchSelection, softKeyboardScroll } from '../lib/touchEditing';
import { copyActionText, excerptId } from '../lib/contextActions';
import { documents } from '../lib/documents';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { search, searchKeymap } from '@codemirror/search';
import { markdown, commonmarkLanguage } from '@codemirror/lang-markdown';
import { json } from '@codemirror/lang-json';
import { foldNodeProp, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { analyzeMarkdown, nativeMarkdownExtensions, nativeEditorMarkdownExtras, changesBetween, type DocumentSession, type DocumentSnapshot, type SourceChange, type MarkdownModel, type EditHistoryState } from '@shale/markdown-core';
import { codeLanguage, shaleHighlightStyle } from '../lib/highlight';
import { shaleKeymap, markdownListKeymap, toggleInline, toggleLineStyle, toggleChecklist, surroundSelection } from '../lib/editorCommands';
import { suggesterPlugin } from '../lib/suggest';
import { syntaxModel, adoptSyntaxModel, documentMetadata, embeddedFormulasField, blockModel, sourceOf } from '../lib/syntaxModel';
import { inlineHtml } from '../lib/inlineHtml';
import { sourceControls } from '../lib/sourceControls';
import { navigationLineGaps, sourceNavigation } from '../lib/sourceNavigation';
import { semanticDecorations } from '../lib/semanticDecorations';
import { listLayout, prefixWidths } from '../lib/listLayout';
import { listFolding } from '../lib/listFolding';
import { blockLayout } from '../lib/blockLayout';
import { blockEffects } from '../lib/blocks/view';
import { renderContext, type FragmentOptions, type RenderContext } from '../lib/renderContext';
import { menuModifiers } from '../lib/configuredMenus/transform';
import { attachMenuContext } from '../lib/configuredMenus/transform';
import type { RenderMenuItem } from '../lib/renderContext';
import { fileManagerMenuItems } from '../lib/revealInFileManager';
import { captureMcpContextTarget, queueMcpContext } from '../lib/review/client';
import { capturePin } from '../lib/agentPins';
import { useStore } from '../lib/store';
import { localFilePath } from '../lib/localFileLinks';
import { livePreviewPlugin, livePreviewState, livePreviewTheme, frontmatterField,
  tableField, htmlBlockField, diagramField, htmlRenderedState, htmlPreviewField,
  calloutFoldState, calloutFoldDeco, mathBlockField, noteTitleField, inlineTitle,
  livePreviewReadonly, setLivePreviewReadonly, setLivePreviewEnabled, setNoteTitle } from '../lib/livePreview';

export type MarkdownMode = 'live' | 'reading' | 'source';
// Command uses the native keymap; retain physical Control aliases for existing editors.
const physicalKeymap = (bindings: readonly KeyBinding[]) => bindings.flatMap(({ key, mac: _mac, win: _win, linux: _linux, ...binding }) =>
  key ? [{ ...binding, key: key.replace(/\bMod-/g, 'Ctrl-') }] : []);

export interface MarkdownViewProps {
  snapshot: DocumentSnapshot;
  documentSession?: DocumentSession;
  analysis?: MarkdownModel;
  mode: MarkdownMode;
  context: RenderContext;
  onChange?: (changes: SourceChange[], baseVersion: number, origin: string, model: MarkdownModel, history?: EditHistoryState) => DocumentSnapshot;
  onUndo?: () => DocumentSnapshot;
  onRedo?: () => DocumentSnapshot;
  onSave?: () => void;
  onPasteImages?: (files: readonly File[], view: EditorView) => Promise<void>;
  onModeChange?: (mode: MarkdownMode) => void;
  onSearch?: () => void;
  onReady?: (view: EditorView | null) => void;
  autoFocus?: boolean;
  showTitle?: boolean;
  title?: string;
  layout?: 'page' | 'embedded';
  extensions?: import('@codemirror/state').Extension;
  footer?: ReactNode;
}
const externalUpdate = Annotation.define<boolean>();
const readonlyExt = (reading: boolean) => reading
  ? [EditorView.editable.of(false), EditorState.readOnly.of(true), EditorView.contentAttributes.of({ tabindex: '-1' })] : [];
const titleOf = (path: string) => (path.split('/').pop() ?? path).replace(/\.(md|markdown|board)$/i, '');

export default function MarkdownView(props: MarkdownViewProps) {
  const { snapshot, mode, context, showTitle = true, layout = 'page' } = props;
  const latest = useRef(props);
  latest.current = props;
  const mountFragment = useCallback((host: HTMLElement, source: string, options: FragmentOptions) =>
    mountMarkdownFragment(host, source, { ...options, context: { ...(options.context ?? latest.current.context), answerMode: undefined,
      agentHtmlPreview: options.answerPreview === true } }), []);
  const scopedContext = useMemo<RenderContext>(() => ({ ...context,
    mountFragment,
  }), [context, mountFragment]);
  const instanceId = useId();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [footerHost, setFooterHost] = useState<HTMLElement | null>(null);
  const version = useRef(snapshot.version);
  const readonlyComp = useRef(new Compartment()).current;
  const contextComp = useRef(new Compartment()).current;
  const extraComp = useRef(new Compartment()).current;
  const openContextMenu = context.openMenu;
  const setLeftPanel = (_panel: string) => props.onSearch?.();
  const clipboard = useMemo(() => contentClipboard({
    pasteImages: (files, current) => latest.current.onPasteImages?.(files, current) ?? insertImageFiles(current, files, true),
    source: () => {
      const current = view.current;
      const source = current ? sourceOf(current.state) : { model: latest.current.analysis ?? analyzeMarkdown(latest.current.snapshot.text), from: 0 };
      return { model: source.model, offset: source.from };
    },
    writable: () => latest.current.mode !== 'reading' && !latest.current.snapshot.locked && !latest.current.documentSession?.snapshot.locked,
    format: (text, current, html, range) => {
      const selection = range ?? current.state.selection.main;
      const model = current.state.field(syntaxModel);
      const literal = [...model.literal, ...model.htmlBlocks, ...model.html, ...(model.frontmatter ? [model.frontmatter] : [])];
      if (literal.some(range => selection.from >= range.from && selection.to <= range.to)) return text;
      const line = current.state.doc.lineAt(selection.from);
      const before = current.state.sliceDoc(line.from, selection.from);
      return formatPaste(mathClipboardText(text, html), latest.current.context.sourcePath, line.text, current.state.sliceDoc(selection.from, selection.to), before);
    },
    reportError: error => latest.current.context.reportError?.(String(error)),
  }), []);

  const sync = (next: DocumentSnapshot) => {
    const v = view.current;
    if (!v || version.current === next.version) return;
    version.current = next.version;
    const before = v.state.doc.toString();
    if (before === next.text) return;
    const model = latest.current.analysis;
    const restored=next.historyState?.owner===instanceId?restoreWritingState(next.historyState.value as WritingViewState):undefined;
    const changes=changesBetween(before,next.text);
    v.dispatch({ changes, ...restored,
      effects: [...(model?.text === next.text ? [adoptSyntaxModel.of(model)] : []),...(restored?.effects??snippetChangeEffects(v.state,changes))], annotations: externalUpdate.of(true) });
  };
  // A touch long-press on an unfocused editor opens the menu without the soft
  // keyboard; menu actions then keep it closed instead of focusing the editor.
  const touchPress = useRef<{ focused: boolean } | null>(null);
  const menuFocus = useRef(true);
  const insert = (text: string, caretOffset = text.length) => {
    const v = view.current;
    if (!v) return;
    const { from, to } = v.state.selection.main;
    v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + caretOffset }, scrollIntoView: true });
    if (menuFocus.current) v.focus();
  };
  const copy = async () => {
    const v = view.current;
    if (v) await clipboard.copy(v, false, { focus: menuFocus.current, menu: true });
  };
  const cut = async () => {
    const v = view.current;
    if (v) await clipboard.copy(v, true, { focus: menuFocus.current, menu: true });
  };
  const paste = async () => {
    const v = view.current;
    if (v) await clipboard.paste(v, { focus: menuFocus.current, menu: true });
  };
  const selectAll = () => {
    const v = view.current;
    if (v) selectDocumentBody(v);
  };

  const onContextMenu = (e: React.MouseEvent) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    const v = view.current;
    const sel = v ? selectedText(v) : '';
    const excerpt = v ? excerptItems(v.dom, sel) : [];
    function localMenu(target?: string): RenderMenuItem[] {
      const local = target && localFilePath(target, context.agentPageId);
      if (!local || !context.openLocalFile || !context.importLocalFile) return [];
      return [
        { id: 'link:open-local', label: '打开本地文件', icon: 'external-link', onClick: () => void context.openLocalFile!(local) },
        { id: 'link:import-local', label: '复制到当前笔记库', icon: 'download', onClick: () => void context.importLocalFile!(local)
          .catch(error => context.reportError?.(String(error))) },
      ];
    }
    const image = (e.target as Element).closest<HTMLElement>('.cm-image-wrap');
    if (v && image) {
      const items = [...localMenu(image.dataset.localTarget), ...(imageMenuItems(v, image) ?? [])];
      if (items.length) {
        e.stopPropagation();
        v.state.facet(renderContext).openMenu({ x: e.clientX, y: e.clientY, items, context: { kind: 'image', selection: { text: sel }, source: mode === 'reading' ? 'reading' : 'editor',
          activePath: context.sourcePath, paths: [context.sourcePath], modifiers: menuModifiers(e.nativeEvent) } });
        return;
      }
    }
    const tag = (e.target as Element).closest<HTMLElement>('[data-native-tag]');
    if (tag && context.tagMenu) {
      e.stopPropagation();
      context.tagMenu(tag.dataset.nativeTag!, e.nativeEvent, mode === 'reading' ? 'reading' : tag.closest('.cm-props') ? 'property' : 'editor');
      return;
    }
    const pointerType = (e.nativeEvent as Partial<PointerEvent>).pointerType;
    const touch = pointerType === 'touch' || (!pointerType && !!touchPress.current);
    menuFocus.current = !touch || !!touchPress.current?.focused;
    if (v && touch) {
      adoptTouchSelection(v, e.clientX, e.clientY);
      // The long-press itself focused the editor; the menu must not hand that
      // focus back on close, which would raise the keyboard.
      if (!menuFocus.current && v.hasFocus) v.contentDOM.blur();
    }
    const captured = v?.state;
    const menuSession = documents.get(context.sourcePath);
    const selection = captured?.selection.main;
    const mcpTarget = captureMcpContextTarget(v, context.sourcePath);
    const pin = v && window.shaleDesktop?.agent && capturePin(v, mcpTarget);
    const messageViewId = v?.dom.closest<HTMLElement>('.agent-md')?.closest<HTMLElement>('[data-agent-view]')?.dataset.agentView;
    const viewId = messageViewId ?? context.navigationId;
    const selectionAnchor = (() => {
      const domSel = document.getSelection();
      if (domSel && domSel.rangeCount > 0 && !domSel.isCollapsed) {
        const rect = domSel.getRangeAt(0).getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
        }
      }
      if (v && selection && !selection.empty) {
        const from = v.coordsAtPos(selection.from);
        const to = v.coordsAtPos(selection.to);
        if (from && to) {
          const left = Math.min(from.left, to.left);
          const top = Math.min(from.top, to.top);
          const right = Math.max(from.right, to.right);
          const bottom = Math.max(from.bottom, to.bottom);
          return { x: left, y: top, width: right - left, height: bottom - top };
        }
      }
      return { x: e.clientX, y: e.clientY };
    })();
    const ask: RenderMenuItem[] = pin?.selection && pin.text.trim() && viewId && pin.path === context.sourcePath ? [
      {
        id: 'editor:ask-agent-floating', label: '在浮窗中问 Agent', icon: 'sparkles',
        onClick: () => {
          const folder = pin.agentId ? pin.path.split('/').slice(0, -1).join('/') : undefined;
          void useStore.getState().openFloatingAgent({ dir: folder, pin, anchor: selectionAnchor })
            .catch(error => context.reportError?.(String(error)));
        },
      },
      {
        id: 'editor:ask-agent', label: '问 Agent', icon: 'sparkles',
        onClick: () => {
          const folder = pin.agentId ? pin.path.split('/').slice(0, -1).join('/') : undefined;
          void useStore.getState().newNote(folder, viewId, { ask: pin }).catch(error => context.reportError?.(String(error)));
        },
      },
    ] : [];
    const linkElement = (e.target as Element).closest<HTMLElement>('[data-menu-link], a[href]');
    const link = linkElement?.dataset.menuLink ?? linkElement?.getAttribute('href') ?? undefined;
    const block = !link ? blockActions(e.target as Element) : undefined;
    const menuContext = { kind: link ? 'link' : block?.kind ?? 'editor', source: mode === 'reading' ? 'reading' : 'editor',
      paths: [context.sourcePath], fileTypes: [context.sourcePath.split('.').at(-1) ?? ''],
      // Generated covers/titles are local view sessions, not registry notes.
      // Their captured view guard below owns selection safety; asking the
      // registry to validate a nonexistent note would reject every menu action.
      activePath: context.sourcePath, messageViewId,
      documentVersion: messageViewId ? documents.get(context.sourcePath)?.snapshot.version
        : documents.get(context.sourcePath) ? latest.current.snapshot.version : undefined,
      selection: captured?.readOnly ? { text: sel } : selection && { from: selection.from, to: selection.to,
        // Validate the literal captured selection. The excerpt may also include
        // Markdown markers outside the range (for example a heading prefix).
        text: captured!.selection.ranges.filter(r => !r.empty).map(r => captured!.sliceDoc(r.from, r.to)).join('\n') },
      link,
      modifiers: menuModifiers(e.nativeEvent) };
    const protect = (items: RenderMenuItem[]): RenderMenuItem[] => items.map(item => ({ ...item,
      submenu: item.submenu && protect(item.submenu),
      onClick: item.onClick && (() => {
        if (captured?.readOnly && menuSession && documents.get(context.sourcePath) === menuSession) {
          // Keep the text the user actually selected even if menu focus
          // collapsed the DOM range or the answer grew in the meantime.
          if (item.id === 'editor:copy' && sel) return copyActionText(sel);
          if (item.id === excerptId || item.id === 'editor:ask-agent' || item.id === 'editor:ask-agent-floating')
            return item.onClick?.();
        }
        const fixedTarget = item.id === 'file:show-in-folder' || item.id?.startsWith('link:');
        // Fixed targets survive preview effects; edit actions retain their document and selection.
        const current = view.current?.state;
        if (fixedTarget ? !current || latest.current.context.sourcePath !== context.sourcePath
          : captured && (!current || current.doc !== captured.doc || !current.selection.eq(captured.selection))) {
          context.reportError?.('文档或选区已改变，请重新打开菜单'); return;
        }
        item.onClick?.();
      }),
    }));
    const showMenu = (menu: { x: number; y: number; items: RenderMenuItem[] }) => openContextMenu({ ...menu,
      context: menuContext, items: attachMenuContext(protect(menu.items), menuContext) });
    const localItems = localMenu(link);
    const linkItems: RenderMenuItem[] = link && v ? [
      ...(linkElement?.dataset.footnote ? [{ id: 'link:edit-footnote', label: '编辑脚注', onClick: () => editFootnoteTarget(v, link) }] : []),
      ...localItems,
      ...linkActionItems(linkElement, link, intent => followRenderedLink(v, link, intent)),
    ] : [];
    const destination = link ? resolveTarget(link, context.sourcePath, context.files()) : null;
    const location = link ? destination?.status === 'resolved' ? { path: destination.path, folder: false } : null
      : context.fileManagerTarget ?? { path: context.sourcePath, folder: false };
    const locationItems = location ? fileManagerMenuItems(location.path, location.folder, message => context.reportError?.(message)) : [];
    const mcpItem: RenderMenuItem = {
      id: 'editor:add-mcp-context',
      label: mcpTarget.selections.length ? '添加选中内容到 MCP 上下文' : '添加当前页面到 MCP 上下文',
      icon: 'cpu',
      onClick: () => { void queueMcpContext(mcpTarget); },
    };
    if (latest.current.mode === 'reading') {
      showMenu({ x: e.clientX, y: e.clientY, items: [
        ...linkItems, ...block?.items ?? [],
        ...excerpt, ...ask,
        ...sel ? [{ id: 'editor:copy', label: "复制", onClick: copy }] : [], { id: 'editor:select-all', label: "全选", onClick: selectAll },
        { label: '', separator: true },
        mcpItem,
        ...locationItems,
      ] });
      return;
    }
    showMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        ...linkItems, ...block?.items ?? [],
        ...excerpt, ...ask,
        ...sel ? [{ id: 'content-reference:range', label: '复制选中文字的范围引用',
          onClick: () => { if (v) void copyContentReference(v, v.state.selection.main, false, 'range'); } }] : [],
        {
          id: 'editor:format', label: "格式", icon: 'pencil', submenu: [
            { id: 'editor:format:bold', label: "粗体", onClick: () => { if (v) toggleInline(v, '**'); } },
            { id: 'editor:format:italic', label: "斜体", onClick: () => { if (v) toggleInline(v, '*'); } },
            { id: 'editor:format:strike', label: "删除线", onClick: () => { if (v) toggleInline(v, '~~'); } },
            { id: 'editor:format:highlight', label: "高亮", onClick: () => { if (v) toggleInline(v, '=='); } },
            { id: 'editor:format:code', label: "行内代码", onClick: () => { if (v) toggleInline(v, '`'); } },
          ],
        },
        {
          id: 'editor:paragraph', label: "段落", icon: 'file-text', submenu: [
            { id: 'editor:heading:1', label: "标题 1", onClick: () => { if (v) toggleLineStyle(v, 1); } },
            { id: 'editor:heading:2', label: "标题 2", onClick: () => { if (v) toggleLineStyle(v, 2); } },
            { id: 'editor:heading:3', label: "标题 3", onClick: () => { if (v) toggleLineStyle(v, 3); } },
            { id: 'editor:body-heading', label: '正文内小标题', onClick: () => { if (v) toggleLineStyle(v, 7); } },
            { id: 'editor:list:bullet', label: "无序列表", onClick: () => { if (v) toggleLineStyle(v, 'bullet'); } },
            { id: 'editor:list:ordered', label: "有序列表", onClick: () => { if (v) toggleLineStyle(v, 'ordered'); } },
            { id: 'editor:list:task', label: "切换任务复选框", onClick: () => { if (v) toggleChecklist(v); } },
            { id: 'editor:quote', label: "引用", onClick: () => { if (v) toggleLineStyle(v, 'quote'); } },
            { id: 'editor:code-block', label: "代码块", onClick: () => { if (v) surroundSelection(v, '```\n', '\n```'); } },
          ],
        },
        {
          id: 'editor:insert', label: "插入", icon: 'plus', submenu: [
            { id: 'editor:insert:wiki', label: "内部链接", onClick: () => insert('[[]]', 2) },
            { id: 'editor:insert:link', label: "外部链接", onClick: () => { if (v) surroundSelection(v, '[', '](url)'); } },
            { id: 'editor:insert:embed', label: "嵌入文件", onClick: () => insert('![[]]', 3) },
            { id: 'editor:insert:callout', label: "标注", onClick: () => insert('> [!note] Title\n> ', 18) },
            { id: 'editor:insert:footnote', label: '脚注', onClick: () => { if (v) insertFootnote(v); } },
            { id: 'editor:insert:table', label: "表格", onClick: () => insert('\n| Column 1 | Column 2 |\n| --- | --- |\n|  |  |\n') },
            { id: 'editor:insert:rule', label: "水平分割线", onClick: () => insert('\n---\n') },
            { id: 'editor:insert:tag', label: "标签", onClick: () => insert('#') },
          ],
        },
        { label: '', separator: true },
        ...sel ? [{ id: 'editor:cut', label: "剪切", onClick: cut },
        { id: 'editor:copy', label: "复制", onClick: copy }] : [],
        { id: 'editor:paste', label: "粘贴", onClick: () => paste() },
        { id: 'editor:select-all', label: "全选", onClick: selectAll },
        { label: '', separator: true },
        mcpItem,
        ...locationItems,
        ...(sel
          ? [
              { label: '', separator: true },
              { label: `搜索 “${sel.slice(0, 24)}”`, icon: 'search', onClick: () => setLeftPanel('search') },
            ]
          : []),
      ],
    });
  };


  useEffect(() => {
    if (!host.current) return;
    const p = latest.current;
    version.current = p.snapshot.version;
    const isMd = /\.(md|markdown|board)$/i.test(p.snapshot.id) || layout === 'embedded';
    const fm = p.snapshot.text.match(/^---\n[\s\S]*?\n---[ \t]*\n?/);
    const initPos = Math.min(fm?.[0].length ?? 0, p.snapshot.text.length);
    const historyAction = (redo: boolean) => {
      if (view.current?.state.readOnly) return false;
      const next = redo ? latest.current.onRedo?.() : latest.current.onUndo?.();
      if (!next) return false;
      sync(next);
      const sourceSession=latest.current.documentSession;
      if(sourceSession){markCalloutTypeEditing(sourceSession,false);queueMicrotask(()=>{void synchronizeCalloutReferences(sourceSession, documents).catch(error=>latest.current.context.reportError?.(String(error)));});}
      return true;
    };
    const state = EditorState.create({
      doc: p.snapshot.text,
      selection: { anchor: initPos },
      extensions: [
        Prec.highest(keymap.of([{ key: 'Mod-a', run: selectDocumentBody },
          { key: 'Ctrl-a', run: view => isMacOS() && !vimAllowsInsert(view) ? false : selectDocumentBody(view) }])),
        nativeVimExtensions({ undo: () => historyAction(false), redo: () => historyAction(true), save: () => latest.current.onSave?.() }),
        indentUnit.of('    '), EditorState.tabSize.of(4), editorPhrases, navigationExtensions, linkPreview, footnoteEditor, autoBracketExtensions,
        calloutReferenceEditing(() => latest.current.documentSession, documents, error => context.reportError?.(String(error))),
        editorSelection, editorDebugging, isAndroid() ? softKeyboardScroll : [], syntaxModel.init(() => p.analysis ?? analyzeMarkdown(p.snapshot.text, p.context.sourcePath, p.snapshot.version)), documentMetadata, embeddedFormulasField, blockModel,
        contextComp.of(renderContext.of(scopedContext)),
        clipboard.extension,
        ...(p.layout !== 'embedded' ? [editorLineNumbers(isMd)] : []),
        extraComp.of(p.extensions ?? []),
        readonlyComp.of(readonlyExt(p.mode === 'reading' || !!p.snapshot.locked)),
        EditorState.transactionFilter.of((tr) =>
          tr.docChanged && (tr.startState.readOnly || latest.current.documentSession?.snapshot.locked) && !tr.annotation(externalUpdate) ? [] : tr),
        Prec.high(keymap.of([
          { key: 'Ctrl-z', run: () => historyAction(false) },
          { key: 'Ctrl-Shift-z', run: () => historyAction(true) },
          { key: 'Ctrl-y', run: () => historyAction(true) },
          { key: 'Mod-z', run: () => historyAction(false) },
          { key: 'Mod-Shift-z', run: () => historyAction(true) },
          { key: 'Mod-y', run: () => historyAction(true) },
          ...shaleKeymap({
            openLink: (target) => latest.current.context.openLink(target),
            save: () => latest.current.onSave?.(),
            togglePreview: () => latest.current.onModeChange?.(latest.current.mode === 'reading' ? 'live' : 'reading'),
          }),
        ])),
        search({ top: true }),
        keymap.of([...physicalKeymap([...defaultKeymap, ...searchKeymap]), ...defaultKeymap, ...searchKeymap, ...markdownListKeymap, indentWithTab]),
        /\.jsonc?$/i.test(p.snapshot.id) ? json() : markdown({ base: commonmarkLanguage, codeLanguages: codeLanguage, extensions: [...nativeMarkdownExtensions(), ...nativeEditorMarkdownExtras, { props: [foldNodeProp.add({ Table: (tree, state) => ({ from: state.doc.lineAt(tree.from).to, to: tree.to }) })] }] }),
        suggesterPlugin,
        mathEditingExtensions,
        ...(p.context.allowPlugins ? [nativeWritingExtensions()] : []),
        syntaxHighlighting(shaleHighlightStyle),
        EditorView.lineWrapping,
        livePreviewState.init(() => isMd && p.mode !== 'source'), agentHeaderDecorations,
        livePreviewReadonly.init(() => p.mode === 'reading'),
        noteTitleField.init(() => p.showTitle === false ? '' : p.title ?? titleOf(p.snapshot.id)),
        sourceControls, sourceNavigation, navigationLineGaps(calloutFoldDeco, tableField, frontmatterField), blockEffects, inlineTitle, frontmatterField, tableField, htmlBlockField, diagramField,
        codeBlocks,
        ...(p.context.allowPlugins ? [pluginPostProcessing] : []),
        htmlRenderedState, htmlPreviewField, calloutFoldState, calloutFoldDeco,
        inlineHtml, semanticDecorations, mathBlockField, blockLayout, listFolding, livePreviewPlugin, livePreviewTheme, prefixWidths, listLayout,
        EditorView.updateListener.of((u) => {
          if (!u.docChanged || u.transactions.every((tr) => tr.annotation(externalUpdate))) return;
          const changes: SourceChange[] = [];
          u.changes.iterChanges((from, to, _a, _b, inserted) => changes.push({ from, to, insert: inserted.toString() }));
          const typing = u.transactions.some((tr) => tr.isUserEvent('input.type'));
          const operation=u.transactions.map(tr=>tr.annotation(writingOperation)).find(Boolean);
          const snippet=u.transactions.map(tr=>tr.annotation(snippetGroup)).find(Boolean);
          const history={owner:instanceId,before:captureWritingState(u.startState),after:captureWritingState(u.state)};
          const next = latest.current.onChange?.(changes, version.current,
            operation??snippet??vimEditOrigin(u.view)??(typing ? 'input.type:' + instanceId : 'edit'), u.state.field(syntaxModel),history);
          if (next) version.current = next.version;
        }),
      ],
    });
    const v = new EditorView({ state, parent: host.current });
    const stopWheelZoom = bindMarkdownWheelZoom(v);
    const stopMode = bindEditorMode(v, request => {
      const current = latest.current;
      const mode = request === 'toggle-preview' ? (current.mode === 'reading' ? 'live' : 'reading')
        : request === 'toggle-source' ? (current.mode === 'source' ? 'live' : 'source') : request;
      current.onModeChange?.(mode);
    });
    view.current = v;
    p.onReady?.(v);
    if (p.autoFocus) v.focus();
    return () => { stopMode(); stopWheelZoom(); p.onReady?.(null); view.current = null; v.destroy(); };
  }, [props.documentSession ?? snapshot.id]);

  useEffect(() => {
    const v = view.current;
    if (v) return bindFragmentNavigation(v, snapshot.id, !context.sourceFragment && !context.embedTrail?.length && !context.equations?.from);
  }, [props.documentSession, snapshot.id, context.embedTrail?.length, context.equations?.from, context.navigationId, context.sourceFragment]);

  useEffect(() => { sync(snapshot); }, [snapshot]);
  useEffect(() => {
    const current = view.current;
    if (!current || !props.footer) { setFooterHost(null); return; }
    const element = document.createElement('footer');
    element.className = 'cm-note-footer';
    element.setAttribute('aria-label', '文档链接');
    current.scrollDOM.classList.add('cm-has-note-footer');
    current.scrollDOM.appendChild(element);
    setFooterHost(element);
    current.requestMeasure();
    return () => { element.remove(); current.scrollDOM.classList.remove('cm-has-note-footer'); };
  }, [props.documentSession, snapshot.id, !!props.footer]);
  useEffect(() => { view.current?.dispatch({ effects: extraComp.reconfigure(props.extensions ?? []) }); }, [props.extensions]);
  useEffect(() => {
    const isMd = /\.(md|markdown|board)$/i.test(snapshot.id) || layout === 'embedded';
    view.current?.dispatch({ effects: [
      contextComp.reconfigure(renderContext.of(scopedContext)),
      setLivePreviewEnabled.of(isMd && mode !== 'source'),
      setLivePreviewReadonly.of(mode === 'reading'),
      readonlyComp.reconfigure(readonlyExt(mode === 'reading' || !!snapshot.locked)),
      setNoteTitle.of(showTitle ? props.title ?? titleOf(snapshot.id) : ''),
      ...(props.analysis && view.current?.state.field(syntaxModel).id !== props.analysis.id ? [adoptSyntaxModel.of(props.analysis)] : []),
    ] });
  }, [mode, context, showTitle, props.title, snapshot.id, snapshot.locked]);

  useEffect(() => {
    const v = view.current;
    if (v && layout === 'page' && mode !== 'source') return bindNoteReading(v.scrollDOM, v.contentDOM);
  }, [layout, mode, props.documentSession, snapshot.id]);

  const { vimEnabled } = useVimSettings();
  useEffect(() => {
    const v = view.current;
    if (!v || layout !== 'page' || mode === 'source' || (mode === 'reading' && !vimEnabled)) return;
    return installReader(v.scrollDOM, message => latest.current.context.reportError?.(message), v, mode === 'live', undefined, context.navigationId);
  }, [mode, layout, vimEnabled, props.documentSession, snapshot.id, context.embedTrail?.length, context.equations?.from, context.navigationId, context.sourceFragment]);

  const cls = ['cm-host markdown-source-view cm-s-shale mod-cm6',
    layout === 'page' ? 'is-readable-line-width' : 'markdown-embedded-view',
    mode !== 'source' ? 'is-live-preview live-preview' : '',
    mode === 'reading' ? 'is-reading-mode' : ''].join(' ');
  return <><div className={cls} data-document-id={snapshot.id} data-mode={mode} ref={host} onContextMenu={onContextMenu}
    onPointerDownCapture={event => { touchPress.current = event.pointerType === 'touch' ? { focused: !!view.current?.hasFocus } : null; }}
    onMouseOver={event => {
      const tag = (event.target as Element).closest<HTMLElement>('[data-native-tag]');
      if (tag && !tag.contains(event.relatedTarget as Node | null)) context.tagHover?.(tag.dataset.nativeTag!, event.nativeEvent);
    }}
    onMouseOut={event => {
      const tag = (event.target as Element).closest<HTMLElement>('[data-native-tag]');
      if (tag && !tag.contains(event.relatedTarget as Node | null)) context.tagLeave?.();
    }}
    onClick={event => {
      const tag = (event.target as Element).closest<HTMLElement>('[data-native-tag]');
      if (tag && event.altKey && context.openTag) {
        event.preventDefault(); event.stopPropagation();
        context.openTag(tag.dataset.nativeTag!, event.ctrlKey || event.metaKey);
      }
    }} />{footerHost && props.footer && createPortal(props.footer, footerHost)}</>;
}
