import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getCM, Vim } from '@replit/codemirror-vim';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { getActiveNavigationId } from './activeEditor';
import { useVimSettings } from './vimSettings';
import { at, cellOf, destination, outer, reopen, step, travel, type Direction, type Point } from './tableNavigation';
import { enterVimNormal } from './nativeVim';
import { nativeVimStates, vimAllowsInsert } from './vimState';

const directions: Record<string, Direction> = { ArrowUp: 'k', ArrowDown: 'j', ArrowLeft: 'h', ArrowRight: 'l' };
const line = ({ view, pos }: Point) => view.state.doc.lineAt(pos);
const before = (a: Point, b: Point) => {
  const x = outer(a), y = outer(b);
  return x.view === y.view ? x.pos < y.pos :
    !!(x.view.dom.compareDocumentPosition(y.view.dom) & Node.DOCUMENT_POSITION_FOLLOWING);
};
function span(a: Point, b: Point, whole: boolean) {
  if (before(b, a)) [a, b] = [b, a];
  return { start: { view: a.view, pos: whole ? line(a).from : a.pos },
    end: { view: b.view, pos: whole ? line(b).to : step(b, true) } };
}

// Only the outer MarkdownView of each message. Embedded notes, table cells,
// activity controls and the composer never become a separate stop.
function messages(root: HTMLElement) {
  return [...root.querySelectorAll('.agent-md')].flatMap(body => {
    const dom = body.querySelector<HTMLElement>('.cm-editor');
    const view = dom && EditorView.findFromDOM(dom);
    return view?.state.readOnly ? [view] : [];
  });
}

function pointAt(views: EditorView[], y: number): Point {
  let nearest = views[0], distance = Infinity;
  for (const view of views) {
    const box = view.contentDOM.getBoundingClientRect();
    const gap = Math.max(box.top - y, y - box.bottom, 0);
    if (gap < distance) { distance = gap; nearest = view; }
    if (box.bottom >= y) break;
  }
  const box = nearest.contentDOM.getBoundingClientRect();
  const pos = nearest.posAtCoords({ x: box.left + 2, y: Math.min(box.bottom - 1, Math.max(box.top + 1, y)) }, false);
  return destination(nearest, nearest.state.doc.lineAt(pos).number, 'j') ?? at(nearest, pos);
}

function move(views: EditorView[], p: Point, dir: Direction, count: number) {
  const down = dir === 'j';
  for (let i = 0; i < count; i++) {
    let next = travel(p, dir);
    if (!next && (down || dir === 'k')) {
      let index = views.indexOf(outer(p).view);
      for (;;) {
        const view = views[index += down ? 1 : -1];
        if (!view) break;
        next = destination(view, down ? 1 : view.state.doc.lines, dir);
        if (next) break;
      }
    }
    if (!next) break;
    p = next;
  }
  return p;
}

function excerpt(views: EditorView[], { start, end }: ReturnType<typeof span>) {
  if (start.view === end.view) return start.view.state.sliceDoc(start.pos, end.pos);
  start = outer(start); end = outer(end);
  return views.slice(views.indexOf(start.view), views.indexOf(end.view) + 1).map(view =>
    view.state.sliceDoc(view === start.view ? start.pos : 0, view === end.view ? end.pos : view.state.doc.length)
  ).join('\n\n');
}

async function yank(text: string, whole: boolean, report?: (message: string) => void) {
  const registers = Vim.getRegisterController();
  registers.pushText(undefined, 'yank', text, whole);
  const value = registers.getRegister().toString();
  try { await navigator.clipboard.writeText(value); }
  catch { report?.('已复制到 Vim 寄存器，无法写入系统剪贴板。'); }
}

/** One focus and one Visual range across the independent read-only views.
 * Never feed transcript keys into editable Vim actions, macros or Ex. */
export function useAgentVim(log: RefObject<HTMLDivElement>, active: boolean, navigation: string,
  report?: (message: string) => void) {
  const { vimEnabled, vimCursorLight, vimCursorDark } = useVimSettings();
  const reset = useRef<() => void>();
  useLayoutEffect(() => {
    const root = log.current!;
    if (!active || !vimEnabled) return;
    return installReader(root, report, undefined, false, focus => { reset.current = focus; }, navigation);
  }, [active, log, navigation, vimEnabled, report]);
  return { focus: () => reset.current?.(), enabled: vimEnabled, vimCursorLight, vimCursorDark };
}

