import { actionItems } from './contextActions';
import { imageAt, htmlEmbeds, imagePropertyDefinitions, rewriteImageAttributes, rewriteHtmlAttributes } from '@shale/markdown-core';
import type { EditorView } from '@codemirror/view';
import { contextOf } from './renderContext';
import { sourceOf } from './syntaxModel';
import type { RenderMenuItem } from './renderContext';
import { customEmbedProperties } from './embedProperties';
import { promptInput } from './shale/ui';

const choiceLabels: Record<string, string> = { left: '左对齐', center: '居中', right: '右对齐', contain: '完整显示', cover: '填充裁切', fill: '拉伸填满' };

/** Resolve the clicked instance through the owning editor, including projected source fragments. */
export function imageMenuItems(view: EditorView, wrap: HTMLElement, sourcePosition?: number): RenderMenuItem[] | undefined {
  let position = sourcePosition;
  if (position === undefined) {
    try { position = view.posAtDOM(wrap) - Number(wrap.dataset.imageSourceLength ?? 0); } catch { return; }
  }
  const captured = view.state, source = sourceOf(captured), html = wrap.classList.contains('cm-html-attachment');
  const image = html ? htmlEmbeds(source.model).find(embed => embed.from === source.from + position!) : imageAt(source.model, source.from + position);
  if (!image?.aliasRange) return;
  const context = contextOf(view);
  const assertCurrent = () => {
    if (!view.dom.isConnected || view.state !== captured || view.state.readOnly) throw new Error('文档或选区已改变，请重新打开图片菜单');
  };
  const apply = (name: string, value: string | number | boolean | undefined) => {
    assertCurrent();
    const edit = (html ? rewriteHtmlAttributes : rewriteImageAttributes)(source.model, image.from, { [name]: value });
    if (edit.from < source.from || edit.to > source.from + view.state.doc.length) throw new Error('图片超出当前编辑范围');
    view.dispatch({ changes: { ...edit, from: edit.from - source.from, to: edit.to - source.from }, userEvent: 'input.image-property' });
  };
  const perform = (action: () => void | Promise<void>) => () => {
    void Promise.resolve().then(action).catch(error => {
      if (!(error instanceof DOMException && error.name === 'AbortError')) context.reportError?.(String(error));
    });
  };
  const items = imagePropertyDefinitions.filter(definition => !html || ['width', 'height', 'align', 'full'].includes(definition.name)).map(definition => {
    const current = image.parameters.attributes[definition.name];
    const base: RenderMenuItem = { id: 'image:property:' + definition.name, label: `${definition.label} (${definition.name})`,
      disabled: view.state.readOnly, checked: current !== undefined };
    if (definition.type === 'boolean') return { ...base, onClick: perform(() => apply(definition.name, current === undefined ? true : undefined)) };
    if (definition.type === 'enum') return { ...base, submenu: [
      ...definition.choices!.map(choice => ({ id: `${base.id}:${choice}`, label: choiceLabels[choice] ?? choice,
        checked: current === choice, onClick: perform(() => apply(definition.name, choice)) })),
      { id: `${base.id}:remove`, label: '移除属性', disabled: current === undefined, onClick: perform(() => apply(definition.name, undefined)) },
    ] };
    return { ...base, onClick: perform(async () => {
      const value = await promptInput(undefined, `${definition.label} (${definition.name})，留空移除`, current === true || current === undefined ? '' : String(current));
      apply(definition.name, value.trim() || undefined);
    }) };
  });
  for (const name of customEmbedProperties()) {
    if (imagePropertyDefinitions.some(definition => definition.name === name)) continue;
    const current = image.parameters.attributes[name];
    items.push({ id: 'image:property:' + name, label: name, checked: current !== undefined,
      disabled: view.state.readOnly, onClick: perform(() => apply(name, current === undefined ? true : undefined)) });
  }
  const copies = actionItems('image', {
    'image:copy-embed': perform(() => navigator.clipboard.writeText(source.model.text.slice(image.from, image.to))),
    'image:copy-link': perform(() => navigator.clipboard.writeText(`[[${image.target}]]`)),
  });
  if (html) { copies[0].label = '复制 HTML 嵌入'; copies[1].label = '复制 HTML 文件链接'; }
  return [{ id: 'image:properties', label: '添加属性', icon: 'plus', submenu: items }, ...copies];
}

/** Capture the exact source, allowing selection-only updates during a drag. */
export function captureImageEdit(view: EditorView, wrap: HTMLElement, sourcePosition?: number) {
  if (view.state.readOnly || !view.dom.isConnected) return;
  let position = sourcePosition;
  if (position === undefined) {
    try { position = view.posAtDOM(wrap) - Number(wrap.dataset.imageSourceLength ?? 0); } catch { return; }
  }
  const captured = view.state.doc, source = sourceOf(view.state), path = contextOf(view).sourcePath;
  const html = wrap.classList.contains('cm-html-attachment');
  const image = html ? htmlEmbeds(source.model).find(embed => embed.from === source.from + position!) : imageAt(source.model, source.from + position);
  if (!image?.aliasRange || image.from < source.from || image.to > source.from + captured.length) return;
  return {
    parameters: image.parameters,
    commit(values: Readonly<Record<string, string | number | boolean | undefined>>) {
      const current = sourceOf(view.state);
      if (!view.dom.isConnected || view.state.readOnly || view.state.doc !== captured
        || contextOf(view).sourcePath !== path || current.from !== source.from || current.model.text !== source.model.text)
        return false;
      const edit = (html ? rewriteHtmlAttributes : rewriteImageAttributes)(source.model, image.from, values);
      if (edit.from < source.from || edit.to > source.from + captured.length) return false;
      if (captured.sliceString(edit.from - source.from, edit.to - source.from) === edit.insert) return true;
      view.dispatch({ changes: { ...edit, from: edit.from - source.from, to: edit.to - source.from }, userEvent: 'input.image-property' });
      return view.state.doc !== captured;
    },
  };
}
