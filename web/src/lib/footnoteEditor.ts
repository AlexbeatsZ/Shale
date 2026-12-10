import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import { changeFootnoteBody, updateMarkdown, footnoteBody, footnoteFragment, footnotes, parseLinkTarget, type DocumentSession, type Footnote, type SourceSpan } from '@shale/markdown-core';
import { sourceOf } from './syntaxModel';
import { contextOf, renderContext } from './renderContext';
import { livePreviewReadonly } from './renderState';
import { followRenderedLink } from './fragmentNavigation';
import { createLoadingElement } from './loadingElement';

export function nextFootnoteId(view: EditorView) {
  const ids = new Set(footnotes(sourceOf(view.state).model).notes.map(note => note.id));
  let id = 1; while (ids.has(String(id))) id++;
  return String(id);
}

/** Insert the reference and definition together while keeping the writing position. */
export function insertFootnote(view: EditorView, replace?: SourceSpan) {
  if (view.state.readOnly || view.composing) return false;
  const context = contextOf(view);
  if (context.sourceFragment) {
    context.reportError?.('请在完整笔记中插入新脚注'); return false;
  }
  const id = nextFootnoteId(view), reference = `[^${id}]`, source = view.state.doc.toString();
  const at = replace?.from ?? view.state.selection.main.to, to = replace?.to ?? at;
  const separation = '\n'.repeat(Math.max(0, 2 - (source.match(/\n*$/)?.[0].length ?? 0)));
  const tail = `${separation}${reference}: `;
  const changes = to === source.length
    ? [{ from: at, to, insert: reference + tail }]
    : [{ from: at, to, insert: reference }, { from: source.length, insert: tail }];
  view.dispatch({ changes, selection: { anchor: at + reference.length }, scrollIntoView: true, userEvent: 'input.footnote' });
  view.focus(); editFootnote(view, id); return true;
}

export function editFootnote(view: EditorView, id: string, anchor?: HTMLElement) { void view.plugin(footnoteEditor)?.open(id, anchor); }

export function editFootnoteTarget(view: EditorView, target: string, anchor?: HTMLElement) {
  const fragment = parseLinkTarget(target).fragment.replace(/@\d+$/, '');
  const note = footnotes(sourceOf(view.state).model).notes.find(note => footnoteFragment(note) === fragment);
  if (!note) return false;
  editFootnote(view, note.id, anchor); return true;
}

export function editFootnoteAtCursor(view: EditorView) {
  const source = sourceOf(view.state), at = view.state.selection.main.head + source.from;
  const note = footnotes(source.model).notes.find(note => [...note.references, ...note.definitions].some(span => at >= span.from && at <= span.to));
  if (!note) return false;
  editFootnote(view, note.id); return true;
}

class FootnoteEditor {
  private popup?: HTMLElement;
  private input?: HTMLTextAreaElement;
  private status?: HTMLElement;
  private request?: AbortController;
  private stop?: () => void;
  private session?: DocumentSession;
  private id = '';
  private version = -1;
  private composing = false;
  private ownWrite = false;
  private staleComposition = false;
  private invalid = false;
  constructor(readonly view: EditorView) {}

