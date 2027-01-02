import { forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react';
import { Prec } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { insertNewline } from '@codemirror/commands';
import { acceptCompletion, completionStatus } from '@codemirror/autocomplete';
import { DocumentSession, changesBetween } from '@shale/markdown-core';
import type { AgentBridge } from '../../../desktop/src/agentTypes';
import { conversation } from '../lib/agentConversation';
import { nativeVimDisabled } from '../lib/nativeVim';
import { nonExecutingContext, type RenderContext } from '../lib/renderContext';
import { nativeWritingExtensions } from '../lib/writing/extensions';
import { agentSlashCompletionSource } from '../lib/agentSlashCompletion';
import { taskQuery } from './AgentTaskPicker';
import { skillQuery, type AgentSkillsHandle } from './AgentSkills';
import MarkdownView from './MarkdownView';
import '../styles/agent-draft.css';

interface DraftProps {
  doc: DocumentSession;
  context: RenderContext;
  host?: AgentBridge;
  draft: string;
  locked: boolean;
  skills: RefObject<AgentSkillsHandle>;
  skillsOpen: boolean;
  openSkills: (open: boolean) => void;
  send: () => void;
}
export interface AgentDraftHandle { insertSkill(next: string): void }

const carets = new WeakMap<DocumentSession, { view?: string; anchor: number; head: number }>();

export default forwardRef<AgentDraftHandle, DraftProps>(function AgentDraft(props, ref) {
  const { doc, context, draft, locked, openSkills, host } = props;
  const latest = useRef(props);
  latest.current = props;
  const editor = useRef<EditorView | null>(null);
  const unbind = useRef<() => void>();
  const chat = conversation(doc);
  // Never register the draft with the vault or pass it as the page's session.
  // This keeps undo, callout edits and unsent text out of the saved transcript.
  // Keep the real conversation path as the analysis identity. The draft is a
  // private in-memory session, so it cannot collide with the registered vault
  // session, while links and attachments still resolve exactly as they do in
  // the saved conversation.
  const session = useMemo(() => new DocumentSession(doc.id, chat.snapshot().draft, undefined, async () => ({})), [doc, chat]);
  const snapshot = useSyncExternalStore(session.subscribe, () => session.snapshot);
  const local = useMemo(() => ({
    ...nonExecutingContext(context), allowBlockEffects: false, sourceFragment: true, navigationId: undefined,
    mathSource: undefined, equations: undefined, renameTitle: undefined, recordNavigation: undefined,
  }), [context]);

  // Recovery, attachment insertion, successful submission and a second pane
  // all update the conversation independently of this editor's typing.
  useLayoutEffect(() => {
    if (draft !== session.snapshot.text && draft === chat.snapshot().draft) session.setText(draft);
  }, [chat, session, draft]);

  const publish = () => {
    const next = session.snapshot;
    chat.update({ draft: next.text });
    openSkills(skillQuery(next.text) !== undefined);
    return next;
  };
  const history = (redo: boolean) => {
    if (latest.current.locked || editor.current?.compositionStarted) return false;
    const changed = redo ? session.redo() : session.undo();
    if (changed) publish();
    return changed;
  };

  const extensions = useMemo(() => {
    const menu = () => {
      const p = latest.current;
      return taskQuery(p.draft) !== undefined || (p.skillsOpen && skillQuery(p.draft) !== undefined) ? p.skills.current : null;
    };
    // The note and TeX suggesters use highest precedence. They must be able
    // to accept a completion before Enter can submit a question.
    return [nativeVimDisabled.of(true), nativeWritingExtensions([agentSlashCompletionSource({ host, pagePath: doc.id })]),
      placeholder('输入问题，@ 选择技能，Shift + Enter 换行'),
      EditorView.contentAttributes.of({ 'aria-label': '输入问题' }),
      Prec.high(keymap.of([
        { key: 'Escape', run: () => {
          if (taskQuery(latest.current.draft) !== undefined) { chat.update({ draft: '' }); return true; }
          if (!latest.current.skillsOpen) return false;
          latest.current.openSkills(false); return true;
        } },
        ...([-1, 1] as const).map(delta => ({
          key: delta === -1 ? 'ArrowUp' : 'ArrowDown',
          run: () => { const skills = menu(); if (!skills) return false; skills.move(delta); return true; },
        })),
        { key: 'Tab', run: () => menu()?.pick() ?? false },
        { key: 'Shift-Enter', run: insertNewline },
        { key: 'Enter', run: view => {
          if (view.compositionStarted || latest.current.locked) return true;
          if (completionStatus(view.state) === 'active') return acceptCompletion(view);
          const skills = menu();
          if (skills) skills.pick();
          else latest.current.send();
          return true;
        } },
      ]))];
  }, []);

  useImperativeHandle(ref, () => ({
    insertSkill(next) {
      const view = editor.current;
      if (!view || locked || view.compositionStarted) return;
      const changes = changesBetween(view.state.doc.toString(), next);
      view.dispatch({ changes, selection: { anchor: next.length }, userEvent: 'input.complete', scrollIntoView: true });
      view.focus();
    },
  }), [locked]);

  useLayoutEffect(() => {
    const original = doc.id;
    return () => {
      const view = editor.current;
      if (original !== doc.id && view?.hasFocus) {
        const { anchor, head } = view.state.selection.main;
        carets.set(doc, { view: context.navigationId, anchor, head });
      }
    };
  }, [doc, context.navigationId]);

  return <div className="agent-draft" onKeyDown={e => e.stopPropagation()}
    onKeyDownCapture={e => {
      if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.stopPropagation();
    }}>
    <MarkdownView snapshot={{ ...snapshot, locked }} analysis={session.analysis} mode="live" layout="embedded"
      showTitle={false} context={local} extensions={extensions}
      onReady={view => {
        // Shale handles formatting and undo shortcuts before CodeMirror. Bind
        // those commands to this editor, without registering a vault document.
        unbind.current?.();
        unbind.current = view ? context.bindEditor?.(view, { undo: () => history(false), redo: () => history(true) }) : undefined;
        editor.current = view;
        if (!view) return;
        if (chat.focusNewDraft) { chat.focusNewDraft = false; view.focus(); }
        const caret = carets.get(doc);
        if (caret && caret.view === context.navigationId) {
          carets.delete(doc);
          if (document.activeElement === document.body) {
            const len = view.state.doc.length;
            view.dispatch({ selection: { anchor: Math.min(caret.anchor, len), head: Math.min(caret.head, len) }, scrollIntoView: true });
            view.focus();
          }
        }
      }}
      onChange={(changes, version, origin, model, state) => {
        session.edit(version, changes, origin, state, { analysis: model });
        return publish();
      }}
      onUndo={() => { history(false); return session.snapshot; }}
      onRedo={() => { history(true); return session.snapshot; }}
      onPasteImages={async (files, view) => {
        if (!files.length) return;
        openSkills(false);
        const { from, to } = view.state.selection.main;
        const position = await chat.paste([...files], from, to);
        if (position === undefined) return;
        // A replacement or submission can land before the next frame. The
        // insertion offset belongs only to the draft that received the image.
        const pasted = chat.snapshot().draft;
        requestAnimationFrame(() => {
          if (view !== editor.current || chat.snapshot().draft !== pasted ||
              position > view.state.doc.length || view.state.doc.toString() !== pasted) return;
          view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
          if (document.activeElement === document.body) view.focus();
        });
      }} />
  </div>;
});
