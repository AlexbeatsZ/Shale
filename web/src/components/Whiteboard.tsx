import { getActiveNavigationId, subscribeActiveNavigation } from '../lib/activeEditor';
import { useSyncExternalStore } from 'react';
import { useBoardPenKeys, type PenPhase } from '../lib/boardPenKeys';
import BoardToolOptions, { optionNames, type OptionTool } from './BoardToolOptions';
import type { BoardTools } from '../../../server/src/contracts/uiSettings';
import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { HeadingRail } from './HeadingNav';
import { useBoardDragCopyModifier, useBoardTools, useHeadingLimit } from '../lib/documentViewSettings';
import PageTabNav from './PageTabNav';
import { extractMetadata, type DocumentSession, type SourceChange } from '@shale/markdown-core';
import type { RenderContext } from '../lib/renderContext';
import { nativeVimDisabled } from '../lib/nativeVim';
import {
  isBoard, boardBlocks, boardReader, blockLine, cell, editBlock, fragment, inkLine, inside,
  enclosesInk, moved, scaled, snap, type BoardItem, type Block, pointerAction, rectangle,
} from '../lib/board';
import {
  copyBoardItems, duplicateBoardItems, hasBoardClipboard, materializeItems, pasteBoardItems, pastePlainTextBlock,
} from '../lib/boardClipboard';
import { boardTransform } from '../lib/boardTransform';
import { useBoardToolbar } from '../lib/useBoardToolbar';
import { BoardScene } from '../lib/boardScene';
import { boardContact } from '../lib/boardContact';
import { BoardEraser } from '../lib/boardEraser';
import {
  brushFor, drawInk, drawStoredInk, HoldToStraighten, inkColorFor, isDarkCssColor,
  intersectsInk, maxPenRadius, penWidth, PressureDwell, quantize, unitsPerMm, type Point,
} from '../lib/boardInk';
import { host as nativeHost } from '../lib/host';
import { isAndroid } from '../lib/platform';
import { watchCanvasColor } from '../lib/mediaFilter';
import { boardPin, setBoardSelectionPin } from '../lib/boardPin';
import { useStore } from '../lib/store';
import { useBoardPaper } from '../lib/useBoardPaper';
import MarkdownView from './MarkdownView';
import Icon from './Icon';
import '../styles/whiteboard.css';

const tools = { pencil: '钢笔', eraser: '橡皮', lasso: '套索', hand: '抓手', type: '插入文本块', space: '插入空白空间' };
type Tool = keyof typeof tools;
type Camera = { x: number; y: number; z: number };
type ScaleHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
type ScaleState = {
  handle: ScaleHandle;
  anchorX: number;
  anchorY: number;
  startBox: { x: number; y: number; right: number; bottom: number };
  sx: number;
  sy: number;
};
type Gesture = {
  action: Tool | 'move' | 'resize' | 'scale' | 'direct';
  direct: boolean;
  secondary: boolean;
  dragged: boolean;
  pointer: number;
  origin: Point;
  points: Point[];
  base?: string;
  sweep?: Point[];
  pen?: boolean;
  tailEraser?: boolean;
  copying?: boolean;
  downAt: number;
  tools: BoardTools;
  pressure?: PressureDwell;
  nativeToken?: number;
  outline?: string;
  eraser?: BoardEraser;
  camera: Camera;
  dragAnchor: Point;
  dragCamera: Camera;
  dragZooming: boolean;
  scaleState?: ScaleState;
  ids: Set<string>;
  dx: number;
  dy: number;
  hold: HoldToStraighten;
};

let nextInkToken = 0;
// Mojian parity: pressure-erase armed state persists across board switches in the session.
let pressureEraseArmed = false;

function endNative(m: Gesture | null, commit = false) {
  if (m?.nativeToken === undefined) return;
  void nativeHost.boardInk({ token: m.nativeToken, commit }).catch(() => {});
  m.nativeToken = undefined;
}

const extensions = [nativeVimDisabled.of(true)];
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const DIAGONAL_ZOOM_RATE = 1 / (240 * Math.SQRT2);
const SCALE_HANDLES: ScaleHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

function zoom(c: Camera, z: number, x: number, y: number): Camera {
  z = Math.min(64, Math.max(0.5, z));
  if (z === c.z) return c;
  return { x: x - (x - c.x) * z / c.z, y: y - (y - c.y) * z / c.z, z };
}

function parseRgb24(css: string): number {
  const hex = css.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) return parseInt(hex[1], 16);
  const rgb = css.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgb[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgb[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgb[3]))));
    return (r << 16) | (g << 8) | b;
  }
  return 0x1b1b1f;
}

function fitCanvas(canvas: HTMLCanvasElement, c: Camera) {
  const ratio = Math.min(3, devicePixelRatio);
  const w = Math.ceil(canvas.clientWidth * ratio), h = Math.ceil(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d')!;
  // Also discard alpha, transforms and dash patterns left by selection feedback.
  ctx.reset();
  ctx.setTransform(c.z * ratio, 0, 0, c.z * ratio, c.x * ratio, c.y * ratio);
  ctx.fillStyle = ctx.strokeStyle = getComputedStyle(canvas).color;
  return ctx;
}

function bounds(items: BoardItem[], ids: Set<string>, textRight: (block: Block) => number, textBottom: (block: Block) => number) {
  if (!ids.size) return null;
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const item of items) if (ids.has(item.id)) {
    x = Math.min(x, item.x); y = Math.min(y, item.y);
    right = Math.max(right, item.kind === 'text' ? textRight(item) : item.right);
    bottom = Math.max(bottom, item.kind === 'text' ? textBottom(item) : item.bottom);
  }
  return x === Infinity ? null : { x, y, right, bottom };
}

function computeScaleFactors(state: ScaleState, worldPoint: Point): { sx: number; sy: number } {
  const { handle, anchorX, anchorY, startBox } = state;
  const origW = Math.max(8, startBox.right - startBox.x);
  const origH = Math.max(8, startBox.bottom - startBox.y);
  let sx = 1, sy = 1;
  if (handle.includes('e')) sx = Math.max(0.15, (worldPoint.x - anchorX) / origW);
  else if (handle.includes('w')) sx = Math.max(0.15, (anchorX - worldPoint.x) / origW);
  if (handle.includes('s')) sy = Math.max(0.15, (worldPoint.y - anchorY) / origH);
  else if (handle.includes('n')) sy = Math.max(0.15, (anchorY - worldPoint.y) / origH);
  return { sx, sy };
}

function initScaleState(handle: ScaleHandle, box: { x: number; y: number; right: number; bottom: number }): ScaleState {
  const anchorX = handle.includes('w') ? box.right : handle.includes('e') ? box.x : (box.x + box.right) / 2;
  const anchorY = handle.includes('n') ? box.bottom : handle.includes('s') ? box.y : (box.y + box.bottom) / 2;
  return { handle, anchorX, anchorY, startBox: { ...box }, sx: 1, sy: 1 };
}