  async open(id: string, anchor?: HTMLElement) {
    if (this.invalid || this.composing) {
      this.status!.textContent = '有尚未写入原文的输入，请先复制输入或恢复原文，再打开其他脚注。';
      this.input?.focus(); return;
    }
    this.close();
    const view = this.view, context = contextOf(view), doc = view.dom.ownerDocument;
    if (view.state.readOnly && !view.state.field(livePreviewReadonly, false)) return;
    const note = footnotes(sourceOf(view.state).model).notes.find(note => note.id === id);
    if (!note) return;
    const target = '#' + footnoteFragment(note);
    const request = this.request = new AbortController(); this.id = id;
    const popup = this.popup = doc.createElement('section'); popup.className = 'cm-link-preview cm-footnote-editor';
    popup.setAttribute('role', 'dialog'); popup.setAttribute('aria-label', '编辑脚注');
    const header = doc.createElement('header'), title = doc.createElement('strong'); title.textContent = note.inline ? '行内脚注 ' + note.number : '脚注 ' + id;
    const locate = doc.createElement('button'); locate.type = 'button'; locate.textContent = '定位定义';
    locate.onclick = () => { if (this.invalid) { this.finish(); return; } this.close(); followRenderedLink(view, target); };
    const done = doc.createElement('button'); done.type = 'button'; done.textContent = '返回正文';
    done.onclick = () => { this.finish(); };
    header.append(title, locate, done);
    const input = this.input = doc.createElement('textarea'); input.setAttribute('aria-label', '脚注正文'); input.spellcheck = false; input.disabled = true; input.rows = 6;
    const recovery = doc.createElement('div'); recovery.className = 'cm-footnote-recovery'; recovery.hidden = true;
    const copy = doc.createElement('button'); copy.type = 'button'; copy.textContent = '复制当前输入';
    copy.onclick = () => { void doc.defaultView!.navigator.clipboard.writeText(input.value).then(() => {
      if (this.status === status) status.textContent = '已复制当前输入；可继续修正或恢复原文。';
    }, error => { if (this.status === status) status.textContent = '无法复制，请手动选中输入复制：' + String(error); }); };
    const restore = doc.createElement('button'); restore.type = 'button'; restore.textContent = '放弃输入并恢复原文';
    restore.onclick = () => { this.invalid = false; this.staleComposition = false; input.readOnly = false; recovery.hidden = true; this.refresh(); input.focus(); };
    recovery.append(copy, restore);
    const help = doc.createElement('small'); help.textContent = '直接写 Markdown；换行自动保留脚注缩进。Esc 或 ⌘/Ctrl+Enter 返回正文。';
    const status = this.status = doc.createElement('p'); status.setAttribute('role', 'status');
    status.append(createLoadingElement(doc, { size: 'inline', label: '正在打开脚注' }));
    popup.append(header, input, help, status, recovery); doc.body.append(popup);
    const coordinates = anchor?.getBoundingClientRect() ?? view.coordsAtPos(view.state.selection.main.head), rect = coordinates ?? view.dom.getBoundingClientRect();
    popup.style.left = Math.max(8, Math.min(rect.left, doc.defaultView!.innerWidth - Math.min(480, doc.defaultView!.innerWidth - 24) - 8)) + 'px';
    popup.style.top = Math.max(8, Math.min(rect.bottom + 6, doc.defaultView!.innerHeight - 310)) + 'px';
    popup.addEventListener('keydown', event => {
      if (event.isComposing || this.composing) return;
      if (event.key === 'Escape' || (event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault(); event.stopPropagation(); this.finish();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); event.stopPropagation();
        void this.session?.save().catch(error => { if (this.status) this.status.textContent = String(error); });
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); event.stopPropagation(); this.history(event.shiftKey);
      } else if (event.ctrlKey && event.key.toLowerCase() === 'y') {
        event.preventDefault(); event.stopPropagation(); this.history(true);
      }
    });
    input.addEventListener('beforeinput', event => {
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') { event.preventDefault(); this.history(event.inputType === 'historyRedo'); }
    });
    input.addEventListener('compositionstart', () => { this.composing = true; this.staleComposition = false; });
    input.addEventListener('compositionend', () => { this.composing = false; this.apply(); });
    input.oninput = () => { if (!this.composing) this.apply(); };
    doc.addEventListener('pointerdown', this.outside, true);
    try {
      const embedded = await context.renderEmbed('#', request.signal);
      if (request.signal.aborted || this.request !== request) return;
      const session = embedded?.edit?.session;
      if (!session || embedded?.path !== context.sourcePath) throw new Error('这个视图无法编辑脚注，请定位到原文');
      this.session = session;
      const current = footnotes(session.analysis).notes.find(note => note.id === id);
      if (current?.status === 'missing' && !current.inline && current.references.length) {
        if (context.sourceFragment) throw new Error('请在完整笔记中创建脚注定义');
        if (session.snapshot.locked || session.snapshot.conflict) throw new Error('原笔记有待处理的版本，请先完成审阅。');
        // Re-read after the async session lookup; append only this ID's missing
        // definition, without replacing the user's document or writing position.
        const source = session.analysis.text;
        const separation = '\n'.repeat(Math.max(0, 2 - (source.match(/\n*$/)?.[0].length ?? 0)));
        const insert = `${separation}[^${id}]: `;
        const model = updateMarkdown(session.analysis, source + insert);
        const created = footnotes(model).notes.find(note => note.id === id);
        if (!created || !footnoteBody(model, created)) throw new Error('无法在文末创建脚注定义，请先检查未闭合的源码块。');
        session.edit(session.snapshot.version, [{ from: source.length, to: source.length, insert }], 'input.footnote');
        session.acceptAnalysis(model);
      }
      this.stop = session.subscribe(() => this.refresh()); this.refresh();
      if (!input.disabled) input.focus({ preventScroll: true });
    } catch (error) {
      if (!request.signal.aborted) status.textContent = String(error instanceof Error ? error.message : error);
    }
  }
  private note(): Footnote | undefined { return this.session && footnotes(this.session.analysis).notes.find(note => note.id === this.id); }
  private refresh() {
    const session = this.session, input = this.input, status = this.status;
    if (!session || !input || !status || this.ownWrite) return;
    if (this.composing) { if (this.version !== session.snapshot.version) this.staleComposition = true; return; }
    if (this.invalid) {
      if (this.version !== session.snapshot.version) {
        input.readOnly = true; this.staleComposition = true;
        status.textContent = '原文已改变，尚未写入的输入已保留；请复制输入或放弃输入并恢复原文。';
      }
      return;
    }
    const note = this.note(), body = note && footnoteBody(session.analysis, note);
    this.version = session.snapshot.version;
    input.disabled = !!session.snapshot.locked || !!session.snapshot.conflict || !body;
    status.textContent = !body ? '脚注定义已删除或重复，请定位到原文。' : input.disabled ? '原笔记有待处理的版本，请先完成审阅。' : '';
    if (body && input.value !== body.text) {
      const start = input.selectionStart, end = input.selectionEnd;
      input.value = body.text; input.setSelectionRange(Math.min(start, body.text.length), Math.min(end, body.text.length));
    }
  }
  private apply() {
    const session = this.session, input = this.input, note = this.note();
    if (!session || !input || input.disabled) return;
    if (this.staleComposition || this.version !== session.snapshot.version || session.snapshot.conflict || session.snapshot.locked) {
      this.invalid = true; this.showRecovery(); this.status!.textContent = '输入期间原文发生变化，输入已保留；请复制输入或放弃输入并恢复原文。'; input.readOnly = true; return;
    }
    if (!note) {
      this.invalid = true; this.showRecovery(); input.readOnly = true;
      this.status!.textContent = '脚注定义已改变，当前输入已保留；请复制输入或放弃输入并恢复原文。'; return;
    }
    try {
      const prepared = changeFootnoteBody(session.analysis, note, input.value);
      if (prepared.change.from !== prepared.change.to || prepared.change.insert) {
        this.ownWrite = true;
        try { session.edit(this.version, [prepared.change], 'input.type:footnote:' + this.id); session.acceptAnalysis(prepared.model); }
        finally { this.ownWrite = false; }
      }
      this.version = session.snapshot.version; this.invalid = false; this.showRecovery(); this.status!.textContent = '';
    } catch (error) { this.invalid = true; this.showRecovery(); this.status!.textContent = String(error instanceof Error ? error.message : error); }
  }
  private history(redo: boolean) {
    if (!this.session || this.composing || this.input?.readOnly || this.session.snapshot.locked || this.session.snapshot.conflict) return;
    if (redo) this.session.redo(); else this.session.undo(); this.refresh();
  }
  private showRecovery() { const recovery = this.popup?.querySelector<HTMLElement>('.cm-footnote-recovery'); if (recovery) recovery.hidden = !this.invalid; }
  private finish() {
    if (!this.composing && !this.invalid) this.close(true);
    else if (this.invalid) this.status!.textContent = '输入尚未写入，已为你保留；请先复制输入或放弃输入并恢复原文。';
  }
  private outside = (event: PointerEvent) => {
    if (!this.popup?.contains(event.target as Node) && !this.composing && !this.invalid) this.close();
  };
  close(focus = false) {
    const wasOpen = !!this.popup;
    this.request?.abort(); this.request = undefined; this.stop?.(); this.stop = undefined;
    this.popup?.remove(); this.popup = undefined; this.input = undefined; this.session = undefined;
    this.view.dom.ownerDocument.removeEventListener('pointerdown', this.outside, true);
    this.composing = false; this.staleComposition = false; this.invalid = false;
    if (focus && wasOpen && this.view.dom.isConnected) this.view.focus();
  }
  update(update: ViewUpdate) {
    if (contextOf(update.view).sourcePath !== update.startState.facet(renderContext).sourcePath) this.close();
  }
  destroy() { this.close(); }
}

export const footnoteEditor = ViewPlugin.fromClass(FootnoteEditor);
