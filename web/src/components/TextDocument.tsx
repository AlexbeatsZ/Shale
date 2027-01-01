import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Annotation, Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { search, searchKeymap } from '@codemirror/search';
import { indentUnit, syntaxHighlighting } from '@codemirror/language';
import { changesBetween, type SourceChange } from '@shale/markdown-core';
import { useDocumentSession } from '../lib/useDocumentSession';
import { useStore, viewKey, viewModeFor } from '../lib/store';
import { hasPendingNavigation } from '../lib/fragmentNavigation';
import { bindEditorTabPosition } from '../lib/tabPositionBindings';
import { bindEditorMode, getActiveNavigationId, registerEditor } from '../lib/activeEditor';
import { fileLanguage, shaleHighlightStyle } from '../lib/highlight';
import { nativeVimExtensions } from '../lib/nativeVim';
import { editorLineNumbers } from '../lib/editorLineNumbers';
import { editorPhrases } from '../lib/editorPhrases';
import { renderContext } from '../lib/renderContext';
import { createVaultRenderContext } from '../lib/vaultRenderContext';
import { syntaxModel } from '../lib/syntaxModel';
import { reviewExtension } from '../lib/review/view';
import { diskReviewSource } from '../lib/review/disk';
import { syncReviewSource } from '../lib/review/sync';
import { api } from '../lib/api';
import { mountHtmlAttachment } from '../lib/htmlAttachment';
import type { EditorProps } from './Editor';
import LoadingIndicator from './LoadingIndicator';
import { useContentReveal } from '../lib/contentReveal';

const external = Annotation.define<boolean>();

