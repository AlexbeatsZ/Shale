import { EditorSelection, EditorState, Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { initVim } from '@replit/codemirror-vim-core';
import { CodeMirror, getCM, Vim } from '@replit/codemirror-vim';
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
    if (!next || (next.view === p.view && next.pos === p.pos)) break;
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

async function yank(text: string, whole: boolean, report?: (message: string) => void, register?: string, block = false) {
  if (register === '_') return;
  const registers = Vim.getRegisterController();
  registers.pushText(register, 'yank', text, whole, block);
  const value = registers.getRegister().toString();
  try { await navigator.clipboard.writeText(value); }
  catch { report?.('已复制到 Vim 寄存器，无法写入系统剪贴板。'); }
}

// Each reader owns its Vim state, including pending operators, search and marks.
// Only immutable Text is shared with the document. No session, history, writable
// view or application Ex command is reachable from this adapter.
function readerEngine(root: HTMLElement, views: EditorView[], start: Point, focus: HTMLElement,
  update: (p: Point, a?: Point, whole?: boolean, scrolled?: boolean) => void,
  report?: (message: string) => void) {
  const docs = views.map(v => v.state.doc);
  const offsets = [0];
  const doc = docs.reduce((text, next) => {
    offsets.push(text.length + 1);
    return text.append(Text.of(['',''])).append(next);
  });
  const scratch = new EditorView({ state: EditorState.create({ doc, extensions: [
    EditorState.readOnly.of(true), EditorView.editable.of(false), EditorState.allowMultipleSelections.of(true),
    EditorState.transactionFilter.of(tr => tr.docChanged ? [] : tr),
  ] }) });
  const cm = new CodeMirror(scratch);
  const vim = initVim(CodeMirror);
  const state = vim.maybeInitVimState_(cm);
  type Pos = ReturnType<typeof cm.getCursor>;
  const index = (p: Point) => {
    const out = outer(p);
    return offsets[views.indexOf(out.view)] + out.pos;
  };
  const source = (n: number) => {
    let i = offsets.length - 1;
    while (i && offsets[i] > n) i--;
    return { view: views[i], pos: n - offsets[i] };
  };
  let current = start, scrolled = false, panel: HTMLElement | undefined;
  const position = (p: Point) => cm.posFromIndex(index(p));
  const point = (pos: Pos) => {
    const n = cm.indexFromPos(pos);
    if (index(current) === n) return current;
    const p = source(n);
    const cell = cellOf(current.view);
    if (cell && cell.parent === p.view && p.pos >= cell.offset && p.pos <= cell.offset + current.view.state.doc.length)
      return at(current.view, p.pos - cell.offset);
    return at(p.view, p.pos);
  };
  const go = (p: Point) => position(current = p);
  cm.setCursor(position(start));
  const blockRanges = () => state.visualBlock && state.visualMode ? scratch.state.selection.ranges.map(r =>
    ({start: source(r.from), end: source(r.to)})) : undefined;
  const sync = () => {
    const anchor = state.visualMode ? point(state.sel.anchor) : undefined;
    current = point(state.visualMode ? state.sel.head : cm.getCursor());
    update(current, anchor, state.visualLine, scrolled);
    scrolled = false;
  };
  const firstNonblank = (p: Point) => at(p.view, line(p).from + line(p).text.match(/^\s*/)![0].length);
  // Line boundaries in a rendered cell refer to the cell, not its pipe row.
  vim.defineMotion('moveToStartOfLine', (_, pos) => {
    const p = point(pos);
    return go(at(p.view, line(p).from));
  });
  vim.defineMotion('moveToFirstNonWhiteSpaceCharacter', (_, pos) => go(firstNonblank(point(pos))));
  vim.defineMotion('moveToEol', (_, pos, args) => {
    const p = move(views, point(pos), 'j', args.repeat - 1);
    return go(at(p.view, line(p).to));
  });
  vim.defineMotion('moveByLines', (_, pos, args) => {
    const p = move(views, point(pos), args.forward ? 'j' : 'k', args.repeat + (args.repeatOffset ?? 0));
    return go(args.toFirstChar ? firstNonblank(p) : p);
  });
  vim.defineMotion('moveByDisplayLines', (_, pos, args) => {
    let p = point(pos);
    for (let i = 0; i < args.repeat; i++) {
      const next = p.view.moveVertically(EditorSelection.cursor(p.pos), !!args.forward).head;
      const q = p.view.state.doc.lineAt(next).number === line(p).number && next !== p.pos
        ? at(p.view, next) : move(views, p, args.forward ? 'j' : 'k', 1);
      if (q.view === p.view && q.pos === p.pos) break;
      p = q;
    }
    return go(p);
  });
  vim.defineMotion('moveByCharacters', (_, pos, args, _state, input) => {
    const p = point(pos);
    if (input.operator) {
      let end = p;
      for (let i = 0; i < args.repeat; i++) {
        const next = step(end, !!args.forward);
        if (next === end.pos) break;
        end = { view: p.view, pos: next };
      }
      return position(end);
    }
    return go(move(views, p, args.forward ? 'l' : 'h', args.repeat));
  });
  vim.defineMotion('moveToLineOrEdgeOfDocument', (_, _pos, args) => {
    const first = destination(views[0], 1, 'j') ?? at(views[0], 0);
    if (args.repeatIsExplicit) return go(firstNonblank(move(views, first, 'j', args.repeat - 1)));
    const last = views.at(-1)!;
    scrolled = true;
    root.scrollTop = args.forward ? root.scrollHeight : 0;
    return go(firstNonblank(args.forward ? destination(last, last.state.doc.lines, 'k') ?? at(last, last.state.doc.length) : first));
  });
  const screen = (y: number) => pointAt(views, root.getBoundingClientRect().top + y);
  for (const name of ['moveByPage','moveByScroll']) vim.defineMotion(name, (_, _pos, args) => {
    const amount = name === 'moveByPage' ? Math.max(1, root.clientHeight - 32) * args.repeat :
      args.repeatIsExplicit ? args.repeat * current.view.defaultLineHeight : root.clientHeight / 2;
    scrolled = true;
    root.scrollTop += args.forward ? amount : -amount;
    return go(screen(20));
  });
  for (const edge of ['Top','Middle','Bottom']) vim.defineMotion('moveTo' + edge + 'Line', (_, _pos, args) => {
    const inset = 12 + (args.repeat - 1) * current.view.defaultLineHeight;
    return go(screen(edge === 'Top' ? inset : edge === 'Middle' ? root.clientHeight / 2 : root.clientHeight - inset));
  });
  vim.defineAction('scroll', (_, args) => {
    scrolled = true;
    root.scrollTop += (args.forward ? 1 : -1) * current.view.defaultLineHeight * args.repeat;
    const box = root.getBoundingClientRect(), rect = current.view.coordsAtPos(current.pos);
    if (!rect || rect.top < box.top || rect.bottom > box.bottom)
      cm.setCursor(go(screen(args.forward ? 12 : root.clientHeight - 12)));
  });
  vim.defineAction('scrollToCursor', (_, args) => {
    const rect = current.view.coordsAtPos(current.pos);
    if (!rect) return;
    const box = root.getBoundingClientRect();
    scrolled = true;
    root.scrollTop += args.position === 'center' ? (rect.top + rect.bottom - box.top - box.bottom) / 2 :
      args.position === 'bottom' ? rect.bottom - box.bottom : rect.top - box.top;
  });
  for (const name of ['delete','change','yank']) vim.defineOperator(name, (_, args, _ranges, old) => {
    const { main: { from, to }, ranges } = scratch.state.selection;
    const end = args.linewise && to > from && doc.sliceString(to - 1, to) === '\n' ? to - 1 : to;
    const block = !!state.visualBlock;
    const value = block ? ranges.map(r => doc.sliceString(r.from, r.to)).join('\n') :
      args.linewise && cellOf(current.view) && doc.lineAt(from).number === doc.lineAt(end).number
        ? line(current).text : excerpt(views, { start: source(from), end: source(end) });
    void yank(value, !!args.linewise, report, args.registerName ?? undefined, block);
    return state.visualMode ? cm.posFromIndex(from) : old;
  });
  for (const name of ['indentAuto','indent','changeCase','toggleComment','hardWrap','rot13'])
    vim.defineOperator(name, (_, _args, _ranges, old) => old);
  for (const name of ['noop','enterInsertMode','newLineAndEnterInsertMode','paste','replace','replayMacro',
    'enterMacroRecordMode','undo','redo','joinLines','incrementNumberToken','repeatLastEdit'])
    vim.defineAction(name, () => {});
  vim.mapCommand(':', 'action', 'noop', {}, {});
  cm.focus = () => focus.focus({ preventScroll: true });
  cm.scrollIntoView = () => {};
  cm.openNotification = () => () => {};
  cm.openDialog = (template, callback, options) => {
    panel?.remove();
    const bar = panel = document.createElement('div');
    bar.className = 'reader-search';
    bar.append(template);
    root.after(bar);
    const input = bar.querySelector('input')!;
    const close = (value?: string) => {
      if (value !== undefined) { input.value = value; return; }
      input.onblur = null;
      bar.remove();
      panel = undefined;
    };
    input.value = options.value ?? '';
    input.onkeydown = e => {
      options.onKeyDown?.(e, input.value, close);
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        close(); cm.focus(); callback?.(input.value); sync();
      }
      e.stopPropagation();
    };
    input.onkeyup = e => options.onKeyUp?.(e, input.value, close);
    input.onblur = () => close();
    input.focus({ preventScroll: true });
    return close;
  };
  return {
    matches: (next: EditorView[]) => next.length === views.length && next.every((v, i) => v === views[i] && docs[i] === v.state.doc),
    operator: () => state.inputState.operator,
    blockRanges,
    handle(event: KeyboardEvent, override?: string) {
      const key = override ?? vim.vimKeyFromEvent(event, state);
      if (!key) return;
      vim.handleKey(cm, key, 'user');
      sync();
    },
    destroy() { panel?.querySelector('input')?.blur(); panel?.remove(); scratch.destroy(); },
  };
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
  let engine: ReturnType<typeof readerEngine> | undefined;
  let blockMark: Highlight | undefined;
  let useViewport = false;
  const clearBlock = () => {
    if (blockMark && CSS.highlights.get('reader-block') === blockMark) CSS.highlights.delete('reader-block');
    blockMark = undefined;
  };
  const clear = () => {
    if (anchor && root.contains(document.getSelection()?.anchorNode ?? null)) document.getSelection()?.removeAllRanges();
    anchor = head = undefined;
    clearBlock();
    useViewport = false;
    engine?.destroy(); engine = undefined;
    whole = false;
    if (live) delete tag.dataset.vimMode; else tag.dataset.vimMode = 'normal';
    root.removeAttribute('data-reader-cursor');
  };
  const focus = () => { clear(); focusTarget.focus({ preventScroll: true }); };
  register?.(focus);
  const draw = () => {
    if (!head) return;
    if (!root.contains(head.view.contentDOM) || head.pos > head.view.state.doc.length) return clear();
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
    clearBlock();
    if (!anchor || !head) return;
    const ranges = engine?.blockRanges();
    if (ranges && typeof Highlight !== 'undefined') {
      blockMark = new Highlight();
      for (const {start, end} of ranges) {
        const range = new Range();
        const a = start.view.domAtPos(start.pos), b = end.view.domAtPos(end.pos);
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
        blockMark.add(range);
      }
      CSS.highlights.set('reader-block', blockMark);
    }
    const { start, end } = ranges?.[0] ?? span(anchor, head, whole);
    const a = start.view.domAtPos(start.pos), b = end.view.domAtPos(end.pos);
    document.getSelection()?.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
  };
  const copy = (event: ClipboardEvent) => {
    if (!anchor || !head || !event.clipboardData || document.activeElement !== focusTarget) return;
    const views = list();
    if (!views.includes(outer(anchor).view) || !views.includes(outer(head).view)) return;
    const block = engine?.blockRanges();
    event.clipboardData.setData('text/plain', block ? block.map(r => excerpt(views, r)).join('\n') : excerpt(views, span(anchor, head, whole)));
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
    if (!(target instanceof HTMLElement) || event.defaultPrevented || (event.metaKey && event.key !== 'x') || event.altKey ||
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
      if (!head || !root.contains(head.view.contentDOM)) { clear(); note.focus(); return; }
      if ((key === 'i' || key === 'a') && !anchor && !engine?.operator()) {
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
    const views = list();
    if (!views.length || (target !== root && !views.some(view => view.contentDOM === target))) return;
    if (event.key === 'Tab' || (event.ctrlKey && !['[',']'].includes(event.key) && !/^[rudfbeyoivaxcq]$/i.test(event.key))) return;
    const cut = (event.metaKey || event.ctrlKey) && event.key === 'x';
    if (event.ctrlKey && event.key === 'c' && !document.getSelection()?.isCollapsed) return;
    event.preventDefault(); event.stopPropagation();
    if (engine && !engine.matches(views)) clear();
    const box = root.getBoundingClientRect();
    const valid = (p?: Point) => p && root.contains(p.view.contentDOM) && views.includes(outer(p).view) && p.pos <= p.view.state.doc.length;
    if (head && (!valid(head) || (anchor && !valid(anchor)))) clear();
    const selection = document.getSelection();
    if (!head) {
      const clicked = views.find(v => v.contentDOM === target);
      head = clicked && !useViewport ? at(clicked, clicked.state.selection.main.head) : pointAt(views, box.top + 20);
      useViewport = false;
      if ((cut || /^[ydcx]$/.test(key)) && selection && !selection.isCollapsed) {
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
    focusTarget.focus({ preventScroll: true });
    engine ??= readerEngine(root, views, head, focusTarget, render, report);
    engine.handle(event, cut ? (anchor ? 'y' : 'Y') : undefined);
  };
  function render(next: Point, origin?: Point, linewise = false, scrolled = false) {
    head = next; anchor = origin; whole = linewise;
    const box = root.getBoundingClientRect();
    if (!anchor) document.getSelection()?.removeAllRanges();
    if (live && note && head.view === note && !anchor) return leaveCell(head);
    cellOf(head.view)?.element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    select();
    if (note && !live && !scrolled && head.view === note && !note.coordsAtPos(head.pos))
      note.dispatch({ effects: EditorView.scrollIntoView(head.pos) });
    if (!scrolled) {
      const rect = head.view.coordsAtPos(head.pos);
      if (rect && rect.top < box.top) root.scrollTop += rect.top - box.top - 12;
      else if (rect && rect.bottom > box.bottom) root.scrollTop += rect.bottom - box.bottom + 12;
    }
    draw();
  };
  const wheel = () => {
    if (anchor || live) return;
    clear(); useViewport = true;
  };
  const blur = () => { if (live && head) clear(); };
  if (note) root.addEventListener('scroll', draw, { passive: true });
  root.addEventListener('blur', blur);
  const observer = new ResizeObserver(draw);
  observer.observe(note?.contentDOM ?? root.firstElementChild!);
  if (live) root.tabIndex = -1;
  if (!live) {
    tag.dataset.vimMode = 'normal';
    tag.dataset.vimReader = '';
  }
  root.addEventListener('copy', copy, true);
  root.addEventListener('keydown', keydown, true);
  root.addEventListener('pointerdown', clear, true);
  root.addEventListener('wheel', wheel, { passive: true });
  if (!live && navigation && navigation === getActiveNavigationId() && (note || root.querySelector('.agent-md')) &&
      root.getClientRects().length && !document.activeElement?.closest('input, textarea, .agent-draft, [role=dialog], .settings-overlay, .palette-backdrop')) {
    focus();
    if (note) {
      head = at(note, note.state.selection.main.head);
      draw();
    }
  }
  return () => {
    root.removeEventListener('blur', blur);
    root.removeEventListener('scroll', draw);
    observer.disconnect(); register?.();
    root.removeEventListener('copy', copy, true);
    root.removeEventListener('keydown', keydown, true);
    root.removeEventListener('pointerdown', clear, true);
    root.removeEventListener('wheel', wheel);
    clear(); delete tag.dataset.vimMode; delete tag.dataset.vimReader;
    if (live) root.removeAttribute('tabindex');
  };
}
