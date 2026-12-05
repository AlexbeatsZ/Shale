import { ChangeSet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { contentTargets, sourceLinePrefix, type SourceSpan } from '@shale/markdown-core';
import { api } from './api';
import { documents } from './documents';
import { contextOf } from './renderContext';
import { sourceOf } from './syntaxModel';

export function htmlAttachmentName(value: unknown): string {
  const name = String(value || 'interactive-diagram.html').normalize('NFC').replace(/[\\/:*?"<>|\[\]#\u0000-\u001f]/g, '-').trim().slice(0, 180);
  return /\.html?$/i.test(name) ? name : `${name || 'interactive-diagram'}.html`;
}

/** Capture the original block before uploading; later edits must never be replaced. */
export async function convertCodeToHtml(view: EditorView, range: SourceSpan, html: string, filename: string) {
  if (typeof html !== 'string' || !/^\s*<!doctype html[\s>]/i.test(html) || new Blob([html]).size > 8 * 1024 * 1024)
    throw new Error('需要不超过 8 MiB 的完整 HTML 文件');
  const context = contextOf(view), source = sourceOf(view.state), session = documents.get(context.sourcePath);
  if (!context.allowScriptExecution || context.sourceFragment || !session || session.snapshot.locked || session.snapshot.conflict
    || session.snapshot.text !== source.model.text) throw new Error('原笔记当前无法转换');
  let from = source.from + range.from, to = source.from + range.to, length = session.snapshot.text.length, touched = false;
  const target = contentTargets(source.model).targets.find(target => target.focus.from === from && target.focus.to === to);
  if (target && target.kind !== 'html') throw new Error('请先处理此代码块的稳定引用，再转换为 HTML');
  if (target?.kind === 'html') to = target.to;
  const expected = session.snapshot.text.slice(from, to), line = view.state.doc.lineAt(range.from);
  const prefix = range.from === line.from ? sourceLinePrefix(line.text) : '';
  const release = session.subscribeChanges(edits => {
    if (edits.some(edit => edit.from < to && edit.to > from || edit.from === edit.to && edit.from > from && edit.from < to)) touched = true;
    const changes = ChangeSet.of(edits, length);
    from = changes.mapPos(from, 1); to = changes.mapPos(to, -1); length = changes.newLength;
  });
  let attachment: string | undefined;
  try {
    attachment = (await api.upload(new File([html], htmlAttachmentName(filename), { type: 'text/html;charset=utf-8' }), undefined, session.id)).path;
    const current = session.snapshot;
    if (touched || documents.get(context.sourcePath) !== session || session.id !== context.sourcePath || current.locked || current.conflict || current.text.slice(from, to) !== expected)
      throw new Error('原代码块在转换期间发生变化');
    const insert = `${prefix}![[${attachment}]]${target ? ` ^${target.id}` : ''}`;
    const active = sourceOf(view.state);
    if (view.dom.isConnected && !view.state.readOnly && contextOf(view).sourcePath === session.id
      && current.text.slice(active.from, active.from + view.state.doc.length) === view.state.doc.toString()
      && from >= active.from && to <= active.from + view.state.doc.length) {
      view.dispatch({ changes: { from: from - active.from, to: to - active.from, insert }, userEvent: 'input.convert-html' });
    } else session.edit(current.version, [{ from, to, insert }], 'input.convert-html');
    return attachment;
  } catch (error) {
    if (attachment) throw new Error(`${error instanceof Error ? error.message : String(error)}；HTML 已保存到 ${attachment}，原代码块保留`);
    throw error;
  } finally { release(); }
}
