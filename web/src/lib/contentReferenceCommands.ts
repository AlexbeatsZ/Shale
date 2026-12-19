import { writeClipboardText } from './clipboard';
import { pasteAsReference } from './contentClipboard';
import { createContentTarget, type DocumentSession, type MarkdownModel, type ContentTarget, type SourceSpan } from '@shale/markdown-core';
import type { EditorView } from '@codemirror/view';
import { getActiveEditor } from './activeEditor';
import { contextOf } from './renderContext';
import { syntaxModel } from './syntaxModel';
import { useStore } from './store';
import type { NativeCommand } from './commands';

/** The one copy path for typed references: reuse or create the ID, then copy `[[^id]]` or `![[^id]]`. */
export async function copyContentReference(view: EditorView, range: SourceSpan, embed: boolean, kind?: ContentTarget['kind']) {
  if (view.composing || contextOf(view).sourceFragment) return;
  try {
    const prepared = createContentTarget(view.state.field(syntaxModel), range, kind);
    if (prepared.changes.length) {
      if (view.state.readOnly) throw new Error('只读视图不能新建引用，请在编辑视图中复制');
      view.dispatch({ changes: prepared.changes, userEvent: 'input.content-reference' });
    }
    await writeClipboardText(`${embed ? '!' : ''}[[^${prepared.id}]]`, { kind: 'reference', id: prepared.id, embed });
    useStore.getState().notify(embed ? '已复制显式引用' : '已复制隐式引用');
  } catch (error) { useStore.getState().notify('创建内容引用失败：' + (error instanceof Error ? error.message : String(error))); }
}

export interface SourceContentReference {
  session: DocumentSession; model: MarkdownModel; range: SourceSpan; kind?: ContentTarget['kind'];
}
/** Editor adoption can replace an analysis object without changing its source version. */
export function isCurrentSourceModel(session: DocumentSession, model: MarkdownModel): boolean {
  return model.id === session.id && model.version === session.snapshot.version && model.text === session.snapshot.text;
}
/** Shared by offscreen chapters and panels; the exact source session owns edits, undo and saving. */
export async function copySourceContentReference(source: SourceContentReference, embed: boolean): Promise<string> {
  const { session, model, range, kind } = source;
  if (!isCurrentSourceModel(session, model) || session.snapshot.conflict || session.snapshot.locked) throw new Error('来源文档已变化或存在冲突，请刷新后重试');
  const prepared = createContentTarget(model, range, kind);
  if (prepared.changes.length) session.edit(session.snapshot.version, prepared.changes, 'input.content-reference');
  const reference = `${embed ? '!' : ''}[[^${prepared.id}]]`;
  await session.save();
  await writeClipboardText(reference, { kind: 'reference', id: prepared.id, embed });
  return reference;
}

/** Copies references to an existing identity without touching any note. */
export async function copyKnownReference(id: string, embed: boolean) {
  try {
    await writeClipboardText(`${embed ? '!' : ''}[[^${id}]]`, { kind: 'reference', id, embed });
    useStore.getState().notify(embed ? '已复制显式引用' : '已复制隐式引用');
  } catch (error) { useStore.getState().notify('复制内容引用失败：' + (error instanceof Error ? error.message : String(error))); }
}

function copySelection(embed: boolean, kind?: ContentTarget['kind']) {
  const view = getActiveEditor();
  if (!view || view.state.readOnly) return;
  const selection = view.state.selection.main;
  return copyContentReference(view, { from: selection.from, to: selection.to }, embed, kind);
}

export const contentReferenceCommands: NativeCommand[] = [
  { id: 'content-reference:paste', title: '粘贴为引用', hotkeys: [{ modifiers: ['Ctrl', 'Shift'], key: 'V' }], run: async () => {
    const view = getActiveEditor();
    if (!view) return;
    try { await pasteAsReference(view); }
    catch (error) { useStore.getState().notify(error instanceof Error ? error.message : String(error)); }
  } },
  { id: 'content-reference:copy', title: '复制稳定内容引用', run: () => copySelection(false) },
  { id: 'content-reference:copy-embed', title: '复制可编辑内容嵌入', run: () => copySelection(true) },
  { id: 'content-reference:range', title: '复制选中文字的范围引用', run: () => copySelection(false, 'range') },
].map(command => ({ ...command, available: context => !!context.view && !context.view.state.readOnly && !contextOf(context.view).sourceFragment }));