export function installReader(root: HTMLElement, report?: (message: string) => void, note?: EditorView,
  live = false, register?: (focus?: () => void) => void, navigation?: string) {
  const list = () => note ? [note] : messages(root);
  const focusTarget = note && !live ? note.contentDOM : root;
  const tag = note && !live ? note.dom : root;
  let head: Point | undefined, anchor: Point | undefined, whole = false;
  let count = '', pending = '';
  const clear = () => {
    if (anchor && root.contains(document.getSelection()?.anchorNode ?? null)) document.getSelection()?.removeAllRanges();
    anchor = head = undefined;
    pending = count = '';
    whole = false;
    if (live) delete tag.dataset.vimMode; else tag.dataset.vimMode = 'normal';
    root.removeAttribute('data-reader-cursor');
  };
  const focus = () => { clear(); focusTarget.focus({ preventScroll: true }); };
  register?.(focus);
  const draw = () => {
    if (!head) return;
    if (!root.contains(head.view.dom) || head.pos > head.view.state.doc.length) return clear();
    const rect = head.view.coordsAtPos(head.pos);
    if (!rect) { root.removeAttribute('data-reader-cursor'); return; }
    const box = root.getBoundingClientRect();
    root.style.setProperty('--reader-x', rect.left - box.left + root.scrollLeft + 'px');
    root.style.setProperty('--reader-y', rect.top - box.top + root.scrollTop + 'px');
    root.style.setProperty('--reader-h', Math.min(rect.bottom - rect.top, head.view.defaultLineHeight) + 'px');
    root.style.setProperty('--reader-w', head.view.defaultCharacterWidth + 'px');
    root.dataset.readerCursor = '';
  };
  const select = () => {
    tag.dataset.vimMode = anchor ? 'visual' : 'normal';
    if (!anchor || !head) return;
    const { start, end } = span(anchor, head, whole);
    const a = start.view.domAtPos(start.pos), b = end.view.domAtPos(end.pos);
    document.getSelection()?.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
  };
  const copy = (event: ClipboardEvent) => {
    if (!anchor || !head || !event.clipboardData || document.activeElement !== focusTarget) return;
    const views = list();
    if (!views.includes(outer(anchor).view) || !views.includes(outer(head).view)) return;
    event.clipboardData.setData('text/plain', excerpt(views, span(anchor, head, whole)));
    event.preventDefault();
  };
  const showCell = (point: Point) => {
    clear();
    head = at(point.view, point.pos);
    tag.dataset.vimMode = 'normal';
    root.focus({ preventScroll: true });
    cellOf(point.view)?.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    draw();
  };
  const leaveCell = (point: Point) => {
    clear();
    note!.focus();
    note!.dispatch({ selection: { anchor: point.pos }, scrollIntoView: true, userEvent: 'select' });
  };
  const keydown = (event: KeyboardEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || event.defaultPrevented || event.metaKey || event.altKey ||
        event.isComposing || event.keyCode === 229 || ['Shift','Control','Alt','Meta'].includes(event.key)) return;
    const key = event.ctrlKey ? 'Ctrl-' + event.key.toLowerCase() : directions[event.key] ?? event.key;
    if (note && live && target !== root) {
      const editor = target.closest<HTMLElement>('.cm-editor');
      const inner = editor && EditorView.findFromDOM(editor);
      if (!inner || target !== inner.contentDOM || event.shiftKey || inner.composing || !inner.state.selection.main.empty ||
          inner.state.selection.ranges.length !== 1) return;
      const cell = cellOf(inner);
      if (inner !== note && (cell?.parent !== note || inner.state.readOnly)) return;
      const normal = !cell && nativeVimStates.get(note)?.mode === 'normal';
      const input = getCM(note)?.state.vim?.inputState;
      if (normal && (input?.keyBuffer.length || input?.operator || input?.prefixRepeat.length || input?.motionRepeat.length)) return;
      const p = { view: inner, pos: inner.state.selection.main.head };
      if (cell && key === 'Escape' && nativeVimStates.has(note)) {
        event.preventDefault(); event.stopPropagation();
        note.focus(); enterVimNormal(note);
        reopen(cell, p.pos, false, showCell);
        return;
      }
      if (event.ctrlKey || (!directions[event.key] && !(normal && /^[hjkl]$/.test(key)))) return;
      if (!cell && !normal && !vimAllowsInsert(note)) return;
      const next = travel(p, key as Direction, !normal, true);
      if (!next) return;
      const to = cellOf(next.view);
      if (to && !normal && !to.edit) return;
      event.preventDefault(); event.stopPropagation();
      if (cell && next.view === inner) {
        inner.dispatch({ selection: { anchor: next.pos }, scrollIntoView: true, userEvent: 'select' });
      } else if (cell) {
        const offset = note.state.doc.length - next.pos;
        note.focus();
        if (to) reopen(to, next.pos, true, showCell);
        else queueMicrotask(() => {
          if (note.hasFocus) leaveCell({view: note, pos: next.pos > cell.to ? note.state.doc.length - offset : next.pos});
        });
      } else if (!to) leaveCell(next);
      else if (normal) showCell(next);
      else to.edit!(next.pos);
      return;
    }
    if (live && note && target === root) {
      if (!head || !root.contains(head.view.dom)) { clear(); note.focus(); return; }
      if ((key === 'i' || key === 'a') && !anchor) {
        const cell = cellOf(head.view);
        if (cell?.edit) {
          event.preventDefault(); event.stopPropagation();
          const pos = key === 'i' ? head.pos : step(head, true);
          clear(); note.focus();
          if (!vimAllowsInsert(note)) Vim.handleKey(getCM(note)!, 'i', 'user');
          cell.edit(pos);
        }
        return;
      }
    }
    if (!/^(?:[0-9ghjklwbeyvVG$^Y]|Escape|PageUp|PageDown|Ctrl-[udbf])$/.test(key)) {
      pending = count = ''; return;
    }
    const views = list();
    if (!views.length || (target !== root && !views.some(view => view.contentDOM === target))) return;
    event.preventDefault(); event.stopPropagation();
    if (key === 'Escape') {
      const saved = head;
      focus();
      head = saved;
      draw();
      return;
    }
    if (/^[0-9]$/.test(key) && (key !== '0' || count)) { count = (count + key).slice(0, 5); return; }
    if (key === 'g' && pending !== 'g') { pending = 'g'; return; }
    const box = root.getBoundingClientRect();
    const valid = (p?: Point) => p && root.contains(p.view.dom) && views.includes(outer(p).view) && p.pos <= p.view.state.doc.length;
    if (!valid(head) || (anchor && !valid(anchor))) { head = anchor = undefined; whole = false; }
    const selection = document.getSelection();
    if (!head) {
      const clicked = views.find(v => v.contentDOM === target);
      head = clicked ? at(clicked, clicked.state.selection.main.head) : pointAt(views, box.top + 20);
      if (key === 'y' && selection && !selection.isCollapsed) {
        const from = views.find(v => v.contentDOM.contains(selection.anchorNode));
        const to = views.find(v => v.contentDOM.contains(selection.focusNode));
        if (from && to) {
          const a = { view: from, pos: from.posAtDOM(selection.anchorNode!, selection.anchorOffset) };
          const b = { view: to, pos: to.posAtDOM(selection.focusNode!, selection.focusOffset) };
          const [start, end] = before(a, b) ? [a, b] : [b, a];
          void yank(excerpt(views, { start, end }), false, report);
          focus();
          selection.removeAllRanges();
          head = start;
          draw();
          return;
        }
      }
    }
    const n = Number(count) || 1, edge = !count && (key === 'g' || key === 'G');
    if (key === 'y' && !anchor && pending !== 'y') { pending = 'y'; return; }
    focusTarget.focus({ preventScroll: true });
    const initial: Point = head;
    const page = /^(Page|Ctrl-)/.test(key);
    if (page) {
      const forward = ['PageDown','Ctrl-f','Ctrl-d'].includes(key);
      const amount = ['Ctrl-u','Ctrl-d'].includes(key) ? root.clientHeight / 2 : root.clientHeight - 32;
      root.scrollTop += (forward ? 1 : -1) * n * Math.max(1, amount);
      head = pointAt(views, box.top + 20);
    } else if (key === 'g' || key === 'G') {
      const last = views.at(-1)!;
      const first = destination(views[0], 1, 'j') ?? at(views[0], 0);
      head = count ? move(views, first, 'j', n - 1) :
        key === 'g' ? first : destination(last, last.state.doc.lines, 'k') ?? at(last, last.state.doc.length);
      if (!count) root.scrollTop = key === 'g' ? 0 : root.scrollHeight;
    } else if (key === 'v' || key === 'V') {
      anchor = anchor && whole === (key === 'V') ? undefined : anchor ?? head;
      whole = key === 'V';
    } else if (/^[hjkl]$/.test(key)) head = move(views, head, key as Direction, n);
    else if (key === '0' || key === '^' || key === '$') {
      const row = line(head);
      head = at(head.view, key === '$' ? row.to : row.from + (key === '^' ? row.text.match(/^\s*/)![0].length : 0));
    } else if (key === 'y' || key === 'Y') {
      if (!anchor) { anchor = move(views, head, 'j', n - 1); whole = true; }
    } else {
      const view = head.view;
      for (let i = 0; i < n; i++) {
        const pos = view.moveByGroup(EditorSelection.cursor(head.pos), key !== 'b').head;
        const next = at(view, key === 'e' && pos > head.pos ? step({ view, pos }, false) : pos);
        if (next.pos === head.pos) break;
        head = next;
      }
    }
    if (key === 'y' || key === 'Y' || pending === 'y') {
      const origin = anchor ?? initial;
      const linewise = whole || !anchor && ['j','k','G'].includes(key);
      const range = span(origin, head, linewise);
      if (!anchor && ['h','l','b','w','0','^'].includes(key))
        range.end = before(origin, head) ? head : origin;
      void yank(excerpt(views, range), linewise, report);
      head = before(origin, head) ? origin : head;
      anchor = undefined;
    }
    pending = count = '';
    if (!anchor) { whole = false; selection?.removeAllRanges(); }
    if (live && note && head.view === note && !anchor) return leaveCell(head);
    cellOf(head.view)?.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    select();
    if (note && !live && !page && !edge && head.view === note && !note.coordsAtPos(head.pos))
      note.dispatch({ effects: EditorView.scrollIntoView(head.pos) });
    if (!page && !edge) {
      const rect = head.view.coordsAtPos(head.pos);
      if (rect && rect.top < box.top) root.scrollTop += rect.top - box.top - 12;
      else if (rect && rect.bottom > box.bottom) root.scrollTop += rect.bottom - box.bottom + 12;
    }
    draw();
  };
  const blur = () => { if (live && head) clear(); };
  if (note) root.addEventListener('scroll', draw, { passive: true });
  root.addEventListener('blur', blur);
  const observer = new ResizeObserver(draw);
  observer.observe(note?.contentDOM ?? root.firstElementChild!);
  if (live) root.tabIndex = -1;
  if (!live) tag.dataset.vimMode = 'normal';
  root.addEventListener('copy', copy);
  root.addEventListener('keydown', keydown, true);
  root.addEventListener('pointerdown', clear, true);
  root.addEventListener('wheel', clear, { passive: true });
  if (!note && navigation === getActiveNavigationId() && root.querySelector('.agent-md') &&
      !document.activeElement?.closest('.agent-draft, [role=dialog], .settings-overlay, .palette-backdrop')) focus();
  return () => {
    root.removeEventListener('blur', blur);
    root.removeEventListener('scroll', draw);
    observer.disconnect(); register?.();
    root.removeEventListener('copy', copy);
    root.removeEventListener('keydown', keydown, true);
    root.removeEventListener('pointerdown', clear, true);
    root.removeEventListener('wheel', clear);
    clear(); delete tag.dataset.vimMode;
    if (live) root.removeAttribute('tabindex');
  };
}
