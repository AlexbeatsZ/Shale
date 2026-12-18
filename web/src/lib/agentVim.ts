import { EditorSelection, findClusterBreak } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { Vim } from '@replit/codemirror-vim';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { getActiveNavigationId } from './activeEditor';
import { useVimSettings } from './vimSettings';

type Point = { view: EditorView; pos: number };
const line = ({ view, pos }: Point) => view.state.doc.lineAt(pos);
const before = (a: Point, b: Point) => a.view === b.view ? a.pos < b.pos :
  !!(a.view.dom.compareDocumentPosition(b.view.dom) & Node.DOCUMENT_POSITION_FOLLOWING);
function step(p: Point, forward: boolean) {
  const row = line(p);
  return row.from + findClusterBreak(row.text, p.pos - row.from, forward);
}
function at(view: EditorView, pos: number): Point {
  const row = view.state.doc.lineAt(pos);
  return { view, pos: pos === row.to && row.length ? step({ view, pos }, false) : pos };
}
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
  return at(nearest, nearest.posAtCoords({ x: box.left + 2, y: Math.min(box.bottom - 1, Math.max(box.top + 1, y)) }, false));
}

function vertical(views: EditorView[], p: Point, delta: number) {
  let index = views.indexOf(p.view), row = line(p).number + delta;
  while (row < 1 && index > 0) row += views[--index].state.doc.lines;
  while (row > views[index].state.doc.lines && index + 1 < views.length) row -= views[index++].state.doc.lines;
  const view = views[index], doc = view.state.doc;
  const target = doc.line(Math.max(1, Math.min(doc.lines, row)));
  return at(view, Math.min(target.to, target.from + p.pos - line(p).from));
}

function excerpt(views: EditorView[], { start, end }: ReturnType<typeof span>) {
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
    let head: Point | undefined, anchor: Point | undefined, whole = false;
    let count = '', pending = '';
    const clear = () => {
      if (anchor && root.contains(document.getSelection()?.anchorNode ?? null)) document.getSelection()?.removeAllRanges();
      anchor = head = undefined;
      pending = count = '';
      whole = false;
      root.dataset.vimMode = 'normal';
      root.removeAttribute('data-reader-cursor');
    };
    const focus = () => { clear(); root.focus({ preventScroll: true }); };
    reset.current = focus;
    const draw = () => {
      if (!head) return;
      if (!root.contains(head.view.dom) || head.pos > head.view.state.doc.length) return clear();
      const rect = head.view.coordsAtPos(head.pos);
      if (!rect) { root.removeAttribute('data-reader-cursor'); return; }
      const box = root.getBoundingClientRect();
      root.style.setProperty('--reader-x', rect.left - box.left + 'px');
      root.style.setProperty('--reader-y', rect.top - box.top + root.scrollTop + 'px');
      root.style.setProperty('--reader-h', Math.min(rect.bottom - rect.top, head.view.defaultLineHeight) + 'px');
      root.style.setProperty('--reader-w', head.view.defaultCharacterWidth + 'px');
      root.dataset.readerCursor = '';
    };
    const select = () => {
      root.dataset.vimMode = anchor ? 'visual' : 'normal';
      if (!anchor || !head) return;
      const { start, end } = span(anchor, head, whole);
      const a = start.view.domAtPos(start.pos), b = end.view.domAtPos(end.pos);
      document.getSelection()?.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
    };
    const copy = (event: ClipboardEvent) => {
      if (!anchor || !head || !event.clipboardData || document.activeElement !== root) return;
      const views = messages(root);
      if (!views.includes(anchor.view) || !views.includes(head.view)) return;
      event.clipboardData.setData('text/plain', excerpt(views, span(anchor, head, whole)));
      event.preventDefault();
    };
    const keydown = (event: KeyboardEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || event.defaultPrevented || event.metaKey || event.altKey ||
          event.isComposing || event.keyCode === 229 || ['Shift','Control','Alt','Meta'].includes(event.key)) return;
      const key = event.ctrlKey ? 'Ctrl-' + event.key.toLowerCase() : event.key;
      if (!/^(?:[0-9ghjklwbeyvVG$^Y]|Escape|PageUp|PageDown|Ctrl-[udbf])$/.test(key)) {
        pending = count = ''; return;
      }
      const views = messages(root);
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
      const valid = (p?: Point) => p && views.includes(p.view) && p.pos <= p.view.state.doc.length;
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
      root.focus({ preventScroll: true });
      const initial: Point = head;
      const page = /^(Page|Ctrl-)/.test(key);
      if (page) {
        const forward = ['PageDown','Ctrl-f','Ctrl-d'].includes(key);
        const amount = ['Ctrl-u','Ctrl-d'].includes(key) ? root.clientHeight / 2 : root.clientHeight - 32;
        root.scrollTop += (forward ? 1 : -1) * n * Math.max(1, amount);
        head = pointAt(views, box.top + 20);
      } else if (key === 'g' || key === 'G') {
        const last = views.at(-1)!;
        head = count ? vertical(views, at(views[0], 0), n - 1) :
          key === 'g' ? at(views[0], 0) : at(last, last.state.doc.line(last.state.doc.lines).from);
        if (!count) root.scrollTop = key === 'g' ? 0 : root.scrollHeight;
      } else if (key === 'v' || key === 'V') {
        anchor = anchor && whole === (key === 'V') ? undefined : anchor ?? head;
        whole = key === 'V';
      } else if (key === 'j' || key === 'k') head = vertical(views, head, key === 'j' ? n : -n);
      else if (key === '0' || key === '^' || key === '$') {
        const row = line(head);
        head = at(head.view, key === '$' ? row.to : row.from + (key === '^' ? row.text.match(/^\s*/)![0].length : 0));
      } else if (key === 'y' || key === 'Y') {
        if (!anchor) { anchor = vertical(views, head, n - 1); whole = true; }
      } else {
        const view = head.view;
        for (let i = 0; i < n; i++) {
          const pos = key === 'h' || key === 'l' ? step(head, key === 'l') :
            view.moveByGroup(EditorSelection.cursor(head.pos), key !== 'b').head;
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
      select();
      if (!page && !edge) {
        const rect = head.view.coordsAtPos(head.pos);
        if (rect && rect.top < box.top) root.scrollTop += rect.top - box.top - 12;
        else if (rect && rect.bottom > box.bottom) root.scrollTop += rect.bottom - box.bottom + 12;
      }
      draw();
    };
    const observer = new ResizeObserver(draw);
    observer.observe(root.firstElementChild!);
    root.dataset.vimMode = 'normal';
    root.addEventListener('copy', copy);
    root.addEventListener('keydown', keydown, true);
    root.addEventListener('pointerdown', clear, true);
    root.addEventListener('wheel', clear, { passive: true });
    if (navigation === getActiveNavigationId() && root.querySelector('.agent-md') &&
        !document.activeElement?.closest('.agent-draft, [role=dialog], .settings-overlay, .palette-backdrop')) focus();
    return () => {
      observer.disconnect(); reset.current = undefined;
      root.removeEventListener('copy', copy);
      root.removeEventListener('keydown', keydown, true);
      root.removeEventListener('pointerdown', clear, true);
      root.removeEventListener('wheel', clear);
      clear(); delete root.dataset.vimMode;
    };
  }, [active, log, navigation, vimEnabled, report]);
  return { focus: () => reset.current?.(), enabled: vimEnabled, vimCursorLight, vimCursorDark };
}