export default function Whiteboard({ doc, context, active, readOnly }: {
  doc: DocumentSession; context: RenderContext; active?: boolean; readOnly: boolean;
}) {
  const snapshot = doc.snapshot;
  const root = useRef<HTMLDivElement>(null), paper = useRef<HTMLCanvasElement>(null), overlay = useRef<HTMLCanvasElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scene = useMemo(() => new BoardScene(), [doc]);
  const reader = useMemo(boardReader, [doc]);
  const model = useMemo(() => {
    try { return { items: reader(snapshot.text) }; }
    catch (e) { return { items: [] as BoardItem[], error: String(e) }; }
  }, [reader, snapshot.text]);
  const { items } = model;
  const [tool, setTool] = useState<Tool>('pencil');
  const { tools: prefs, update, error: toolError, flush } = useBoardTools();
  const dragCopyModifier = useBoardDragCopyModifier();
  const settingsOpen = useStore(state => state.settingsOpen);
  const zoomLocked = useStore(state => state.boardZoomLocked);
  const setLocked = useStore(state => state.setBoardZoomLocked);
  const locked = zoomLocked;
  const [options, setOptions] = useState<OptionTool>();
  const [hover, setHover] = useState<number>();
  const [penHover, setPenHover] = useState<Point>();
  const [zoomToastVisible, setZoomToastVisible] = useState(false);
  const zoomToastTimer = useRef<number>();
  const pressureTimer = useRef<number>();
  const longPressTimer = useRef<number>();
  const longPressTriggered = useRef(false);
  const [wheeling, setWheeling] = useState(false);
  const [cam, setCamera] = useState<Camera>(() => useStore.getState().boardCameras[doc.id] ?? { x: 0, y: 0, z: 1 });
  const camRef = useRef(cam);
  camRef.current = cam;
  const [selected, select] = useState(new Set<string>());
  const [editing, setEditing] = useState('');
  const [draftFromTouch, setDraftFromTouch] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0, font: 16 });
  const [darkPaper, setDarkPaper] = useState(false);
  const { bar, edge, horizontal, collapsed, compact, handle } = useBoardToolbar(root, size.w, size.h, options, readOnly, () => setOptions(undefined));
  const blocks = boardBlocks(items);
  const [themeVersion, repaint] = useState(0);
  const [revision, redraw] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  const penPoint = useRef<Point>();
  const lastClickWorld = useRef<{ x: number; y: number }>();
  const secondaryPen = useRef<{ preview?: Gesture }>();
  const pendingInk = useRef<Gesture[]>([]);
  const handoff = useRef<Gesture[]>([]);
  const spaceKey = useRef(false);
  const [draft, setDraft] = useState<Block>();
  const [caret, setCaret] = useState<{ x: number; y: number }>();
  const activeView = useSyncExternalStore(subscribeActiveNavigation, getActiveNavigationId);
  const clearEdit = () => { setEditing(''); setDraft(undefined); setCaret(undefined); setDraftFromTouch(false); };
  const touches = useRef(new Map<number, Point>());
  const navGuard = useRef(false);
  const timer = useRef<number>(), frame = useRef<number>();
  const eraseFrame = useRef<number>();
  const pinch = useRef<ReturnType<typeof boardTransform>>();
  const transformFrame = useRef<number>();
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const showZoomToast = () => {
    setZoomToastVisible(true);
    clearTimeout(zoomToastTimer.current);
    zoomToastTimer.current = window.setTimeout(() => setZoomToastVisible(false), 3500);
  };

  function cancelLongPress() {
    clearTimeout(longPressTimer.current);
    longPressTimer.current = undefined;
  }

  function cancelTransform() {
    if (transformFrame.current !== undefined) cancelAnimationFrame(transformFrame.current);
    transformFrame.current = undefined;
    pinch.current = undefined;
  }

  function applyTransform() {
    transformFrame.current = undefined;
    if (!pinch.current || touches.current.size < 2) return;
    const [a, b] = touches.current.values();
    const delta = pinch.current(a, b, !lockedRef.current);
    if (!delta) return;
    if (delta.pinchAttempted || delta.factor !== 1) showZoomToast();
    const { from, to, factor } = delta;
    if (from === to && factor === 1) return;
    setCamera(camera => {
      const next = zoom(camera, camera.z * factor, from.x, from.y);
      return { ...next, x: next.x + to.x - from.x, y: next.y + to.y - from.y };
    });
  }

  const disabled = !!(snapshot.locked || readOnly || model.error);
  // Mojian parity: tail eraser does not switch toolbar highlight; only pressure/tool eraser highlights eraser.
  const current = disabled ? 'hand'
    : secondaryPen.current ? 'lasso'
      : gesture.current?.action === 'eraser' && !gesture.current.tailEraser ? 'eraser'
        : tool;
  const ctx = useMemo(() => ({ ...context, sourceFragment: true, renameTitle: undefined }), [context]);
  const g = gesture.current ?? secondaryPen.current?.preview;
  const textItems = useMemo(() => (draft ? [...blocks, draft] : blocks).map(i => ({ block: i, display: fragment(snapshot, i.source) })), [blocks, snapshot, draft]);

  function refresh() {
    if (frame.current === undefined) frame.current = requestAnimationFrame(() => {
      frame.current = undefined; redraw(n => n + 1);
    });
  }
  function stopEraseFrame() {
    if (eraseFrame.current !== undefined) cancelAnimationFrame(eraseFrame.current);
    eraseFrame.current = undefined;
  }
  function cancel(completing = false) {
    stopEraseFrame();
    cancelLongPress();
    if (gesture.current) boardContact.delete(gesture.current);
    if (!completing && gesture.current?.eraser && gesture.current.ids.size) repaint(v => v + 1);
    if (!completing) endNative(gesture.current);
    clearTimeout(timer.current); clearTimeout(pressureTimer.current); gesture.current = null; refresh();
  }
  function reset() {
    secondaryPen.current = undefined;
    navGuard.current = false;
    setHover(undefined); setPenHover(undefined); setOptions(undefined); spaceKey.current = false;
    cancel(); touches.current.clear(); cancelTransform();
  }

  // Per-document camera restore on doc switch & debounced persistence.
  useEffect(() => {
    const saved = useStore.getState().boardCameras[doc.id] ?? { x: 0, y: 0, z: 1 };
    setCamera(saved);
    select(new Set());
    clearEdit();
    reset();
  }, [doc]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      useStore.getState().rememberBoardCamera(doc.id, cam);
    }, 200);
    return () => clearTimeout(id);
  }, [doc.id, cam]);

  // Publish active whiteboard selection pin to AgentPage's pin candidate.
  useEffect(() => {
    if (active === false || !selected.size) {
      setBoardSelectionPin(doc.id, undefined);
      return;
    }
    const picked = items.filter(item => selected.has(item.id));
    setBoardSelectionPin(doc.id, picked.length ? boardPin(doc.id, snapshot.version, picked) : undefined);
    return () => setBoardSelectionPin(doc.id, undefined);
  }, [active, doc.id, snapshot.version, items, selected]);

  useEffect(() => {
    if (active === false) { reset(); clearEdit(); return; }
    const pulse = () => {
      if (!document.hidden && root.current?.clientWidth) window.dispatchEvent(new Event('shale-board-active'));
      else reset();
    };
    const interval = window.setInterval(pulse, 5000);
    pulse();
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', pulse);
    return () => {
      flushInk(true);
      scene.clear();
      cancelTransform();
      stopEraseFrame();
      cancelLongPress();
      clearTimeout(zoomToastTimer.current);
      if (gesture.current) boardContact.delete(gesture.current);
      endNative(gesture.current);
      for (const stroke of handoff.current.splice(0)) endNative(stroke);
      clearTimeout(timer.current); clearTimeout(pressureTimer.current); clearInterval(interval);
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
      window.removeEventListener('blur', reset); document.removeEventListener('visibilitychange', pulse);
    };
  }, [active, doc]);

  useLayoutEffect(() => {
    if (disabled || settingsOpen) reset();
    if (disabled) { clearEdit(); select(new Set()); }
  }, [disabled, settingsOpen]);

  useLayoutEffect(() => {
    const el = root.current!;
    const updatePaperTone = () => {
      setDarkPaper(isDarkCssColor(getComputedStyle(el).backgroundColor));
      repaint(v => v + 1);
    };
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight, font: parseFloat(getComputedStyle(el).fontSize) }));
    observer.observe(el); observer.observe(el.querySelector('.board-em')!);
    updatePaperTone();
    const stopColor = watchCanvasColor(paper.current!, updatePaperTone);
    return () => { observer.disconnect(); stopColor(); };
  }, []);

  useEffect(() => {
    const host = root.current!;
    let settle: number | undefined;
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.board-tools,.board-options')) return;
      e.preventDefault();
      if (gesture.current || (!e.deltaY && !e.deltaX)) return;
      setWheeling(true);
      clearTimeout(settle);
      settle = window.setTimeout(() => setWheeling(false), 100);
      const rect = host.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(200, host.clientHeight) : 1;
      if (e.ctrlKey || e.metaKey) {
        showZoomToast();
        if (lockedRef.current) return;
        // Discrete mouse wheel notches (~100-120px or line mode) step by ~1.12x (Mojian parity);
        // smooth trackpad pinch (small pixel deltas) scales continuously with clamping.
        const rawDelta = e.deltaY * unit;
        const discrete = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 40;
        const factor = discrete
          ? 1.12 ** (-Math.sign(rawDelta) * Math.min(3, Math.max(1, Math.round(Math.abs(rawDelta) / 100))))
          : Math.exp(Math.max(-0.5, Math.min(0.5, -rawDelta * 0.008)));
        setCamera(c => zoom(c, c.z * factor, e.clientX - rect.left, e.clientY - rect.top));
      } else if (e.shiftKey && !e.deltaX) setCamera(c => ({ ...c, x: c.x - e.deltaY * unit }));
      else setCamera(c => ({ ...c, x: c.x - e.deltaX * unit, y: c.y - e.deltaY * unit }));
    };
    host.addEventListener('wheel', wheel, { passive: false });
    const restore = () => { scene.clear(); repaint(v => v + 1); };
    const canvas = paper.current!;
    canvas.addEventListener('contextrestored', restore);
    return () => {
      host.removeEventListener('wheel', wheel);
      canvas.removeEventListener('contextrestored', restore);
      clearTimeout(settle);
    };
  }, [scene]);

  const c = { ...cam, z: cam.z * size.font / cell };
  const selection = useMemo(() => bounds(items, selected, textRight, bottom), [items, selected, cam.z, size.font, revision]);
  const sheet = useBoardPaper(snapshot.id, items, content, g?.action === 'resize' || g?.action === 'scale');
  const baseline = g?.action === 'space' ? snap(g.points[0].y)
    : current === 'space' && !g && hover !== undefined ? snap((hover - c.y) / c.z) : undefined;
  const rectLasso = (m: Gesture) => m.action === 'direct' || m.action === 'lasso' && !m.secondary && m.tools.rectangle;
  const offset = (item: BoardItem) => g?.ids.has(item.id) && (g.action === 'move' && !g.copying || g.action === 'space') ? g : { dx: 0, dy: 0 };

  const moving = wheeling || g?.action === 'hand' || !!pinch.current;
  const preview = g && ['move', 'space', 'scale'].includes(g.action) ? revision : -1;

  useLayoutEffect(() => {
    scene.sync(items);
    const dry = fitCanvas(paper.current!, c);
    if (active === false || !size.w || !size.h) scene.clear();
    else if (preview < 0 && !g?.eraser && items.length >= 128) scene.draw(dry, moving, darkPaper);
    else for (const item of items) {
      if (item.kind !== 'ink' || (g?.action === 'eraser' && g.ids.has(item.id))) continue;
      const isScaling = g?.action === 'scale' && g.scaleState && g.ids.has(item.id);
      const isCopying = g?.action === 'move' && g.copying && g.ids.has(item.id);
      const { dx, dy } = offset(item);
      const margin = maxPenRadius(item.brush) * 2 * c.z;
      const drawOne = (tx: number, ty: number, scale?: ScaleState) => {
        dry.save();
        if (item.color) dry.fillStyle = inkColorFor(item.color, darkPaper);
        if (scale) {
          dry.translate(scale.anchorX, scale.anchorY);
          dry.scale(scale.sx, scale.sy);
          dry.translate(-scale.anchorX, -scale.anchorY);
        } else {
          if ((item.right + tx) * c.z + c.x < -margin || (item.bottom + ty) * c.z + c.y < -margin ||
              (item.x + tx) * c.z + c.x > size.w + margin || (item.y + ty) * c.z + c.y > size.h + margin) {
            dry.restore();
            return;
          }
          dry.translate(tx, ty);
        }
        drawStoredInk(dry, item);
        dry.restore();
      };
      if (isScaling) {
        drawOne(0, 0, g.scaleState);
      } else if (isCopying) {
        drawOne(0, 0);
        dry.save();
        dry.globalAlpha = 0.85;
        drawOne(g.dx, g.dy);
        dry.restore();
      } else {
        drawOne(dx, dy);
      }
    }
    for (const stroke of handoff.current.splice(0)) endNative(stroke, true);
  }, [items, cam, size, preview, active, themeVersion, moving, scene, darkPaper]);

  useLayoutEffect(() => {
    if (g?.eraser && g.base === snapshot.text) g.eraser.repaint(paper.current!.getContext('2d')!, darkPaper);
  }, [revision, g, snapshot.version, darkPaper]);

  useLayoutEffect(() => {
    const wet = fitCanvas(overlay.current!, c);
    // Render subtle pen hover dot when hovering in pencil mode on desktop.
    if (!g && penHover && current === 'pencil' && !disabled && !editing) {
      const hoverWorld = world(penHover);
      const color = prefs.color === 'auto' ? getComputedStyle(paper.current!).color : inkColorFor(prefs.color, darkPaper);
      wet.fillStyle = color;
      wet.beginPath();
      wet.arc(hoverWorld.x, hoverWorld.y, Math.max(2.25 / c.z, penWidth(brushFor(prefs)) / 2), 0, Math.PI * 2);
      wet.fill();
      return;
    }
    if (!g) return;
    const p = g.points, first = p[0], last = p[p.length - 1];
    if (g.action === 'pencil') {
      if (g.nativeToken !== undefined) return;
      wet.fillStyle = g.tools.color === 'auto' ? getComputedStyle(paper.current!).color : inkColorFor(g.tools.color, darkPaper);
      drawInk(wet, g.hold.snapped ? [first, last] : p, g.hold.snapped, brushFor(g.tools));
      return;
    }
    wet.fillStyle = wet.strokeStyle = getComputedStyle(overlay.current!).color;
    wet.lineWidth = 1.5 / c.z; wet.setLineDash([5 / c.z, 4 / c.z]); wet.beginPath();
    if ((g.action === 'lasso' && (g.dragged || g === secondaryPen.current?.preview)) || (g.action === 'direct' && g.dragged)) {
      for (const point of rectLasso(g) ? rectangle(first, last) : p) wet.lineTo(point.x, point.y);
      wet.closePath(); wet.stroke(); wet.globalAlpha = 0.09; wet.fill();
    } else if (g.action === 'eraser') {
      wet.arc(last.x, last.y, g.tools.radius * unitsPerMm, 0, Math.PI * 2); wet.stroke();
    }
  });

  function commit(changes: SourceChange[], version = snapshot.version) {
    if (disabled || doc.snapshot.conflict || !changes.length) return false;
    try { doc.edit(version, changes, 'board'); return true; }
    catch (error) { context.reportError?.(String(error)); return false; }
  }

  function append(line: string) {
    const { text, version } = doc.snapshot, from = text.length;
    if (!isBoard(text)) { context.reportError?.('文档已不再是白板'); return false; }
    try { reader(text); }
    catch (error) { context.reportError?.(String(error)); return false; }
    return commit([{ from, to: from, insert: (text.endsWith('\n') ? '' : '\n') + line }], version);
  }

  function flushInk(force = false) {
    const queue = pendingInk.current;
    while (queue.length) {
      const m = queue[0];
      if (!force && m.nativeToken !== undefined && m.outline === undefined) return;
      queue.shift();
      const p = m.points, straight = m.hold.snapped;
      if (straight && p.length >= 2 && distance(p[0], p[p.length - 1]) < 2) {
        endNative(m);
        continue;
      }
      const line = inkLine(crypto.randomUUID(), straight ? [p[0], p[p.length - 1]] : p, straight,
        m.tools.color === 'auto' ? undefined : m.tools.color, brushFor(m.tools), straight ? undefined : m.outline);
      if (m.nativeToken !== undefined) handoff.current.push(m);
      if (!append(line)) {
        endNative(m);
        continue;
      }
    }
  }

  function editTargets(m: Gesture, replace: (item: BoardItem) => string) {
    const latest = doc.snapshot;
    const targets = reader(latest.text).filter(i => m.ids.has(i.id));
    if (m.base !== undefined && !latest.text.startsWith(m.base)) {
      const old = new Map(boardReader()(m.base).filter(i => m.ids.has(i.id)).map(i => [i.id, i]));
      if (targets.length !== m.ids.size || targets.some(i => {
        const before = old.get(i.id);
        return !before || m.base!.slice(before.from, before.to) !== latest.text.slice(i.from, i.to);
      })) {
        context.reportError?.('操作的白板对象已变化，请重新选择');
        return false;
      }
    }
    return commit(targets.map(i => ({ from: i.from, to: i.to, insert: replace(i) })), latest.version);
  }

  function commitActiveErase(m: Gesture) {
    if (m.sweep) {
      flushInk(true);
      const latest = doc.snapshot.text;
      if (latest.startsWith(m.base!)) {
        m.base = latest;
        scene.sync(reader(latest));
        const sweep = m.sweep;
        m.sweep = undefined;
        m.eraser = undefined;
        for (let i = 0; i < sweep.length; i++) erase(m, sweep[i - 1] ?? sweep[i], sweep[i]);
      }
    }
    if (m.ids.size) editTargets(m, () => '');
  }

  function remove(ids: Set<string>) {
    if (!ids.size) return;
    commit(items.filter(i => ids.has(i.id)).map(i => ({ from: i.from, to: i.to, insert: '' })));
    select(new Set()); clearEdit();
  }

  function copySelection(ids: Set<string>, cut = false) {
    const picked = items.filter(i => ids.has(i.id));
    const box = bounds(items, ids, textRight, bottom);
    if (!picked.length || !box) return;
    copyBoardItems(picked, box);
    if (cut) remove(ids);
  }

  function duplicateSelection(ids: Set<string>) {
    const picked = items.filter(i => ids.has(i.id));
    if (!picked.length) return;
    const { ids: created, text } = duplicateBoardItems(picked);
    if (append(text)) {
      clearEdit();
      select(new Set(created));
    }
  }

  function selectAll() {
    if (disabled) return;
    clearEdit();
    select(new Set(items.map(i => i.id)));
  }

  function resolvePasteTarget(explicit?: { x: number; y: number }): { x: number; y: number } {
    if (explicit) return explicit;
    const last = lastClickWorld.current;
    if (last) {
      const sx = last.x * c.z + c.x, sy = last.y * c.z + c.y;
      if (sx >= 0 && sx <= size.w && sy >= 0 && sy <= size.h) return last;
    }
    return { x: (size.w / 2 - c.x) / c.z, y: (size.h / 2 - c.y) / c.z };
  }

  async function pasteAt(explicit?: { x: number; y: number }) {
    if (disabled) return;
    const target = resolvePasteTarget(explicit);
    const boardPaste = pasteBoardItems(target);
    if (boardPaste) {
      if (append(boardPaste.text)) {
        clearEdit();
        select(new Set(boardPaste.ids));
      }
      return;
    }
    try {
      const plain = await nativeHost.readClipboardText();
      const maxWidth = (size.w - (target.x * c.z + c.x)) / c.z - cell;
      const textPaste = pastePlainTextBlock(plain, target, maxWidth);
      if (textPaste && append(textPaste.text)) {
        clearEdit();
        select(new Set(textPaste.ids));
      }
    } catch {
      // Ignore unavailable system clipboard when no board clipboard exists.
    }
  }

  function history(redo: boolean, id?: string) {
    // Only flush pending Android strokes on undo; flushing before redo would push a new edit and clear redoStack.
    if (!redo) flushInk(true);
    else {
      for (const stroke of pendingInk.current.splice(0)) endNative(stroke);
    }
    reset(); select(new Set()); setDraft(undefined);
    if (!disabled) { if (redo) doc.redo(); else doc.undo(); }
    const nextItems = reader(doc.snapshot.text);
    if (editing && !nextItems.some(i => i.kind === 'text' && i.id === editing)) clearEdit();
    if (!id) return doc.snapshot;
    const item = nextItems.find(i => i.id === id);
    return fragment(doc.snapshot, item?.kind === 'text' ? item.source : '');
  }

  function local(e: PointerEvent, box = root.current!.getBoundingClientRect()): Point {
    return { x: e.clientX - box.left, y: e.clientY - box.top, pressure: e.pointerType === 'pen' ? e.pressure : 0.55, time: e.timeStamp };
  }
  function world(p: Point) { return { ...p, x: (p.x - c.x) / c.z, y: (p.y - c.y) / c.z }; }

  function erase(m: Gesture, a: Point, b: Point) {
    m.sweep?.push(b);
    m.eraser ??= new BoardEraser(scene.grid, m.ids);
    m.eraser.erase(a, b, m.tools.radius * unitsPerMm);
  }

  function pressureSample(m: Gesture, p: Point) {
    if (!m.pressure || m.action !== 'pencil' || m.hold.snapped) return;
    clearTimeout(pressureTimer.current);
    const delay = m.pressure.sample(p);
    if (delay === undefined) return;
    const activate = () => {
      if (gesture.current !== m || m.action !== 'pencil' || !m.pressure?.shouldActivate()) return;
      clearTimeout(timer.current);
      endNative(m);
      m.action = 'eraser';
      m.base = doc.snapshot.text;
      if (pendingInk.current.length) m.sweep = [];
      scene.sync(reader(m.base));
      m.points = [p];
      erase(m, p, p);
      refresh();
    };
    if (delay === 0) activate();
    else pressureTimer.current = window.setTimeout(activate, delay);
  }

  function bottom(i: Block) {
    const el = root.current?.querySelector<HTMLElement>('[data-block="' + i.id + '"]');
    return i.y + (el?.offsetHeight || cell * 2);
  }

  function textRight(block: Block) {
    const el = root.current?.querySelector<HTMLElement>('[data-block="' + block.id + '"]');
    const body = el?.querySelector<HTMLElement>('.cm-content');
    if (!el || !body) return block.right;
    const left = el.getBoundingClientRect().left;
    let right = left;
    const range = el.ownerDocument.createRange();
    const walker = el.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || node.parentElement?.closest('button,.cm-block-controls,table,svg,mjx-container,style,script')) continue;
      range.selectNodeContents(node);
      right = Math.max(right, range.getBoundingClientRect().right);
    }
    for (const atom of body.querySelectorAll('table,img,iframe,video,mjx-container,.cm-svg-diagram svg,.cm-mermaid svg'))
      right = Math.max(right, atom.getBoundingClientRect().right);
    return right > left ? block.x + (right - left + 5) / c.z : block.right;
  }

  // Visual stacking places dry ink above DOM text blocks; test ink first so visual order matches hit order.
  function hit(p: Point): BoardItem | undefined {
    const r = 11 / c.z;
    let foundInk: BoardItem | undefined;
    scene.grid.candidates({ left: p.x - r, top: p.y - r, right: p.x + r, bottom: p.y + r }, ({ stroke }) => {
      if ((!foundInk || stroke.from > foundInk.from) && intersectsInk(stroke.points, p, p, r, stroke.brush, stroke.outline)) {
        foundInk = stroke;
      }
    });
    if (foundInk) return foundInk;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i];
      if (p.x >= block.x && p.y >= block.y && p.y <= bottom(block) && p.x <= textRight(block)) {
        return block;
      }
    }
    return undefined;
  }

  function createDraft(p: Point, width: number, fromTouch = false) {
    const id = crypto.randomUUID(), x = snap(p.x), y = snap(p.y);
    setDraft({ kind: 'text', id, x, y, width, source: '', right: x + width, bottom: y + cell * 2, start: 0, from: 0, to: 0 });
    setDraftFromTouch(fromTouch);
    setEditing(id); setCaret(undefined); select(new Set());
  }

  function openBoardMenu(p: Point, clientX: number, clientY: number) {
    if (disabled) return;
    lastClickWorld.current = { x: p.x, y: p.y };
    const margin = 8 / c.z;
    const inSelection = selection && p.x >= selection.x - margin && p.x <= selection.right + margin &&
      p.y >= selection.y - margin && p.y <= selection.bottom + margin;
    let targetIds: Set<string> | null = null;
    if (inSelection && selected.size) {
      targetIds = selected;
    } else {
      const item = hit(p);
      if (item) {
        targetIds = selected.has(item.id) ? selected : new Set([item.id]);
        if (!selected.has(item.id)) {
          clearEdit();
          select(targetIds);
        }
      }
    }
    if (targetIds && targetIds.size) {
      const ids = new Set(targetIds);
      context.openMenu({
        x: clientX, y: clientY, items: [
          { label: '剪切', onClick: () => copySelection(ids, true) },
          { label: '拷贝', onClick: () => copySelection(ids, false) },
          { label: '复制', onClick: () => duplicateSelection(ids) },
          { label: '粘贴', onClick: () => { void pasteAt({ x: p.x, y: p.y }); } },
          { label: '全选', onClick: selectAll },
          { label: '删除', onClick: () => remove(ids) },
        ],
      });
      return;
    }
    clearEdit();
    select(new Set());
    context.openMenu({
      x: clientX, y: clientY, items: [
        { label: '粘贴', onClick: () => { void pasteAt({ x: p.x, y: p.y }); } },
        { label: '全选', onClick: selectAll },
      ],
    });
  }

  function tap(p: Point, e: Pick<ReactPointer, 'clientX' | 'clientY' | 'pointerType'>, secondary = false) {
    lastClickWorld.current = { x: p.x, y: p.y };
    if (secondary) {
      openBoardMenu(p, e.clientX, e.clientY);
      return;
    }
    const item = hit(p);
    const width = Math.max(8 * cell, Math.min(24 * cell, snap((size.w - c.x) / c.z - p.x - cell)));
    if (item) {
      if (item.kind === 'text' && ((selected.has(item.id) && selected.size === 1) || current === 'type')) {
        select(new Set()); setDraftFromTouch(false); setEditing(item.id); setCaret({ x: e.clientX, y: e.clientY }); return;
      }
      // Mojian parity: tapping an already-selected item inside a multi-selection keeps the multi-selection.
      if (selected.has(item.id)) return;
      select(new Set([item.id])); return;
    }
    select(new Set());
    if (e.pointerType === 'mouse' || current === 'type') createDraft(p, width, e.pointerType === 'touch');
  }

  useLayoutEffect(() => {
    if (!editing || !caret) return;
    const el = root.current?.querySelector<HTMLElement>('[data-block="' + editing + '"] .cm-editor');
    const view = el && EditorView.findFromDOM(el);
    if (!view) return;
    const frame = requestAnimationFrame(() => {
      const anchor = view.posAtCoords(caret) ?? view.state.doc.length;
      view.dispatch({ selection: { anchor } }); view.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [editing, caret]);

  function beginGesture(pointer: number, origin: Point, action: Gesture['action'], ids: Set<string>, direct = false, secondary = false): Gesture {
    const m: Gesture = {
      action, direct, secondary, dragged: false, pointer, origin, points: [world(origin)],
      camera: cam, dragAnchor: origin, dragCamera: cam, dragZooming: false, downAt: performance.now(),
      ids, dx: 0, dy: 0, tools: prefs,
      base: ['eraser', 'move', 'space', 'resize', 'scale'].includes(action) ? doc.snapshot.text : undefined,
      hold: new HoldToStraighten(),
    };
    gesture.current = m;
    boardContact.set(m, doc);
    return m;
  }

  function isDragCopyPressed(e: { metaKey: boolean; ctrlKey: boolean; altKey: boolean }) {
    if (dragCopyModifier === 'off') return false;
    return dragCopyModifier === 'alt' ? e.altKey : (e.metaKey || e.ctrlKey);
  }

  function down(e: ReactPointer) {
    const target = e.target as Element;
    if (target.closest('.board-tools,.board-options,.board-delete,.board-selection-bar,.board-zoom-toast')) return;
    setOptions(undefined); setHover(undefined); setPenHover(undefined);
    const scaleHandleEl = target.closest<HTMLElement>('[data-scale-handle]');
    const handle = target.closest<HTMLElement>('[data-grip]');
    const host = root.current!, box = host.getBoundingClientRect(), origin = local(e.nativeEvent, box), p = world(origin);
    const isTouch = e.pointerType === 'touch';
    const pen = e.pointerType === 'pen';
    if (pen) penPoint.current = origin;
    if (isTouch && gesture.current && !touches.current.size) return;
    if ((pinch.current || navGuard.current) && !isTouch) return;

    // Check active editor passthrough BEFORE registering touch in `touches.current` so a finger resting
    // on an active text block cannot leak into 2-finger pinch tracking and interrupt a pen stroke.
    const activeBlock = target.closest<HTMLElement>('[data-active=true][data-block]');
    const activeText = activeBlock && blocks.find(block => block.id === activeBlock.dataset.block);
    const inActiveTextWidth = activeBlock && (!activeText || (p.x >= activeText.x && p.x <= activeText.x + activeText.width));
    if (!readOnly && target.closest('.cm-host') && e.button !== 1 && (!pen || current === 'type' && !secondaryPen.current) &&
        (inActiveTextWidth || target.closest('a,iframe,.cm-hmd-internal-link,.cm-link'))) {
      return;
    }

    if (isTouch) {
      touches.current.set(e.pointerId, origin);
      if (touches.current.size >= 2) {
        e.preventDefault();
        secondaryPen.current = undefined;
        navGuard.current = true;
        cancel();
        clearEdit();
        // Mojian parity: two-finger navigation keeps existing object selection intact.
        for (const id of touches.current.keys()) if (host.hasPointerCapture(id) === false) host.setPointerCapture(id);
        if (touches.current.size === 2) {
          const [a, b] = touches.current.values();
          pinch.current = boardTransform(a, b);
        }
        return;
      }
      if (navGuard.current) return;
    }

    if (gesture.current) {
      if (e.pointerType !== 'pen') return;
      reset();
    }

    const rawAction = pointerAction(e.pointerType, e.button, e.buttons, current, disabled, spaceKey.current || e.altKey);
    if (rawAction === 'none') {
      e.preventDefault();
      return;
    }

    let action: Gesture['action'] = rawAction;
    const temporary = pen && !!secondaryPen.current && !disabled;
    if (temporary) action = 'lasso';
    const tailEraser = pen && (e.button === 5 || !!(e.buttons & 32));

    if (action !== 'pencil' && pendingInk.current.length) {
      flushInk(true);
      scene.sync(reader(doc.snapshot.text));
    }

    const direct = action === 'direct' || action === 'space' && e.pointerType !== 'pen';
    const ids = new Set<string>();
    const margin = 8 / c.z;
    const inBox = selection && p.x >= selection.x - margin && p.x <= selection.right + margin &&
      p.y >= selection.y - margin && p.y <= selection.bottom + margin;
    let scaleState: ScaleState | undefined;

    if (temporary) {
      clearEdit();
    } else if (scaleHandleEl && selection && !disabled && !draft && selected.size) {
      action = 'scale';
      selected.forEach(id => ids.add(id));
      scaleState = initScaleState(scaleHandleEl.dataset.scaleHandle as ScaleHandle, selection);
      clearEdit();
    } else if (handle && !disabled && !draft && (direct || current === 'type')) {
      action = handle.dataset.grip === 'width' ? 'resize' : 'move';
      ids.add(handle.dataset.id!);
    } else if (action === 'hand' && e.button === 1) {
      // Middle-button pan keeps active text editing open (Mojian parity).
    } else {
      clearEdit();
      // Mojian parity: Pen Lasso inside selection starts a new lasso; only direct/pencil moves selection.
      if ((action === 'direct' || action === 'pencil') && inBox) {
        action = 'move'; selected.forEach(id => ids.add(id));
      } else if (action === 'pencil' && selection && !hit(p)) {
        // Release without capturing pointer: the entire contact only dismisses selection.
        select(new Set());
        return;
      } else if (action !== 'direct' && action !== 'space' && e.button !== 2) {
        select(new Set());
      }
    }

    e.preventDefault();
    host.setPointerCapture(e.pointerId);
    host.focus({ preventScroll: true });
    lastClickWorld.current = { x: p.x, y: p.y };

    const m = beginGesture(e.pointerId, origin, action, ids, direct, temporary || e.button === 2);
    m.pen = pen;
    m.tailEraser = tailEraser;
    m.scaleState = scaleState;
    if (action === 'move' && isDragCopyPressed(e)) m.copying = true;
    if (temporary) secondaryPen.current!.preview = m;

    // Touch long-press context menu (350 ms).
    longPressTriggered.current = false;
    if (isTouch && !disabled && (action === 'direct' || action === 'move' || action === 'space')) {
      const clientX = e.clientX, clientY = e.clientY;
      longPressTimer.current = window.setTimeout(() => {
        longPressTimer.current = undefined;
        if (gesture.current !== m || m.dragged || pinch.current || touches.current.size !== 1) return;
        longPressTriggered.current = true;
        cancel();
        openBoardMenu(p, clientX, clientY);
      }, 350);
    }

    if (action === 'space') {
      for (const item of items) if (item.y >= snap(p.y)) ids.add(item.id);
      m.dy = 0;
    }
    if (action === 'eraser') erase(m, p, p);
    if (action === 'pencil') {
      const q0 = quantize(p, origin.time);
      m.points = [q0];
      if (prefs.pressureErase && pressureEraseArmed) {
        m.pressure = new PressureDwell(prefs, c.z);
        pressureSample(m, p);
      }
      if (isAndroid() && m.action === 'pencil') {
        const token = m.nativeToken = ++nextInkToken, brush = brushFor(prefs);
        const cssColor = prefs.color === 'auto' ? getComputedStyle(paper.current!).color : inkColorFor(prefs.color, darkPaper);
        const color = parseRgb24(cssColor);
        const ratio = devicePixelRatio;
        const originX = (box.left + q0.x * c.z + c.x) * ratio;
        const originY = (box.top + q0.y * c.z + c.y) * ratio;
        void nativeHost.boardInk({
          token, ...brush, color: color | 0xff000000,
          x: e.clientX * ratio, y: e.clientY * ratio,
          originX, originY,
          scale: c.z * ratio, size: penWidth(brush),
        }).catch(() => false).then(result => {
          if (m.nativeToken !== token) return;
          if (result === false) m.nativeToken = undefined;
          else m.outline = typeof result === 'string' ? result : '';
          if (gesture.current === m) refresh();
          flushInk();
        });
      }
      m.hold.begin(origin, performance.now());
      const check = () => {
        if (gesture.current !== m) return;
        // Mojian §10.3 parity: pressure-erase candidate strictly blocks hold-to-straighten.
        if (m.pressure?.isCandidate()) {
          timer.current = window.setTimeout(check, 35);
          return;
        }
        if (m.hold.trySnap(performance.now(), prefs.delay)) {
          endNative(m);
          clearTimeout(pressureTimer.current);
          refresh();
        } else timer.current = window.setTimeout(check, 35);
      };
      if (prefs.straighten) timer.current = window.setTimeout(check, prefs.delay);
    }
    refresh();
  }

  function move(e: ReactPointer) {
    const box = root.current!.getBoundingClientRect(), pos = local(e.nativeEvent, box);
    if (e.pointerType === 'pen') penPoint.current = pos;
    if (!gesture.current && e.pointerType !== 'touch' && !e.buttons) {
      const overUi = !!(e.target as Element).closest('.board-tools,.board-options,.board-selection-bar,.board-zoom-toast');
      if (current === 'space') setHover(overUi ? undefined : pos.y);
      if (current === 'pencil' && !disabled && !editing) setPenHover(overUi ? undefined : pos);
      else if (penHover) setPenHover(undefined);
    }
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, pos);
      if (pinch.current && touches.current.size >= 2) {
        transformFrame.current ??= requestAnimationFrame(applyTransform);
        return;
      }
      if (navGuard.current) return;
    }
    const m = gesture.current;
    if (!m || m.pointer !== e.pointerId) return;

    const slop = e.pointerType === 'touch' ? 7 : 3;
    if (!m.dragged && distance(pos, m.origin) > slop) {
      cancelLongPress();
      m.dragged = true;
      if (m.action === 'direct' || m.action === 'space' || (m.secondary && secondaryPen.current?.preview !== m && !m.pen)) {
        select(new Set());
      }
    }

    if (m.action === 'hand') {
      // Mojian parity: reading mode never allows Ctrl/Cmd drag-zoom; zoom lock blocks drag-zoom;
      // toggling Ctrl/Cmd mid-drag rebases anchor and camera so there is never a jump.
      const wantsZoom = !readOnly && (e.ctrlKey || e.metaKey);
      if (wantsZoom !== m.dragZooming) {
        m.dragZooming = wantsZoom;
        m.dragAnchor = pos;
        m.dragCamera = camRef.current;
      }
      if (wantsZoom) {
        showZoomToast();
        if (lockedRef.current) return;
        const delta = (pos.x - m.dragAnchor.x) + (pos.y - m.dragAnchor.y);
        setCamera(zoom(m.dragCamera, m.dragCamera.z * Math.exp(delta * DIAGONAL_ZOOM_RATE), m.dragAnchor.x, m.dragAnchor.y));
        return;
      }
      const k = disabled || e.pointerType === 'touch' ? 1 : m.tools.panSpeed / 100;
      setCamera({ ...m.dragCamera, x: m.dragCamera.x + (pos.x - m.dragAnchor.x) * k, y: m.dragCamera.y + (pos.y - m.dragAnchor.y) * k });
      return;
    }

    if (m.action === 'scale' && m.scaleState) {
      const { sx, sy } = computeScaleFactors(m.scaleState, world(pos));
      m.scaleState.sx = sx;
      m.scaleState.sy = sy;
      refresh();
      return;
    }

    if (m.action === 'move' && isDragCopyPressed(e)) {
      m.copying = true;
    }

    const samples = e.nativeEvent.getCoalescedEvents?.();
    const previous = m.points[m.points.length - 1];
    for (const event of samples?.length ? samples : [e.nativeEvent]) {
      const screen = event === e.nativeEvent ? pos : local(event, box), raw = world(screen);
      pressureSample(m, raw);
      const p = m.action === 'pencil' ? quantize(raw, m.origin.time) : raw, last = m.points[m.points.length - 1];
      const samePos = distance(last, p) < 0.15 / c.z;
      const pressureDelta = Math.abs(p.pressure - last.pressure);
      if (samePos && (m.action !== 'pencil' || pressureDelta < 0.01)) continue;
      if (m.action === 'eraser') {
        erase(m, last, p);
        m.points[0] = p;
        continue;
      }
      if (m.action === 'pencil') m.hold.move(screen, performance.now(), 2.5);
      m.points.push(p);
    }
    if (m.nativeToken !== undefined || previous === m.points[m.points.length - 1]) {
      if (m.action === 'move' || m.action === 'resize' || m.action === 'space') {
        updateGestureDelta(m, pos);
        refresh();
      }
      return;
    }
    if (m.eraser && m === g && (current === 'eraser' || m.tailEraser)) {
      if (eraseFrame.current === undefined) {
        const radius = m.tools.radius * unitsPerMm;
        eraseFrame.current = requestAnimationFrame(() => {
          eraseFrame.current = undefined;
          if (gesture.current !== m || m.base !== doc.snapshot.text) return;
          m.eraser!.repaint(paper.current!.getContext('2d')!, darkPaper);
          const wet = overlay.current!.getContext('2d')!, last = m.points[0];
          const pad = radius + 4 / c.z;
          wet.clearRect(previous.x - pad, previous.y - pad, 2 * pad, 2 * pad);
          wet.beginPath(); wet.arc(last.x, last.y, radius, 0, Math.PI * 2); wet.stroke();
        });
      }
      return;
    }
    updateGestureDelta(m, pos);
    refresh();
  }

  function updateGestureDelta(m: Gesture, pos: Point) {
    if (m.action === 'space') {
      // Bi-directional insert/collapse space in whole grid cells.
      m.dx = 0;
      m.dy = m.dragged ? snap((pos.y - m.origin.y) / c.z) : 0;
    } else {
      // Free smooth movement & width resize (no forced 16-unit snapping).
      m.dx = (pos.x - m.origin.x) / c.z;
      m.dy = (pos.y - m.origin.y) / c.z;
    }
  }

  function up(e: ReactPointer) {
    if (e.target instanceof Element && e.target.closest('.board-tools,.board-options,.board-delete,.board-selection-bar,.board-zoom-toast')) return;
    cancelLongPress();
    if (touches.current.has(e.pointerId) && transformFrame.current !== undefined) {
      cancelAnimationFrame(transformFrame.current);
      applyTransform();
    }
    if (touches.current.delete(e.pointerId)) {
      if (pinch.current) {
        cancelTransform();
        if (touches.current.size >= 2) {
          const [a, b] = touches.current.values();
          pinch.current = boardTransform(a, b);
        }
        refresh();
      }
      if (touches.current.size === 0) navGuard.current = false;
      else if (navGuard.current) return;
    }
    if (longPressTriggered.current) {
      longPressTriggered.current = false;
      return;
    }
    const m = gesture.current;
    if (!m || m.pointer !== e.pointerId) return;
    move(e); cancel(true);
    if (m.action === 'space' && e.pointerType !== 'touch') {
      const pos = local(e.nativeEvent);
      if (pos.x >= 0 && pos.x < size.w && pos.y >= 0 && pos.y < size.h) setHover(pos.y);
    }
    if (m.action === 'hand' || disabled) { endNative(m); return; }

    // Mojian parity: releasing pen tip after holdMs while Xiaomi secondary key is held commits lasso immediately.
    if (m === secondaryPen.current?.preview) {
      penKeys.commitSecondaryOnTipUp();
      return;
    }

    const p = m.points, first = p[0], last = p[p.length - 1];
    // Desktop pen barrel button (button === 2): distinguish menu vs lasso by hold time window (450 ms).
    if (m.pen && m.secondary && e.button === 2) {
      const heldMs = performance.now() - m.downAt;
      if (heldMs < 450 && !m.dragged) {
        tap(first, e, true);
        return;
      }
      if (heldMs < 450 && distance(local(e.nativeEvent), m.origin) < 12) {
        tap(first, e, true);
        return;
      }
    }

    if (!m.dragged && (m.direct || m.secondary) && m.action !== 'resize' && m.action !== 'scale') {
      tap(first, e, m.secondary); return;
    }
    switch (m.action) {
      case 'pencil':
        pressureEraseArmed = true;
        pendingInk.current.push(m);
        flushInk();
        if (pendingInk.current.includes(m)) window.setTimeout(() => {
          if (pendingInk.current.includes(m)) {
            m.outline ??= '';
            flushInk();
          }
        }, 1500);
        break;
      case 'eraser':
        commitActiveErase(m);
        break;
      case 'type': {
        const width = Math.abs(m.dx) >= cell * 5 ? Math.round(Math.abs(m.dx)) : Math.max(8 * cell, Math.min(24 * cell, snap((size.w - local(e.nativeEvent).x) / c.z - cell)));
        if (hit(first)?.kind === 'text') tap(first, e);
        else createDraft({ ...first, x: Math.min(first.x, last.x) }, width, e.pointerType === 'touch');
        break;
      }
      case 'direct':
      case 'lasso':
        finishLasso(m);
        break;
      case 'scale':
        if (m.scaleState && (Math.abs(m.scaleState.sx - 1) > 0.005 || Math.abs(m.scaleState.sy - 1) > 0.005)) {
          const { anchorX, anchorY, sx, sy } = m.scaleState;
          editTargets(m, i => scaled(i, anchorX, anchorY, sx, sy));
        }
        break;
      case 'move':
        if (!m.dx && !m.dy) return;
        if (m.copying) {
          const picked = items.filter(i => m.ids.has(i.id));
          const { ids: created, text } = materializeItems(picked, m.dx, m.dy);
          if (append(text)) select(new Set(created));
        } else {
          editTargets(m, i => moved(i, m.dx, m.dy));
        }
        break;
      default:
        if (!m.dx && !m.dy) return;
        editTargets(m, i => m.action === 'resize' ? moved(i, 0, 0, m.dx) : moved(i, m.dx, m.dy));
    }
  }

  function finishLasso(m: Gesture) {
    const p = m.points, first = p[0], last = p[p.length - 1];
    const latest = reader(doc.snapshot.text);
    scene.sync(latest);
    const ring = rectLasso(m) ? rectangle(first, last) : p;
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const q of ring) {
      box.left = Math.min(box.left, q.x); box.right = Math.max(box.right, q.x);
      box.top = Math.min(box.top, q.y); box.bottom = Math.max(box.bottom, q.y);
    }
    for (const i of boardBlocks(latest)) {
      if (i.x < box.left || i.x > box.right || i.y < box.top || i.y > box.bottom) continue;
      const right = textRight(i);
      if (right > box.right) continue;
      const path = rectangle({ ...first, x: i.x, y: i.y }, { ...first, x: right, y: bottom(i) });
      if (path.every(q => inside(q.x, q.y, ring))) m.ids.add(i.id);
    }
    scene.grid.candidates(box, ({ stroke }) => {
      if (enclosesInk(stroke.points, ring, stroke.brush)) m.ids.add(stroke.id);
    });
    select(m.ids);
  }

  function penSecondary(phase: PenPhase) {
    if (disabled) return;
    const held = secondaryPen.current;
    if (phase === 'begin') {
      if (pinch.current || touches.current.size || navGuard.current) return;
      setOptions(undefined);
      secondaryPen.current = {};
      refresh();
      const active = gesture.current;
      if (active?.pen && penPoint.current) {
        if (active.action === 'eraser') commitActiveErase(active);
        cancel(active.action === 'eraser');
        flushInk(true);
        const preview = beginGesture(active.pointer, penPoint.current, 'lasso', new Set(), false, true);
        preview.pen = true;
        secondaryPen.current.preview = preview;
      }
      return;
    }
    secondaryPen.current = undefined;
    if (phase === 'menu') {
      if (held?.preview && gesture.current === held.preview) cancel();
      if (pinch.current || navGuard.current) return;
      const rect = root.current!.getBoundingClientRect();
      const pos = penPoint.current ?? { x: rect.width / 2, y: rect.height / 2, pressure: 0, time: 0 };
      openBoardMenu(world(pos), rect.left + pos.x, rect.top + pos.y);
      refresh();
      return;
    }
    if (!held) return;
    refresh();
    if (held.preview && gesture.current === held.preview) cancel(phase === 'commit');
    if (phase === 'cancel' || pinch.current || navGuard.current) return;
    if (phase === 'commit') {
      if (held.preview) finishLasso(held.preview);
    }
  }

  const changeTool = (value: Tool) => {
    reset(); setTool(value); clearEdit();
    if (value !== 'pencil') select(new Set());
    root.current?.focus({ preventScroll: true });
  };
  function choosePen(color: BoardTools['color']) {
    if (prefs.color === color) return choose('pencil');
    changeTool('pencil');
    update({ ...prefs, color });
  }
  function choose(value: Tool) {
    if (current === value && !editing && !disabled && Object.hasOwn(optionNames, value)) {
      const open = !options;
      changeTool(value);
      if (open) setOptions(value as OptionTool);
    } else changeTool(value);
  }

  // Releasing a held eraser key while nib is down must commit erased strokes before restoring the pen!
  // Releasing a temporary lasso keeps its selection available for moving or pinning.
  function shortcut(value: Tool, releasingHold = false) {
    if (disabled) return;
    if (releasingHold && gesture.current?.action === 'eraser') {
      const activeErase = gesture.current;
      commitActiveErase(activeErase);
      cancel(true);
    }
    if (tool === 'lasso') {
      setOptions(undefined);
      setTool(value);
      return;
    }
    if (releasingHold) {
      setOptions(undefined);
      setTool(value);
      return;
    }
    changeTool(value);
  }

  // Keep pen-key listener active even in readOnly mode so PageUp/PageDown don't scroll WebView or recreate BoardInk.
  const penKeys = useBoardPenKeys(
    !settingsOpen && active !== false && activeView === (context.navigationId ?? 'main'),
    tool, shortcut, (redo) => { if (!disabled) history(redo); }, penSecondary,
  );

  const button = (name: string, label: string, action: () => void, pressed?: boolean, off = false) =>
    <button key={name} type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={off}
      onClick={action}><Icon name={name} size={20} /></button>;

  const step = (z: number) => {
    showZoomToast();
    setCamera(zoom(cam, z, size.w / 2, size.h / 2));
  };

  const limit = useHeadingLimit();
  const marks = useMemo(() => {
    if (active === false) return [];
    return textItems.flatMap(({ block }) => extractMetadata(block.source).headings
      .filter(h => h.level <= limit).map(h => ({ ...h, block })))
      .sort((a, b) => a.block.y - b.block.y || a.block.x - b.block.x || a.from - b.from);
  }, [textItems, limit, active]);
  const [location, setLocation] = useState<string>();
  const identity = (mark: typeof marks[number]) => mark.block.id + ':' + mark.from;
  const jump = (index: number) => {
    const mark = marks[index], block = mark.block;
    const host = root.current?.querySelector<HTMLElement>(`[data-block="${block.id}"] .cm-editor`);
    const editor = host && EditorView.findFromDOM(host);
    const offsetY = editor ? editor.lineBlockAt(mark.from).top + editor.contentDOM.offsetTop : 0;
    setCamera({
      ...cam, x: Math.max(96, (size.w - block.width * c.z) / 2) - block.x * c.z,
      y: size.h * 0.22 - (block.y + offsetY) * c.z,
    });
    setLocation(identity(mark));
  };

  // Compute live AABB screen rectangle for selection overlay (including move/scale previews).
  const selectionRect = useMemo(() => {
    if (!selection) return null;
    if (g?.action === 'scale' && g.scaleState) {
      const { anchorX, anchorY, sx, sy, startBox } = g.scaleState;
      const x1 = anchorX + (startBox.x - anchorX) * sx;
      const y1 = anchorY + (startBox.y - anchorY) * sy;
      const x2 = anchorX + (startBox.right - anchorX) * sx;
      const y2 = anchorY + (startBox.bottom - anchorY) * sy;
      return {
        left: Math.min(x1, x2) * c.z + c.x - 6,
        top: Math.min(y1, y2) * c.z + c.y - 6,
        width: Math.abs(x2 - x1) * c.z + 12,
        height: Math.abs(y2 - y1) * c.z + 12,
      };
    }
    const dx = g?.action === 'move' ? g.dx : 0;
    const dy = g?.action === 'move' ? g.dy : 0;
    return {
      left: (selection.x + dx) * c.z + c.x - 6,
      top: (selection.y + dy) * c.z + c.y - 6,
      width: (selection.right - selection.x) * c.z + 12,
      height: (selection.bottom - selection.y) * c.z + 12,
    };
  }, [selection, g?.action, g?.dx, g?.dy, g?.scaleState?.sx, g?.scaleState?.sy, c.x, c.y, c.z]);

  const cursorMode = g?.action === 'hand' ? 'grabbing'
    : g?.action === 'lasso' && g.secondary ? 'crosshair'
      : current === 'hand' || spaceKey.current || readOnly ? 'grab'
        : current === 'space' ? 'ns-resize' : 'default';

  const hideSelectionBar = !!(g && ['move', 'scale', 'lasso', 'direct', 'pencil', 'eraser', 'space'].includes(g.action));
  const flipSelectionBarBelow = selectionRect ? selectionRect.top < 46 : false;

  return <><div ref={root} tabIndex={0} className="whiteboard" data-tool={current}
    data-cursor={cursorMode}
    data-reading={readOnly} data-toolbar={edge} data-compact-tools={compact}
    onPointerDownCapture={down} onPointerMove={move} onPointerUpCapture={up}
    onPointerLeave={() => { setHover(undefined); setPenHover(undefined); }}
    onContextMenu={e => { if (!(e.target as Element).closest('.cm-host')) e.preventDefault(); }}
    onKeyUp={e => { if (e.code === 'Space') { spaceKey.current = false; refresh(); } }}
    onPointerCancel={e => {
      cancelLongPress();
      if (touches.current.has(e.pointerId)) {
        touches.current.delete(e.pointerId);
        if (touches.current.size < 2) cancelTransform();
        if (touches.current.size === 0) navGuard.current = false;
      }
      if (gesture.current?.pointer === e.pointerId) cancel();
    }}
    onLostPointerCapture={e => { if (gesture.current?.pointer === e.pointerId) cancel(); }}
    onKeyDown={e => {
      if (e.key === 'Escape') { changeTool(tool); select(new Set()); return; }
      if ((e.target as Element).closest('.cm-host,.board-options')) return;
      if (e.code === 'Space') { e.preventDefault(); if (!spaceKey.current) { spaceKey.current = true; refresh(); } return; }
      if (disabled) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'z') { e.preventDefault(); history(e.shiftKey); return; }
      if (mod && k === 'c' && selected.size) { e.preventDefault(); copySelection(selected, false); return; }
      if (mod && k === 'x' && selected.size) { e.preventDefault(); copySelection(selected, true); return; }
      if (mod && k === 'd' && selected.size) { e.preventDefault(); duplicateSelection(selected); return; }
      if (mod && k === 'v') { e.preventDefault(); void pasteAt(); return; }
      if (mod && k === 'a') { e.preventDefault(); selectAll(); return; }
      if (!mod && !e.altKey && !e.shiftKey && !e.repeat && selected.size && ['Backspace', 'Delete'].includes(e.key)) {
        e.preventDefault(); remove(selected);
      }
    }}>
    <i className="board-em" />
    <div className="board-paper" style={{
      left: c.x, top: c.y, width: sheet.width * c.z, height: sheet.height * c.z,
      backgroundSize: cell * c.z + 'px ' + cell * c.z + 'px',
    }} />
    <div ref={content} className="board-content" style={{ transform: 'translate(' + c.x + 'px,' + c.y + 'px) scale(' + c.z + ')' }}>
      {textItems.map(({ block: i, display }) => {
        const isScaling = g?.action === 'scale' && g.scaleState && g.ids.has(i.id);
        const isCopying = g?.action === 'move' && g.copying && g.ids.has(i.id);
        const { dx, dy } = offset(i), resize = g?.action === 'resize' && g.ids.has(i.id) ? g.dx : 0;
        const left = isScaling ? g.scaleState!.anchorX + (i.x - g.scaleState!.anchorX) * g.scaleState!.sx : i.x + dx;
        const top = isScaling ? g.scaleState!.anchorY + (i.y - g.scaleState!.anchorY) * g.scaleState!.sy : i.y + dy;
        const blockWidth = isScaling
          ? Math.max(cell * 5, i.width * Math.abs(g.scaleState!.sx))
          : Math.max(cell * 5, i.width + resize);
        const edit = editing === i.id && !disabled;
        return <div key={i.id} className="board-block" data-block={i.id} data-active={edit}
          style={{ left, top, width: blockWidth }}>
          <MarkdownView snapshot={display} context={ctx} layout="embedded" mode={edit ? 'live' : 'reading'}
            extensions={extensions} showTitle={false} autoFocus={edit && editing === i.id && !(i.id === draft?.id && draftFromTouch)}
            onChange={(changes, v, origin) => {
              if (i.id !== draft?.id) return editBlock(doc, i, changes, v, origin);
              let text = i.source;
              for (const change of [...changes].reverse()) text = text.slice(0, change.from) + change.insert + text.slice(change.to);
              if (!text.trim()) setDraft({ ...i, source: text });
              else {
                append(blockLine(i.id, i.x, i.y, i.width, text));
                setDraft(undefined);
              }
              return fragment(doc.snapshot, text);
            }}
            onUndo={() => history(false, i.id)} onRedo={() => history(true, i.id)}
            onSave={() => void doc.save().catch(error => context.reportError?.(String(error)))} />
          {(edit || selected.size === 1 && selected.has(i.id)) && !draft && <>
            <button data-grip="move" data-id={i.id} title="移动文本块">⠿</button>
            <button data-grip="width" data-id={i.id} title="调整宽度" />
            {editing === i.id && <button className="board-delete" title="删除文本块" onClick={() => remove(new Set([i.id]))}><Icon name="trash" /></button>}
          </>}
          {isCopying && <div className="board-block-ghost" style={{ left: g.dx, top: g.dy, width: i.width }} />}
        </div>;
      })}
    </div>
    <canvas ref={paper} />
    <canvas ref={overlay} className="board-overlay" />
    {baseline !== undefined && <div className="board-space-guide" data-direction={g?.action === 'space' && g.dy < 0 ? 'up' : 'down'} style={{ top: baseline * c.z + c.y }}>
      {g?.action === 'space' && g.dy !== 0 && <span style={g.dy > 0
        ? { top: -1, height: g.dy * c.z }
        : { top: g.dy * c.z - 1, height: -g.dy * c.z }}>
        <output>{g.dy > 0 ? `+${g.dy / cell} 格` : `${g.dy / cell} 格`}</output>
      </span>}
    </div>}
    {selectionRect && !disabled && <div className="board-selection" data-moving={g?.action === 'move' || g?.action === 'scale'} style={{
      left: selectionRect.left, top: selectionRect.top,
      width: selectionRect.width, height: selectionRect.height,
    }}>
      {!hideSelectionBar && <>
        <div className="board-selection-bar" data-below={flipSelectionBarBelow}>
          <button type="button" title="复制" aria-label="复制" onClick={() => duplicateSelection(selected)}><Icon name="copy-plus" size={16} /><span>复制</span></button>
          <button type="button" title="拷贝" aria-label="拷贝" onClick={() => copySelection(selected, false)}><Icon name="copy" size={16} /><span>拷贝</span></button>
          <button type="button" title="剪切" aria-label="剪切" onClick={() => copySelection(selected, true)}><Icon name="scissors" size={16} /><span>剪切</span></button>
          <button type="button" className="danger" title="删除" aria-label="删除" onClick={() => remove(selected)}><Icon name="trash" size={16} /><span>删除</span></button>
        </div>
        {SCALE_HANDLES.map(h => <button key={h} type="button" className="board-scale-handle" data-scale-handle={h} aria-label="缩放选区" />)}
      </>}
    </div>}
    {zoomToastVisible && <div className="board-zoom-toast" role="status">
      <button type="button" title="恢复原始大小" onClick={() => step(1)}>{Math.round(cam.z * 100)}%</button>
      <button type="button" title={locked ? '解锁缩放' : '锁定缩放'} aria-label={locked ? '解锁缩放' : '锁定缩放'} aria-pressed={locked}
        onClick={() => { setLocked(!locked); showZoomToast(); }}>
        <Icon name={locked ? 'lock' : 'unlock'} size={15} />
        <span>{locked ? '已锁定' : '未锁定'}</span>
      </button>
    </div>}
    {model.error && <div role="alert" className="editor-error">{model.error}，请切到源码模式检查。</div>}
    {toolError && <div role="alert" className="editor-error">{toolError} <button onClick={() => void flush()}>重试</button></div>}
    {!readOnly && <div ref={bar} className="board-tools" role="toolbar" aria-label="白板工具" aria-orientation={horizontal ? 'horizontal' : 'vertical'}>
      <button type="button" className="board-handle" aria-expanded={!collapsed}
        title={collapsed ? '展开工具栏（可自由拖动）' : '收起工具栏（可自由拖动）'}
        aria-label={collapsed ? '展开工具栏' : '收起工具栏'}
        {...handle}>
        {collapsed ? <Icon name={current} size={20} /> : <span />}
      </button>
      {!collapsed && <>
        {(['auto', 'red', 'blue'] as const).map(color => {
          const label = { auto: '钢笔', red: '红色钢笔', blue: '蓝色钢笔' }[color];
          return <button key={color} type="button" className="board-pen" title={label}
            aria-label={color === 'auto' ? '主题色钢笔' : label} aria-pressed={current === 'pencil' && prefs.color === color}
            disabled={disabled} style={{ color: color === 'auto' ? 'var(--text-normal)' : inkColorFor(color, darkPaper) }}
            onClick={() => choosePen(color)}><Icon name="pencil" size={21} /></button>;
        })}
        {(Object.keys(tools) as Tool[]).filter(t => t !== 'pencil').map(t => button(t, tools[t], () => choose(t), current === t, disabled && t !== 'hand'))}
        <hr />
        {button('undo', '撤销', () => history(false), undefined, disabled)}
        {button('redo', '重做', () => history(true), undefined, disabled)}
        <hr />
        {button('plus', '放大', () => step(cam.z + 0.25))}
        <button className="board-scale" title="恢复原始大小" onClick={() => step(1)}>{Math.round(cam.z * 100)}%</button>
        {button('minus', '缩小', () => step(cam.z - 0.25))}
        {button(locked ? 'lock' : 'unlock', locked ? '解锁缩放' : '锁定缩放', () => { setLocked(!locked); showZoomToast(); }, locked)}
      </>}
    </div>}
    {options && !disabled && <BoardToolOptions tool={options} tools={prefs} update={update} close={() => setOptions(undefined)} />}
  </div>
    {active !== false && <>
      <PageTabNav viewId={context.navigationId ?? 'main'} />
      <HeadingRail marks={marks} current={marks.findIndex(m => identity(m) === location)} jump={jump} />
    </>}
  </>;
}
