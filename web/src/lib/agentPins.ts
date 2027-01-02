import { boardPagePin, getBoardSelectionPin } from './boardPin';
import { isBoard } from './board';
import { agentPage, agentPinLimit, type AgentPin } from '@shale/markdown-core';
import type { EditorView } from '@codemirror/view';
import { agentTitle } from './agentTabs';
import { documents } from './documents';
import { captureMcpContextTarget, type CapturedMcpTarget } from './review/client';

export { agentPinLimit as pinLimit } from '@shale/markdown-core';
export type Pin = AgentPin;
export const isBoardPin = (pin: Pin) => pin.kind === 'board';
export function pinError(pin: Pin) {
  if (!pin.text.trim()) return '请选择非空内容。';
  if (!isBoardPin(pin) && pin.text.length > agentPinLimit) return '引用超过 ' + agentPinLimit + ' 字，请缩小选区。';
}
export const samePin = (a: Pin, b: Pin) => a.path === b.path && a.text === b.text &&
  a.selection === b.selection && a.label === b.label && a.kind === b.kind && JSON.stringify(a.ranges) === JSON.stringify(b.ranges);

// MathJax draws glyphs as paths. Preserve the TeX of selected equations without
// including copy buttons, equation numbers or the rest of the message source.
export function selectedMessageText(selection: Selection, body: Element) {
  const range = selection.getRangeAt(0);
  if (![...body.querySelectorAll('.cm-math-rendered')].some(node => range.intersectsNode(node)))
    return selection.toString();
  const fragment = range.cloneContents();
  for (const formula of fragment.querySelectorAll('.cm-math-rendered')) {
    const tex = formula.querySelector('[data-mathjax-version]')?.getAttribute('aria-label');
    const mark = formula.classList.contains('math-block') ? '$$' : '$';
    if (tex) formula.replaceWith(mark + tex + mark);
  }
  fragment.querySelectorAll('.cm-block-controls, button, style, script').forEach(node => node.remove());
  fragment.querySelectorAll('.cm-line:not(:last-child)').forEach(line => line.append('\n'));
  return fragment.textContent ?? '';
}

// Message fragments deliberately do not register as the active note editor.
// Only the selection inside one message body is eligible, never the page.
function messagePin(selection: Selection, body: Element): Pin | undefined {
  const root = body.closest<HTMLElement>('[data-agent-page]');
  const path = root?.dataset.agentPath;
  if (!path || !selection.focusNode || !body.contains(selection.focusNode)) return;
  const doc = documents.get(path);
  const page = doc && agentPage(doc.analysis);
  if (!doc || !page?.id || page.id !== root.dataset.agentPage) return;
  const article = body.closest<HTMLElement>('.agent-message, .agent-turn-live');
  if (!article) return;
  const question = article.classList.contains('user');
  let turn = 0;
  for (const message of page.messages) {
    if (message.role === 'user') turn++;
    if (message.id === article.dataset.messageId) break;
  }
  const text = selectedMessageText(selection, body);
  if (!text.trim()) return;
  const label = agentTitle(path) + '（第 ' + turn + ' 轮' + (question ? '提问' : '回答') + '）';
  return { path, label, text, selection: true, version: doc.snapshot.version, agentId: page.id };
}

export function capturePin(view?: EditorView, target?: CapturedMcpTarget): Pin | undefined {
  const selection = document.getSelection();
  if (selection?.anchorNode && !selection.isCollapsed) {
    const start = selection.anchorNode;
    const element = start instanceof Element ? start : start.parentElement;
    const body = element?.closest('.agent-md');
    if (body) return !view || view.dom.contains(start) ? messagePin(selection, body) : undefined;
    if (element?.closest('.agent-page')) return;
  }
  if (view) {
    if (view.dom.closest('.agent-page')) return;
    if (view.state.readOnly && (!selection?.anchorNode || selection.isCollapsed || !view.dom.contains(selection.anchorNode)
      || !selection.focusNode || !view.dom.contains(selection.focusNode))) return;
  } else if (document.activeElement?.closest('.agent-page')) return;
  return captureNotePin(target ?? captureMcpContextTarget());
}

function captureNotePin(target: CapturedMcpTarget): Pin | undefined {
  const doc = documents.get(target.path);
  if (!doc || !/\.(md|markdown|board)$/i.test(target.path)) return;
  const { text, version } = doc.snapshot;
  if (isBoard(text)) {
    const picked = getBoardSelectionPin(target.path, version);
    if (picked) return picked;
    if (!target.selections.length) return boardPagePin(target.path, version);
  }
  if (!isBoard(text) && agentPage(doc.analysis)) return;
  const selection = target.selections.length > 0;
  let label = target.path.split('/').at(-1)!;
  if (selection) {
    const first = target.selections[0];
    if (first.from && first.to && target.selections.length === 1) {
      const lines = text.split('\n');
      const offset = lines.slice(0, first.from.line - 1).reduce((n, line) => n + line.length + 1, first.from.ch);
      const paragraphs = doc.analysis.nodes.filter(n => n.name === 'Paragraph');
      const index = paragraphs.findIndex(n => n.from <= offset && offset < n.to);
      label += index >= 0 && first.from.line === first.to.line ? '（第 ' + (index + 1) + ' 段）'
        : '（行 ' + first.from.line + '–' + first.to.line + '）';
    } else label += target.selections.length > 1 ? '（' + target.selections.length + ' 处选区）' : '（选区）';
  }
  const ranges = target.selections.flatMap(({ from, to, text }) => from && to ? [{ from, to, length: text.length }] : []);
  return { path: target.path, label, version, selection, ranges: ranges.length ? ranges : undefined, text: selection ? target.selections.map(s => s.text).join('\n\n') : text };
}