/** Literal source editor. The existing session remains the sole save/history owner. */
export default function TextDocument({ path, navigationId, tabId, onReady, active }: EditorProps & { path: string; navigationId: string }) {
  const { session, snapshot, error } = useDocumentSession(path);
  const requestedMode = useStore(state => viewModeFor(state, navigationId, tabId));
  const preview = requestedMode === 'reading' && /\.(html?|svg)$/i.test(path);
  const host = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null);
  const onShown = useContentReveal(!!session, host);
  const view = useRef<EditorView>();
  const language = useRef(new Compartment()).current, writable = useRef(new Compartment()).current;
  const latest = useRef({ snapshot, onReady, preview }); latest.current = { snapshot, onReady, preview };
  const owner = useId();
  useLayoutEffect(() => {
    if (!session || !host.current) return;
    let alive = true;
    const save = () => { void session.save().catch(cause => useStore.getState().notify(String(cause))); };
    const sync = () => {
      const next = session.snapshot, current = view.current;
      if (!current) return;
      const changes = changesBetween(current.state.doc.toString(), next.text);
      if (changes.length) current.dispatch({ changes,
        ...(next.historyState?.owner === owner ? { selection: EditorSelection.fromJSON(next.historyState.value as ReturnType<EditorSelection['toJSON']>) } : {}),
        annotations: external.of(true) });
    };
    const history = (redo: boolean) => {
      if (session.snapshot.locked) return false;
      const result = redo ? session.redo() : session.undo(); sync(); return result;
    };
    const editor = new EditorView({ parent: host.current, state: EditorState.create({
      doc: session.snapshot.text,
      extensions: [
        EditorView.contentAttributes.of({ 'aria-label': path }),
        renderContext.of({ ...createVaultRenderContext(path, {
          openMenu: menu => useStore.getState().openContextMenu(menu), files: () => useStore.getState().filePaths,
          openLink: (target, source, intent) => { void useStore.getState().openWikilink(target, source, intent); },
          reportError: message => useStore.getState().notify(message),
        }), navigationId, allowPlugins: false, allowHtmlExecution: false, allowScriptExecution: false }),
        syntaxModel.init(() => session.analysis),
        nativeVimExtensions({ undo: () => history(false), redo: () => history(true), save }),
        writable.of([EditorState.readOnly.of(!!session.snapshot.locked), EditorView.editable.of(!session.snapshot.locked)]),
        language.of([]), syntaxHighlighting(shaleHighlightStyle), editorLineNumbers(), editorPhrases,
        indentUnit.of('    '), EditorState.tabSize.of(4), closeBrackets(), search({ top: true }),
        reviewExtension(path, diskReviewSource), reviewExtension(path, syncReviewSource),
        keymap.of([
          { key: 'Mod-s', run: () => { save(); return true; } }, { key: 'Ctrl-s', run: () => { save(); return true; } },
          { key: 'Mod-z', run: () => history(false) }, { key: 'Ctrl-z', run: () => history(false) },
          { key: 'Mod-Shift-z', run: () => history(true) }, { key: 'Ctrl-Shift-z', run: () => history(true) },
          { key: 'Mod-y', run: () => history(true) }, { key: 'Ctrl-y', run: () => history(true) },
          ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, indentWithTab,
        ]),
        EditorState.transactionFilter.of(tr => tr.docChanged && session.snapshot.locked && !tr.annotation(external) ? [] : tr),
        EditorView.updateListener.of(update => {
          if (!update.docChanged || update.transactions.every(tr => tr.annotation(external))) return;
          const changes: SourceChange[] = [];
          update.changes.iterChanges((from, to, _a, _b, inserted) => changes.push({ from, to, insert: inserted.toString() }));
          session.edit(session.snapshot.version, changes, update.transactions.some(tr => tr.isUserEvent('input.type')) ? 'input.type:' + owner : 'text:' + owner,
            { owner, before: update.startState.selection.toJSON(), after: update.state.selection.toJSON() });
        }),
      ],
    }) });
    view.current = editor;
    const stop = registerEditor(editor, { undo: () => history(false), redo: () => history(true) });
    const positionKey = tabId ?? viewKey(useStore.getState(), navigationId) ?? undefined;
    const stopPosition = positionKey ? bindEditorTabPosition(editor, {
      read: () => useStore.getState().tabPositions[positionKey],
      write: position => useStore.getState().setTabPosition(positionKey, position),
      hasPendingNavigation: () => hasPendingNavigation(navigationId, path),
    }) : undefined;
    const stopMode = bindEditorMode(editor, mode => {
      if (/\.(html?|svg)$/i.test(path)) {
        const target = mode === 'toggle-preview' ? latest.current.preview ? 'source' : 'reading' : mode === 'reading' ? 'reading' : 'source';
        void session.save().then(() => useStore.getState().setViewMode(target, navigationId, tabId))
          .catch(cause => useStore.getState().notify(String(cause)));
      }
    });
    const description = fileLanguage(path);
    if (description) void description.load().then(support => {
      if (alive) editor.dispatch({ effects: language.reconfigure(support) });
    }).catch(cause => useStore.getState().notify(`语法高亮加载失败：${String(cause)}`));
    latest.current.onReady?.(editor);
    return () => { alive = false; stopPosition?.(); stopMode(); stop(); latest.current.onReady?.(null); view.current = undefined; editor.destroy(); };
  }, [session, path, navigationId, tabId]);
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const changes = changesBetween(editor.state.doc.toString(), snapshot.text);
    editor.dispatch({ changes, effects: writable.reconfigure([
      EditorState.readOnly.of(!!snapshot.locked), EditorView.editable.of(!snapshot.locked),
    ]), annotations: external.of(true) });
  }, [snapshot]);
  useLayoutEffect(() => {
    if (!active || preview || !view.current) return;
    view.current.requestMeasure();
    if (navigationId === getActiveNavigationId()) view.current.focus();
  }, [active, preview, session, navigationId]);
  useEffect(() => preview && frame.current && /\.html?$/i.test(path)
    ? mountHtmlAttachment(frame.current, api.rawUrl(path), path, () => {}) : undefined, [path, preview, snapshot.revision]);
  if (error) return <div className="editor-error" role="alert">{error.message}</div>;
  return <div className="text-file-view" data-document-id={path} data-mode={preview ? 'reading' : 'source'}>
    {!session && <LoadingIndicator label="正在打开文件" onShown={onShown} />}
    <div className="cm-host text-source-view cm-s-shale mod-cm6" ref={host} hidden={preview} />
    {preview && (/\.svg$/i.test(path) ? <img className="text-file-image-preview" src={api.rawUrl(path)} alt={path} /> : <div className="html-file-view" ref={frame} />)}
  </div>;
}
