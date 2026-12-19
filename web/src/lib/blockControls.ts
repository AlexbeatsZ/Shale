import type { EditorView } from '@codemirror/view';
import { fenceKind, contentTargets, type ContentTarget, type SourceSpan } from '@shale/markdown-core';
import { useStore } from './store';
import { setIcon } from './icons';
import { blockModel } from './syntaxModel';
import { contextOf } from './renderContext';
import { copyContentReference, copyKnownReference } from './contentReferenceCommands';

// Kept apart from sourceControls: copying reaches the store, and the store's
// navigation path imports sourceControls.
export interface ReferenceTarget { range: () => SourceSpan; kind: ContentTarget['kind'] }

/** Shared host action: same focus, pointer and visual behavior as block references. */
export function blockActionButton(title: string, icon: string, action: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'cm-reference-button';
  button.title = title; button.setAttribute('aria-label', title); setIcon(button, icon);
  button.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
  button.addEventListener('click', event => {
    event.preventDefault(); event.stopPropagation();
    // A chart's opaque iframe may own focus. Clipboard actions belong to the
    // host button; focusing it does not move the document's source selection.
    button.focus({ preventScroll: true }); action();
  });
  return button;
}

function referenceButton(view: EditorView | null, target: ReferenceTarget | string, embed: boolean): HTMLButtonElement {
  return blockActionButton(embed ? '复制显式引用' : '复制隐式引用', embed ? 'clipboard' : 'link', () => {
    if (typeof target === 'string') void copyKnownReference(target, embed);
    else if (view) void copyContentReference(view, target.range(), embed, target.kind);
  });
}

/** Copy buttons for an already identified target, e.g. the original of an embed. */
export function knownReferenceButtons(id: string): HTMLButtonElement[] {
  return [referenceButton(null, id, true), referenceButton(null, id, false)];
}

export function answerCopyButton(view: EditorView, range: () => SourceSpan, title: string) {
  return blockActionButton(title, 'copy', () => {
    const { from, to } = range();
    void navigator.clipboard.writeText(view.state.sliceDoc(from, to)).then(
      () => useStore.getState().notify('已复制'),
      () => useStore.getState().notify('复制失败'));
  });
}

const answerLabels: Partial<Record<ContentTarget['kind'], string>> = {
  equation: '复制公式', table: '复制表格', code: '复制代码块', html: '复制 HTML', callout: '复制 Callout',
};

// CodeMirror keeps existing chart DOM when later paragraphs arrive. Attach
// references to those controls too, without reloading iframes or losing selection.
export function refreshAnswerButtons(root: HTMLElement, source: NonNullable<ReturnType<typeof contextOf>['mathSource']>) {
  const targets = new Map(contentTargets(source.model).targets.map(t => [t.kind + ':' + t.focus.from, t]));
  for (const button of root.querySelectorAll<HTMLButtonElement>('button[data-stream-kind]')) {
    const from = Number(button.dataset.streamStart) + source.from;
    const to = Number(button.dataset.streamEnd) + source.from;
    const block = targets.get(button.dataset.streamKind + ':' + from);
    const id = block && block.focus.to === to && source.model.text.slice(from, to) === liveText.get(button)
      ? block.id : undefined;
    if (id === button.dataset.answerTarget) continue;
    for (const action of liveActions.get(button) ?? []) action.remove();
    delete button.dataset.answerTarget;
    if (!id) continue;
    button.dataset.answerTarget = id;
    const actions = knownReferenceButtons(id);
    button.after(...actions);
    liveActions.set(button, actions);
  }
}
const liveText = new WeakMap<HTMLButtonElement, string>();
const liveActions = new WeakMap<HTMLButtonElement, HTMLButtonElement[]>();

/** Explicit (embed) and implicit (link) copy buttons; fragments do not own the source identity. */
export function referenceButtons(view: EditorView, target: ReferenceTarget): HTMLButtonElement[] {
  const context = contextOf(view);
  if (target.kind === 'code' && context.answerMode) {
    const { from } = target.range();
    const block = view.state.field(blockModel).containers.find(block => block.kind === 'code' && block.from === from);
    if (block?.kind === 'code') target = { ...target, kind: fenceKind(block.language) };
  }
  if (context.answerMode && view.state.readOnly) {
    const source = context.mathSource;
    const { from, to } = target.range();
    const block = source && context.answerMode === 'saved' && contentTargets(source.model).targets.find(t =>
      t.kind === target.kind && t.focus.from === source.from + from && t.focus.to === source.from + to);
    const title = target.kind === 'svg' || target.kind === 'mermaid'
      ? '复制图表' : answerLabels[target.kind] ?? '复制内容';
    const copy = answerCopyButton(view, () => ({ from: block && block.captionRange && source ? block.captionRange.from - source.from : from, to }), title);
    if (context.answerMode === 'preview') {
      copy.dataset.streamKind = target.kind;
      copy.dataset.streamStart = String(from);
      copy.dataset.streamEnd = String(to);
      liveText.set(copy, view.state.sliceDoc(from, to));
    }
    if (!block) return [copy];
    copy.dataset.answerTarget = block.id;
    return [copy, ...knownReferenceButtons(block.id)];
  }
  return context.sourceFragment ? [] : [referenceButton(view, target, true), referenceButton(view, target, false)];
}

/** Top-right controls of a rendered block, revealed with the block's hover like `</>`. */
export function blockControls(view: EditorView, reference?: ReferenceTarget, source?: HTMLButtonElement): HTMLElement {
  const controls = document.createElement('span');
  controls.className = 'cm-block-controls';
  if (reference?.kind === 'code') {
    const block = view.state.field(blockModel).containers.find(b => b.kind === 'code' && b.from === reference!.range().from);
    if (block?.kind === 'code') reference = { ...reference, kind: fenceKind(block.language) };
  }
  if (reference) controls.append(...referenceButtons(view, reference));
  if (source) controls.append(source);
  return controls;
}
