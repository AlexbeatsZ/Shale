import { getActiveNavigationId, subscribeActiveNavigation } from '../lib/activeEditor';
import { useSyncExternalStore } from 'react';
import { useBoardPenKeys, type PenPhase } from '../lib/boardPenKeys';
import BoardToolOptions, { optionNames, type OptionTool } from './BoardToolOptions';
import type { BoardTools } from '../../../server/src/contracts/uiSettings';
import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { HeadingRail } from './HeadingNav';
import { useBoardTools, useHeadingLimit } from '../lib/documentViewSettings';
import PageTabNav from './PageTabNav';
import { extractMetadata, type DocumentSession, type SourceChange } from '@shale/markdown-core';
import type { RenderContext } from '../lib/renderContext';
import { nativeVimDisabled } from '../lib/nativeVim';
import { isBoard, boardBlocks, boardReader, blockLine, cell, editBlock, fragment, inkLine, inside, enclosesInk, moved, snap, type BoardItem, type Block, pointerAction, rectangle } from '../lib/board';
import { boardTransform } from '../lib/boardTransform';
import { useBoardToolbar } from '../lib/useBoardToolbar';
import { BoardScene } from '../lib/boardScene';
import { boardContact } from '../lib/boardContact';
import { BoardEraser } from '../lib/boardEraser';
import { brushFor, drawInk, drawStoredInk, HoldToStraighten, inkColors, intersectsInk, penWidth, PressureDwell, quantize, unitsPerMm, type Point } from '../lib/boardInk';
import { host as nativeHost } from '../lib/host';
import { isAndroid } from '../lib/platform';
import { watchCanvasColor } from '../lib/mediaFilter';
import { boardPin } from '../lib/boardPin';
import { useStore } from '../lib/store';
import { useBoardPaper } from '../lib/useBoardPaper';
import MarkdownView from './MarkdownView';
import Icon from './Icon';
import '../styles/whiteboard.css';

const tools = { pencil:'钢笔', eraser:'橡皮', lasso:'套索', hand:'抓手', type:'插入文本块', space:'插入空白空间' };
type Tool = keyof typeof tools;
type Camera = { x: number; y: number; z: number };
type Gesture = {
  action: Tool | 'move' | 'resize' | 'direct'; direct:boolean; secondary:boolean; dragged:boolean; pointer: number; origin: Point; points: Point[]; base?: string; sweep?: Point[]; pen?: boolean;
  tools: BoardTools; pressure?: PressureDwell; nativeToken?: number; outline?: string; eraser?: BoardEraser;
  camera: Camera; ids: Set<string>; dx: number; dy: number; hold: HoldToStraighten;
};
let nextInkToken = 0;
function endNative(m: Gesture | null, commit = false) {
  if (m?.nativeToken === undefined) return;
  void nativeHost.boardInk({ token: m.nativeToken, commit }).catch(() => {});
  m.nativeToken = undefined;
}
const extensions = [nativeVimDisabled.of(true)];
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y);
function zoom(c: Camera, z: number, x: number, y: number) {
  z = Math.min(64, Math.max(0.5,z));
  return { x: x - (x-c.x)*z/c.z, y: y - (y-c.y)*z/c.z, z };
}
function fitCanvas(canvas: HTMLCanvasElement, c: Camera) {
  const ratio = Math.min(3, devicePixelRatio);
  const w = Math.ceil(canvas.clientWidth*ratio), h = Math.ceil(canvas.clientHeight*ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d')!;
  // Also discard alpha, transforms and dash patterns left by selection feedback.
  ctx.reset();
  ctx.setTransform(c.z*ratio,0,0,c.z*ratio,c.x*ratio,c.y*ratio);
  ctx.fillStyle = ctx.strokeStyle = getComputedStyle(canvas).color;
  return ctx;
}
function bounds(items: BoardItem[], ids: Set<string>, textRight:(block:Block)=>number, textBottom:(block:Block)=>number) {
  if (!ids.size) return null;
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const item of items) if (ids.has(item.id)) {
    x = Math.min(x,item.x); y = Math.min(y,item.y);
    right = Math.max(right,item.kind==='text'?textRight(item):item.right); bottom = Math.max(bottom,item.kind==='text'?textBottom(item):item.bottom);
  }
  return x === Infinity ? null : { x,y,right,bottom };
}

export default function Whiteboard({ doc, context, active, readOnly }: {
  doc: DocumentSession; context: RenderContext; active?: boolean; readOnly: boolean;
}) {
  const snapshot = doc.snapshot;
  const root = useRef<HTMLDivElement>(null), paper = useRef<HTMLCanvasElement>(null), overlay = useRef<HTMLCanvasElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scene = useMemo(()=>new BoardScene(),[doc]);
  const reader = useMemo(boardReader,[doc]);
  const model = useMemo(() => {
    try { return { items:reader(snapshot.text) }; }
    catch (e) { return { items:[] as BoardItem[], error:String(e) }; }
  },[reader,snapshot.text]);
  const { items } = model;
  const [tool,setTool] = useState<Tool>('pencil');
  const { tools: prefs, update, error: toolError, flush } = useBoardTools();
  const settingsOpen = useStore(state => state.settingsOpen);
  const [options, setOptions] = useState<OptionTool>();
  const [hover, setHover] = useState<number>();
  const armed = useRef(false), pressureTimer = useRef<number>();
  const [zoomLocked,setLocked] = useState(false);
  const locked = zoomLocked;
  const [wheeling,setWheeling] = useState(false);
  const [cam,setCamera] = useState<Camera>({x:0,y:0,z:1});
  const outline = useRef<Point[]>([]);
  const [selected,select] = useState(new Set<string>());
  const [editing,setEditing] = useState('');
  const [size,setSize] = useState({w:0,h:0,font:16});
  const {bar,edge,horizontal,collapsed,compact,handle}=useBoardToolbar(root,size.w,size.h,options,readOnly,()=>setOptions(undefined));
  const blocks=boardBlocks(items);
  const [themeVersion,repaint] = useState(0);
  const [revision,redraw] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  const penPoint = useRef<Point>();
  const secondaryPen = useRef<{ preview?: Gesture }>();
  const pendingInk = useRef<Gesture[]>([]);
  const handoff = useRef<Gesture[]>([]);
  const spaceKey=useRef(false);
  const [draft,setDraft]=useState<Block>();
  const [caret,setCaret]=useState<{x:number;y:number}>();
  const activeView=useSyncExternalStore(subscribeActiveNavigation,getActiveNavigationId);
  const clearEdit=()=>{ setEditing(''); setDraft(undefined); setCaret(undefined); };
  const touches = useRef(new Map<number,Point>());
  const timer = useRef<number>(), frame = useRef<number>();
  const eraseFrame = useRef<number>();
  const pinch = useRef<ReturnType<typeof boardTransform>>();
  const transformFrame = useRef<number>();
  function cancelTransform() {
    if (transformFrame.current !== undefined) cancelAnimationFrame(transformFrame.current);
    transformFrame.current = undefined;
    pinch.current = undefined;
  }
  function applyTransform() {
    transformFrame.current = undefined;
    if (!pinch.current || touches.current.size < 2) return;
    const [a,b] = touches.current.values();
    const delta = pinch.current(a,b,!locked);
    if (!delta) return;
    const {from,to,factor} = delta;
    setCamera(camera => {
      const next = zoom(camera,camera.z*factor,from.x,from.y);
      return {...next,x:next.x+to.x-from.x,y:next.y+to.y-from.y};
    });
  }
  const disabled = !!(snapshot.locked || readOnly || model.error);
  const current = disabled ? 'hand' : secondaryPen.current ? 'lasso' : gesture.current?.action === 'eraser' ? 'eraser' : tool;
  const ctx = useMemo(() => ({ ...context, sourceFragment:true, renameTitle:undefined }),[context]);
  const g = gesture.current ?? secondaryPen.current?.preview;
  const textItems = useMemo(()=>(draft ? [...blocks,draft] : blocks).map(i=>({block:i,display:fragment(snapshot,i.source)})),[blocks,snapshot,draft]);
  function refresh() {
    if (frame.current === undefined) frame.current = requestAnimationFrame(() => {
      frame.current = undefined; redraw(n => n+1);
    });
  }
  function stopEraseFrame() {
    if (eraseFrame.current !== undefined) cancelAnimationFrame(eraseFrame.current);
    eraseFrame.current=undefined;
  }
  function cancel(completing = false) {
    stopEraseFrame();
    if (gesture.current) boardContact.delete(gesture.current);
    if (gesture.current?.eraser && gesture.current.ids.size) repaint(v => v + 1);
    if (!completing) endNative(gesture.current);
    clearTimeout(timer.current); clearTimeout(pressureTimer.current); gesture.current = null; refresh();
  }
  function reset() {
    secondaryPen.current = undefined;
    setHover(undefined); setOptions(undefined); spaceKey.current=false; cancel(); touches.current.clear(); cancelTransform();
  }
  useEffect(() => {
    if (active === false) { reset(); clearEdit(); return; }
    const pulse = () => {
      if (!document.hidden && root.current?.clientWidth) window.dispatchEvent(new Event('shale-board-active'));
      else reset();
    };
    const interval = window.setInterval(pulse,5000);
    pulse();
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange',pulse);
    return () => {
      flushInk(true);
      scene.clear();
      cancelTransform();
      stopEraseFrame();
      if (gesture.current) boardContact.delete(gesture.current);
      endNative(gesture.current);
      for (const stroke of handoff.current.splice(0)) endNative(stroke);
      clearTimeout(timer.current); clearTimeout(pressureTimer.current); clearInterval(interval);
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
      window.removeEventListener('blur',reset); document.removeEventListener('visibilitychange',pulse);
    };
  },[active,doc]);
  useLayoutEffect(() => {
    if (disabled || settingsOpen) reset();
    if (disabled) { clearEdit(); select(new Set()); }
  },[disabled,settingsOpen]);
  useEffect(() => { armed.current = false; reset(); },[doc]);
  useLayoutEffect(() => {
    const el = root.current!;
    const observer = new ResizeObserver(() => setSize({w:el.clientWidth,h:el.clientHeight,font:parseFloat(getComputedStyle(el).fontSize)}));
    observer.observe(el); observer.observe(el.querySelector('.board-em')!);
    const stopColor = watchCanvasColor(paper.current!, () => repaint(v => v + 1));
    return () => { observer.disconnect(); stopColor(); };
  },[]);
  useEffect(() => {
    const host = root.current!;
    let settle:number | undefined;
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.board-tools,.board-options')) return;
      e.preventDefault();
      if (gesture.current || (!e.deltaY && !e.deltaX)) return;
      setWheeling(true);
      clearTimeout(settle);
      settle=window.setTimeout(()=>setWheeling(false),100);
      const rect = host.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        setCamera(c => zoom(c, c.z*Math.exp(-e.deltaY*unit*0.01),e.clientX-rect.left,e.clientY-rect.top));
      } else if (e.shiftKey && !e.deltaX) setCamera(c=>({...c,x:c.x-e.deltaY*unit}));
      else setCamera(c => ({...c,x:c.x-e.deltaX*unit,y:c.y-e.deltaY*unit}));
    };
    host.addEventListener('wheel',wheel,{passive:false});
    const restore=()=>{ scene.clear(); repaint(v=>v+1); };
    const canvas=paper.current!;
    canvas.addEventListener('contextrestored',restore);
    return () => {
      host.removeEventListener('wheel',wheel);
      canvas.removeEventListener('contextrestored',restore);
      clearTimeout(settle);
    };
  },[scene]);

  const c = {...cam,z:cam.z * size.font/cell};
  const selection = useMemo(()=>bounds(items,selected,textRight,bottom),[items,selected,cam.z,size.font]);
  const sheet = useBoardPaper(snapshot.id, items, content, g?.action==='resize');
  const baseline = g?.action === 'space' ? snap(g.points[0].y)
    : current === 'space' && !g && hover !== undefined ? snap((hover-c.y)/c.z) : undefined;
  const rectLasso = (m: Gesture) => m.action==='direct' || m.action==='lasso' && !m.secondary && m.tools.rectangle;
  const offset = (item: BoardItem) => g?.ids.has(item.id) && (g.action === 'move' || g.action === 'space') ? g : {dx:0,dy:0};
  // Keep the dry layer untouched while the pen is in contact.
  const moving=wheeling || g?.action==='hand' || !!pinch.current;
  const preview = g && ['move','space'].includes(g.action) ? revision : -1;
  useLayoutEffect(() => {
    scene.sync(items);
    const dry = fitCanvas(paper.current!,c);
    if (active===false || !size.w || !size.h) scene.clear();
    else if (preview<0 && !g?.eraser && items.length>=128) scene.draw(dry,moving);
    else for (const item of items) {
      if (item.kind !== 'ink' || (g?.action === 'eraser' && g.ids.has(item.id))) continue;
      const { dx,dy } = offset(item);
      const margin = penWidth(item.brush) * c.z;
      if ((item.right+dx)*c.z+c.x < -margin || (item.bottom+dy)*c.z+c.y < -margin ||
          (item.x+dx)*c.z+c.x > size.w+margin || (item.y+dy)*c.z+c.y > size.h+margin) continue;
      dry.save();
      if (item.color) dry.fillStyle=inkColors[item.color];
      dry.translate(dx,dy); drawStoredInk(dry,item); dry.restore();
    }
    for (const stroke of handoff.current.splice(0)) endNative(stroke,true);
  },[items,cam,size,preview,active,themeVersion,moving,scene]);
  useLayoutEffect(() => {
    if (g?.eraser && g.base === snapshot.text) g.eraser.repaint(paper.current!.getContext('2d')!);
  },[revision,g,snapshot.version]);
  useLayoutEffect(() => {
    const wet = fitCanvas(overlay.current!,c);
    const showSelection = selection && (!g || g.action==='move' || g.action==='hand');
    if (!g && !showSelection) return;
    const p = showSelection ? outline.current : g!.points, first = p[0], last = p[p.length-1];
    if (g?.action === 'pencil') {
      if (g.nativeToken !== undefined) return;
      wet.fillStyle = g.tools.color === 'auto' ? getComputedStyle(paper.current!).color : inkColors[g.tools.color];
      drawInk(wet,g.hold.snapped ? [first,last] : p,g.hold.snapped,brushFor(g.tools));
      return;
    }
    wet.fillStyle = wet.strokeStyle = getComputedStyle(overlay.current!).color;
    wet.lineWidth = 1.5/c.z; wet.setLineDash([5/c.z,4/c.z]); wet.beginPath();
    if (showSelection || g?.action === 'lasso' || g?.action==='direct' && g.dragged) {
      if (g?.action==='move') wet.translate(g.dx,g.dy);
      for (const point of g && rectLasso(g) ? rectangle(first,last) : p) wet.lineTo(point.x,point.y);
      wet.closePath(); wet.stroke(); wet.globalAlpha = 0.09; wet.fill();
    } else if (g?.action === 'eraser') {
      wet.arc(last.x,last.y,g.tools.radius*unitsPerMm,0,Math.PI*2); wet.stroke();
    }
  });
  function commit(changes:SourceChange[],version=snapshot.version) {
    if (disabled || doc.snapshot.conflict || !changes.length) return false;
    try { doc.edit(version,changes,'board'); return true; }
    catch (error) { context.reportError?.(String(error)); return false; }
  }
  function append(line:string) {
    const {text,version} = doc.snapshot, from = text.length;
    if (!isBoard(text)) { context.reportError?.('文档已不再是白板'); return false; }
    try { reader(text); }
    catch (error) { context.reportError?.(String(error)); return false; }
    return commit([{from,to:from,insert:(text.endsWith('\n')?'':'\n') + line}],version);
  }
  // A finished stroke has its own UUID and no offsets into the previous document.
  // Keep pen order even when AndroidX delivers several finished outlines at once.
  function flushInk(force = false) {
    const queue = pendingInk.current;
    while (queue.length) {
      const m = queue[0];
      if (!force && m.nativeToken !== undefined && m.outline === undefined) return;
      queue.shift();
      const p = m.points, straight = m.hold.snapped;
      const line = inkLine(crypto.randomUUID(), straight ? [p[0],p[p.length-1]] : p, straight,
        m.tools.color==='auto' ? undefined : m.tools.color,brushFor(m.tools),straight ? undefined : m.outline);
      if (m.nativeToken !== undefined) handoff.current.push(m);
      if (!append(line)) {
        endNative(m);
        continue;
      }
    }
  }
  // Resolve offsets by ID at commit time. Only a change to a target object can
  // invalidate a move or erase. Never patch stale positions into a newer file.
  function editTargets(m:Gesture, replace:(item:BoardItem)=>string) {
    const latest = doc.snapshot;
    const targets = reader(latest.text).filter(i=>m.ids.has(i.id));
    if (m.base !== undefined && !latest.text.startsWith(m.base)) {
      const old = new Map(boardReader()(m.base).filter(i=>m.ids.has(i.id)).map(i=>[i.id,i]));
      if (targets.length !== m.ids.size || targets.some(i=>{
        const before = old.get(i.id);
        return !before || m.base!.slice(before.from,before.to) !== latest.text.slice(i.from,i.to);
      })) {
        context.reportError?.('操作的白板对象已变化，请重新选择');
        return false;
      }
    }
    return commit(targets.map(i=>({from:i.from,to:i.to,insert:replace(i)})),latest.version);
  }
  function remove(ids:Set<string>) {
    commit(items.filter(i=>ids.has(i.id)).map(i=>({from:i.from,to:i.to,insert:''})));
    select(new Set()); clearEdit();
  }
  function history(redo:boolean, id?:string) {
    flushInk(true); reset(); select(new Set()); setDraft(undefined);
    if (!disabled) { if (redo) doc.redo(); else doc.undo(); }
    if (!id) return doc.snapshot;
    const item = reader(doc.snapshot.text).find(i=>i.id===id);
    return fragment(doc.snapshot,item?.kind==='text' ? item.source : '');
  }
  function local(e:PointerEvent, box = root.current!.getBoundingClientRect()):Point {
    return { x:e.clientX-box.left,y:e.clientY-box.top,pressure:e.pointerType==='pen' ? e.pressure : 0.55,time:e.timeStamp };
  }
  function world(p:Point) { return {...p,x:(p.x-c.x)/c.z,y:(p.y-c.y)/c.z}; }
  function erase(m:Gesture,a:Point,b:Point) {
    m.sweep?.push(b);
    m.eraser ??= new BoardEraser(scene.grid,m.ids);
    m.eraser.erase(a,b,m.tools.radius * unitsPerMm);
  }
  function pressureSample(m: Gesture, p: Point) {
    if (!m.pressure || m.action !== 'pencil' || m.hold.snapped) return;
    clearTimeout(pressureTimer.current);
    const delay = m.pressure.sample(p);
    if (delay === undefined) return;
    const activate = () => {
      if (gesture.current !== m || m.action !== 'pencil') return;
      clearTimeout(timer.current);
      endNative(m);
      m.action = 'eraser';
      m.base = doc.snapshot.text;
      // A preceding Android stroke may still be wet. Replay only this sweep
      // against its finished geometry on lift, including the contact point.
      if (pendingInk.current.length) m.sweep = [];
      scene.sync(reader(m.base));
      m.points = [p];
      erase(m,p,p);
      refresh();
    };
    if (delay === 0) activate();
    else pressureTimer.current = window.setTimeout(activate,delay);
  }
  function bottom(i:Block) {
    const el=root.current?.querySelector<HTMLElement>('[data-block="'+i.id+'"]');
    return i.y + (el?.offsetHeight || cell*2);
  }
  // A block's stored width is a wrapping limit. Measure the rendered text
  // only on hit testing, including any wider atomic content (tables/images).
  function textRight(block:Block) {
    const el=root.current?.querySelector<HTMLElement>('[data-block="'+block.id+'"]');
    const body=el?.querySelector<HTMLElement>('.cm-content');
    if (!el || !body) return block.right;
    const left=el.getBoundingClientRect().left;
    let right=left;
    const range=el.ownerDocument.createRange();
    const walker=el.ownerDocument.createTreeWalker(body,NodeFilter.SHOW_TEXT);
    for (let node=walker.nextNode(); node; node=walker.nextNode()) {
      if (!node.textContent?.trim() || node.parentElement?.closest('button,.cm-block-controls,table,svg,mjx-container,style,script')) continue;
      range.selectNodeContents(node);
      right=Math.max(right,range.getBoundingClientRect().right);
    }
    for (const atom of body.querySelectorAll('table,img,iframe,video,mjx-container,.cm-svg-diagram svg,.cm-mermaid svg'))
      right=Math.max(right,atom.getBoundingClientRect().right);
    return right>left ? block.x+(right-left+5)/c.z : block.right;
  }
  function hit(p:Point) {
    const r=4/c.z;
    let found: BoardItem | undefined;
    for (let i=blocks.length-1; i>=0; i--) {
      const block=blocks[i];
      if (p.x>=block.x && p.y>=block.y && p.y<=bottom(block) && p.x<=textRight(block)) {
        found=block;
        break;
      }
    }
    scene.grid.candidates({left:p.x-r,top:p.y-r,right:p.x+r,bottom:p.y+r},({stroke})=>{
      if ((!found || stroke.from>found.from) && intersectsInk(stroke.points,p,p,r,stroke.brush)) found=stroke;
    });
    return found;
  }
  function createDraft(p:Point,width:number) {
    const id=crypto.randomUUID(), x=snap(p.x), y=snap(p.y);
    setDraft({kind:'text',id,x,y,width,source:'',right:x+width,bottom:y+cell*2,start:0,from:0,to:0});
    setEditing(id); setCaret(undefined); select(new Set());
  }
  function tap(p:Point,e:Pick<ReactPointer,'clientX'|'clientY'|'pointerType'>,secondary=false) {
    const item=hit(p);
    const width=Math.max(8*cell,Math.min(24*cell,snap((size.w-c.x)/c.z-p.x-cell)));
    if (secondary) {
      context.openMenu({x:e.clientX,y:e.clientY,items:[
        {label:'插入文本块',onClick:()=>createDraft(p,width)},
        ...(item ? [{label:'删除',onClick:()=>remove(selected.has(item.id)?selected:new Set([item.id]))}] : []),
        {label:'撤销',onClick:()=>history(false)},{label:'重做',onClick:()=>history(true)}
      ]}); return;
    }
    if (item) {
      if (item.kind==='text' && (selected.has(item.id) || current==='type')) {
        select(new Set()); setEditing(item.id); setCaret({x:e.clientX,y:e.clientY}); return;
      }
      const r=5/c.z;
      outline.current=rectangle({...p,x:item.x-r,y:item.y-r},{...p,x:(item.kind==='text'?textRight(item):item.right)+r,y:(item.kind==='text'?bottom(item):item.bottom)+r});
      select(new Set([item.id])); return;
    }
    select(new Set());
    if (e.pointerType==='mouse' || current==='type') createDraft(p,width);
  }
  useLayoutEffect(()=>{
    if (!editing || !caret) return;
    const el=root.current?.querySelector<HTMLElement>('[data-block="'+editing+'"] .cm-editor');
    const view=el && EditorView.findFromDOM(el);
    if (!view) return;
    const frame=requestAnimationFrame(()=>{
      const anchor=view.posAtCoords(caret) ?? view.state.doc.length;
      view.dispatch({selection:{anchor}}); view.focus();
    });
    return ()=>cancelAnimationFrame(frame);
  },[editing,caret]);

  function beginGesture(pointer:number, origin:Point, action:Gesture['action'], ids:Set<string>, direct=false, secondary=false):Gesture {
    const m:Gesture = { action, direct, secondary, dragged:false, pointer, origin, points:[world(origin)], camera:cam, ids, dx:0, dy:0,
      tools:prefs,base:['eraser','move','space','resize'].includes(action)?doc.snapshot.text:undefined,hold:new HoldToStraighten() };
    gesture.current=m;
    boardContact.set(m,doc);
    return m;
  }
  function down(e:ReactPointer) {
    const target = e.target as Element;
    if (target.closest('.board-tools,.board-options,.board-delete,.board-pin')) return;
    setOptions(undefined); setHover(undefined);
    const handle = target.closest<HTMLElement>('[data-grip]');
    const host = root.current!, origin = local(e.nativeEvent), p = world(origin);
    const isTouch=e.pointerType==='touch';
    const pen=e.pointerType==='pen';
    if (pen) penPoint.current=origin;
    if (isTouch && gesture.current && !touches.current.size) return;
    if (pinch.current && !isTouch) return;
    if (isTouch) {
      touches.current.set(e.pointerId,origin);
      if (touches.current.size>=2) {
        e.preventDefault(); secondaryPen.current=undefined; cancel(); clearEdit(); select(new Set());
        for (const id of touches.current.keys()) if (host.hasPointerCapture(id)===false) host.setPointerCapture(id);
        if (touches.current.size===2) {
          const [a,b]=touches.current.values();
          pinch.current=boardTransform(a,b);
        }
        return;
      }
    }
    const activeBlock = target.closest<HTMLElement>('[data-active=true][data-block]');
    const activeText = activeBlock && blocks.find(block => block.id === activeBlock.dataset.block);
    if (!readOnly && target.closest('.cm-host') && e.button!==1 && (!pen || current==='type' && !secondaryPen.current) &&
        ((activeBlock && (!activeText || p.x<=textRight(activeText))) || target.closest('a,iframe,.cm-hmd-internal-link,.cm-link'))) return;
    if (gesture.current) {
      if (e.pointerType!=='pen') return;
      reset();
    }
    e.preventDefault(); host.setPointerCapture(e.pointerId);
    host.focus({preventScroll:true});
    let action:Gesture['action']=pointerAction(e.pointerType,e.button,e.buttons,current,disabled,spaceKey.current || e.altKey);
    const temporary = pen && !!secondaryPen.current && !disabled;
    if (temporary) action='lasso';
    if (action !== 'pencil' && pendingInk.current.length) {
      flushInk(true);
      scene.sync(reader(doc.snapshot.text));
    }
    const direct=action==='direct' || action==='space' && e.pointerType!=='pen';
    const ids = new Set<string>();
    const margin=8/c.z;
    const inBox=selection && p.x>=selection.x-margin && p.x<=selection.right+margin &&
      p.y>=selection.y-margin && p.y<=selection.bottom+margin;
    if (temporary) {
      clearEdit();
    } else if (handle && !disabled && !draft && (direct || current==='type')) {
      action=handle.dataset.grip==='width' ? 'resize' : 'move';
      ids.add(handle.dataset.id!);
    } else {
      clearEdit();
      if ((action==='direct'|| action==='pencil' || action==='lasso' && e.button!==2) && inBox) {
        action='move'; selected.forEach(id=>ids.add(id));
      } else if (action==='pencil' && selection && !hit(p)) {
        select(new Set());
        return; // The entire contact only dismisses the selection.
      } else if (action!=='direct' && action!=='space' && e.button!==2) select(new Set());
    }
    const m=beginGesture(e.pointerId,origin,action,ids,direct,temporary || e.button===2);
    m.pen=pen;
    if (temporary) secondaryPen.current!.preview=m;
    if (action==='space') {
      for (const item of items) if (item.y>=snap(p.y)) ids.add(item.id);
      m.dy=0;
    }
    if (action==='eraser') erase(m,p,p);
    if (action==='pencil') {
      m.points = [quantize(p,origin.time)];
      if (prefs.pressureErase && armed.current) {
        m.pressure = new PressureDwell(prefs,c.z);
        pressureSample(m,p);
      }
      if (isAndroid() && m.action === 'pencil') {
        const token = m.nativeToken = ++nextInkToken, brush = brushFor(prefs);
        const paint = paper.current!.getContext('2d')!;
        paint.save();
        paint.fillStyle = prefs.color === 'auto' ? getComputedStyle(paper.current!).color : inkColors[prefs.color];
        const color = parseInt(String(paint.fillStyle).slice(1),16);
        paint.restore();
        const ratio = devicePixelRatio;
        void nativeHost.boardInk({ token, ...brush, color: color | 0xff000000,
          x:e.clientX*ratio, y:e.clientY*ratio, scale:c.z*ratio, size:penWidth(brush)*c.z*ratio })
          .catch(() => false).then(result => {
            if (m.nativeToken !== token) return;
            if (result === false) m.nativeToken = undefined;
            else m.outline = typeof result === 'string' ? result : '';
            if (gesture.current === m) refresh();
            flushInk();
          });
      }
      m.hold.begin(origin,performance.now());
      const check = () => {
        if (gesture.current!==m) return;
        if (m.hold.trySnap(performance.now(),prefs.delay)) {
          endNative(m);
          clearTimeout(pressureTimer.current);
          refresh();
        }
        else timer.current=window.setTimeout(check,35);
      };
      if (prefs.straighten) timer.current=window.setTimeout(check,prefs.delay);
    }
    refresh();
  }
  function move(e:ReactPointer) {
    const box=root.current!.getBoundingClientRect(), pos=local(e.nativeEvent,box);
    if (e.pointerType==='pen') penPoint.current=pos;
    if (!gesture.current && current==='space' && e.pointerType!=='touch' && !e.buttons) {
      setHover((e.target as Element).closest('.board-tools,.board-options') ? undefined : pos.y);
    }
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId,pos);
      if (pinch.current && touches.current.size>=2) {
        // Browsers deliver one pointer at a time. Sample both together like
        // Android MotionEvent, or a parallel drag briefly looks like a pinch.
        transformFrame.current ??= requestAnimationFrame(applyTransform);
        return;
      }
    }
    const m=gesture.current;
    if (!m || m.pointer!==e.pointerId) return;
    if (!m.dragged && distance(pos,m.origin)>(e.pointerType==='touch'?7:3)) {
      m.dragged=true;
      if (m.action==='direct' || m.action==='space' || m.secondary && secondaryPen.current?.preview!==m) select(new Set());
    }
    if (m.action==='hand') {
      if (e.ctrlKey || e.metaKey) {
        setCamera(zoom(m.camera,m.camera.z*Math.exp((pos.x+pos.y-m.origin.x-m.origin.y)*0.005),m.origin.x,m.origin.y));
        return;
      }
      const k = disabled || e.pointerType==='touch' ? 1 : m.tools.panSpeed/100;
      setCamera({...m.camera,x:m.camera.x+(pos.x-m.origin.x)*k,y:m.camera.y+(pos.y-m.origin.y)*k}); return;
    }
    const samples = e.nativeEvent.getCoalescedEvents?.();
    const previous=m.points[m.points.length-1];
    for (const event of samples?.length ? samples : [e.nativeEvent]) {
      const screen=event===e.nativeEvent ? pos : local(event,box), raw=world(screen);
      // Pressure can change at an identical coordinate.
      pressureSample(m,raw);
      const p=m.action==='pencil' ? quantize(raw,m.origin.time) : raw, last=m.points[m.points.length-1];
      if (distance(last,p)<0.15/c.z) continue;
      if (m.action==='eraser') {
        erase(m,last,p);
        m.points[0]=p;
        continue;
      }
      if (m.action==='pencil') m.hold.move(screen,performance.now(),2.5);
      m.points.push(p);
    }
    if (m.nativeToken !== undefined || previous===m.points[m.points.length-1]) return;
    // The cursor and dirty area are the only changes during a sweep. Do not
    // reconcile the text editors or reset either full-size canvas per sample.
    if (m.eraser && m===g && current==='eraser') {
      if (eraseFrame.current===undefined) {
        const radius=m.tools.radius*unitsPerMm;
        eraseFrame.current=requestAnimationFrame(()=>{
          eraseFrame.current=undefined;
          if (gesture.current!==m || m.base!==doc.snapshot.text) return;
          m.eraser!.repaint(paper.current!.getContext('2d')!);
          const wet=overlay.current!.getContext('2d')!, last=m.points[0];
          const pad=radius+4/c.z;
          wet.clearRect(previous.x-pad,previous.y-pad,2*pad,2*pad);
          wet.beginPath(); wet.arc(last.x,last.y,radius,0,Math.PI*2); wet.stroke();
        });
      }
      return;
    }
    m.dx=snap((pos.x-m.origin.x)/c.z); m.dy=snap((pos.y-m.origin.y)/c.z);
    if (m.action==='space') {m.dx=0; m.dy=m.dragged ? Math.max(cell,m.dy) : 0;}
    refresh();
  }
  function up(e:ReactPointer) {
    if (e.target instanceof Element && e.target.closest('.board-tools,.board-options,.board-delete,.board-pin')) return;
    if (touches.current.has(e.pointerId) && transformFrame.current !== undefined) {
      cancelAnimationFrame(transformFrame.current);
      applyTransform();
    }
    if (touches.current.delete(e.pointerId) && pinch.current) {
      cancelTransform();
      if (touches.current.size>=2) {
        const [a,b]=touches.current.values();
        pinch.current=boardTransform(a,b);
      }
      if (readOnly && touches.current.size===1) {
        const [[pointer,origin]]=touches.current;
        beginGesture(pointer,origin,'hand',new Set());
      }
      refresh();
    }
    const m=gesture.current;
    if (!m || m.pointer!==e.pointerId) return;
    move(e); cancel(true);
    if (m.action==='space' && e.pointerType!=='touch') {
      const pos=local(e.nativeEvent);
      if (pos.x>=0 && pos.x<size.w && pos.y>=0 && pos.y<size.h) setHover(pos.y);
    }
    if (m.action==='hand' || disabled) { endNative(m); return; }
    if (m===secondaryPen.current?.preview) return;
    const p=m.points,first=p[0],last=p[p.length-1];
    if (!m.dragged && (m.direct || m.secondary) && m.action!=='resize') {
      tap(first,e,m.secondary); return;
    }
    switch (m.action) {
      case 'pencil':
        armed.current = true;
        pendingInk.current.push(m);
        flushInk();
        // Never strand a real stroke on a lost native callback.
        if (pendingInk.current.includes(m)) window.setTimeout(() => {
          if (pendingInk.current.includes(m)) {
            m.outline ??= '';
            flushInk();
          }
        }, 1500);
        break;
      case 'eraser': {
        if (m.sweep) {
          flushInk(true);
          const latest=doc.snapshot.text;
          if (latest.startsWith(m.base!)) {
            m.base=latest;
            scene.sync(reader(latest));
            const sweep=m.sweep;
            m.sweep=undefined;
            m.eraser=undefined;
            for (let i=0;i<sweep.length;i++) erase(m,sweep[i-1] ?? sweep[i],sweep[i]);
          }
        }
        if (m.ids.size) editTargets(m,()=> '');
        break;
      }
      case 'type': {
        const width = Math.abs(m.dx)>=cell*5 ? Math.abs(m.dx) : Math.max(8*cell,Math.min(24*cell,snap((size.w-local(e.nativeEvent).x)/c.z-cell)));
        if (hit(first)?.kind==='text') tap(first,e);
        else createDraft({...first,x:Math.min(first.x,last.x)},width);
        break;
      }
      case 'direct':
      case 'lasso': finishLasso(m); break;
      default:
        if (!m.dx && !m.dy) return;
        if (editTargets(m,i=>m.action==='resize' ? moved(i,0,0,m.dx) : moved(i,m.dx,m.dy))
            && m.action==='move' && selected.size) {
          outline.current=outline.current.map(q=>({...q,x:q.x+m.dx,y:q.y+m.dy}));
        }
    }
  }
  function finishLasso(m:Gesture) {
    const p=m.points,first=p[0],last=p[p.length-1];
    const latest=reader(doc.snapshot.text);
    scene.sync(latest);
    const ring=rectLasso(m) ? rectangle(first,last) : p;
    const box={left:Infinity,top:Infinity,right:-Infinity,bottom:-Infinity};
    for (const q of ring) {
      box.left=Math.min(box.left,q.x); box.right=Math.max(box.right,q.x);
      box.top=Math.min(box.top,q.y); box.bottom=Math.max(box.bottom,q.y);
    }
    for (const i of boardBlocks(latest)) {
      if (i.x<box.left || i.x>box.right || i.y<box.top || i.y>box.bottom) continue;
      const right=textRight(i);
      if (right>box.right) continue;
      const path=rectangle({...first,x:i.x,y:i.y},{...first,x:right,y:bottom(i)});
      if (path.every(q=>inside(q.x,q.y,ring))) m.ids.add(i.id);
    }
    scene.grid.candidates(box,({stroke})=>{
      if (enclosesInk(stroke.points,ring,stroke.brush)) m.ids.add(stroke.id);
    });
    outline.current=ring; select(m.ids);
  }
  function penSecondary(phase: PenPhase) {
    const held=secondaryPen.current;
    if (phase==='begin') {
      if (disabled || pinch.current || touches.current.size) return;
      setOptions(undefined);
      secondaryPen.current={};
      refresh();
      const active=gesture.current;
      if (active?.pen && penPoint.current) {
        cancel();
        flushInk(true);
        const preview=beginGesture(active.pointer,penPoint.current,'lasso',new Set(),false,true);
        preview.pen=true;
        secondaryPen.current.preview=preview;
      }
      return;
    }
    secondaryPen.current=undefined;
    if (!held) return;
    refresh();
    if (held.preview && gesture.current===held.preview) cancel();
    if (phase==='cancel' || disabled || pinch.current) return;
    if (phase==='commit') {
      if (held.preview) finishLasso(held.preview);
      return;
    }
    const rect=root.current!.getBoundingClientRect();
    const pos=penPoint.current ?? {x:rect.width/2,y:rect.height/2,pressure:0,time:0};
    tap(world(pos),{pointerType:'pen',clientX:rect.left+pos.x, clientY:rect.top+pos.y},true);
  }
  const changeTool=(value:Tool)=>{ reset(); setTool(value); clearEdit(); if (value!=='pencil') select(new Set()); root.current?.focus({preventScroll:true}); };
  function choosePen(color: BoardTools['color']) {
    if (prefs.color === color) return choose('pencil');
    changeTool('pencil');
    update({ ...prefs, color });
  }
  function choose(value: Tool) {
    if (current===value && !editing && !disabled && Object.hasOwn(optionNames,value)) {
      const open = !options;
      changeTool(value);
      if (open) setOptions(value as OptionTool);
    } else changeTool(value);
  }
  // Releasing the temporary lasso must keep its selection available for moving or pinning.
  function shortcut(value: Tool) {
    if (tool !== 'lasso') return changeTool(value);
    setOptions(undefined);
    setTool(value);
  }
  useBoardPenKeys(!settingsOpen && !disabled && active!==false && activeView===(context.navigationId??'main'),tool,shortcut,history,penSecondary);
  const button=(name:string,label:string,action:()=>void,pressed?:boolean,off=false)=>
    <button key={name} type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={off}
      onClick={action}><Icon name={name} size={20}/></button>;
  const step=(z:number)=>setCamera(zoom(cam,z,size.w/2,size.h/2));
  const limit = useHeadingLimit();
  const marks = useMemo(() => {
    if (active === false) return [];
    return textItems.flatMap(({ block }) => extractMetadata(block.source).headings
      .filter(h => h.level <= limit).map(h => ({ ...h, block })))
      .sort((a,b) => a.block.y - b.block.y || a.block.x - b.block.x || a.from - b.from);
  }, [textItems, limit, active]);
  const [location, setLocation] = useState<string>();
  const identity = (mark: typeof marks[number]) => mark.block.id + ':' + mark.from;
  const jump = (index: number) => {
    const mark = marks[index], block = mark.block;
    const host = root.current?.querySelector<HTMLElement>(`[data-block="${block.id}"] .cm-editor`);
    const editor = host && EditorView.findFromDOM(host);
    const offset = editor ? editor.lineBlockAt(mark.from).top + editor.contentDOM.offsetTop : 0;
    setCamera({ ...cam, x: Math.max(96, (size.w - block.width * c.z) / 2) - block.x * c.z,
      y: size.h * 0.22 - (block.y + offset) * c.z });
    setLocation(identity(mark));
  };
  return <><div ref={root} tabIndex={0} className="whiteboard" data-tool={current}
    data-reading={readOnly} data-toolbar={edge} data-compact-tools={compact}
    onPointerDownCapture={down} onPointerMove={move} onPointerUpCapture={up}
    onPointerLeave={()=>setHover(undefined)}
    onContextMenu={e=>{if (!(e.target as Element).closest('.cm-host')) e.preventDefault();}}
    onKeyUp={e=>{if(e.code==='Space') spaceKey.current=false;}}
    onPointerCancel={e=>{if (touches.current.has(e.pointerId) || gesture.current?.pointer===e.pointerId) reset();}} onLostPointerCapture={e=>{ if (gesture.current?.pointer===e.pointerId) reset(); }}
    onKeyDown={e=>{
      if (e.key==='Escape') { changeTool(tool); select(new Set()); return; }
      if ((e.target as Element).closest('.cm-host,.board-options')) return;
      if (e.code==='Space') { e.preventDefault(); spaceKey.current=true; }
      if (!disabled && (e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') { e.preventDefault(); history(e.shiftKey); }
      if (!disabled && selected.size && ['Backspace','Delete'].includes(e.key)) { e.preventDefault(); remove(selected); }
    }}>
    <i className="board-em"/>
    <div className="board-paper" style={{left:c.x,top:c.y,width:sheet.width*c.z,height:sheet.height*c.z,
      backgroundSize:cell*c.z+'px '+cell*c.z+'px'}}/>
    <div ref={content} className="board-content" style={{transform:'translate('+c.x+'px,'+c.y+'px) scale('+c.z+')'}}>
      {textItems.map(({block:i,display})=>{
        const {dx,dy}=offset(i), resize=g?.action==='resize' && g.ids.has(i.id) ? g.dx : 0;
        const edit=editing===i.id && !disabled;
        return <div key={i.id} className="board-block" data-block={i.id} data-active={edit}
          style={{left:i.x+dx,top:i.y+dy,width:Math.max(cell*5,i.width+resize)}}
          >
          <MarkdownView snapshot={display} context={ctx} layout="embedded" mode={edit?'live':'reading'}
            extensions={extensions} showTitle={false} autoFocus={edit && editing===i.id}
            onChange={(changes,v,origin)=>{
              if (i.id!==draft?.id) return editBlock(doc,i,changes,v,origin);
              let text=i.source;
              for(const change of [...changes].reverse()) text=text.slice(0,change.from)+change.insert+text.slice(change.to);
              if (!text.trim()) setDraft({...i,source:text});
              else {
                append(blockLine(i.id,i.x,i.y,i.width,text));
                setDraft(undefined);
              }
              return fragment(doc.snapshot,text);
            }}
            onUndo={()=>history(false,i.id)} onRedo={()=>history(true,i.id)}
            onSave={()=>void doc.save().catch(error=>context.reportError?.(String(error)))}/>
          {(edit || selected.size===1 && selected.has(i.id)) && !draft && <>
            <button data-grip="move" data-id={i.id} title="移动文本块">⠿</button>
            <button data-grip="width" data-id={i.id} title="调整宽度"/>
            {editing===i.id && <button className="board-delete" title="删除文本块" onClick={()=>remove(new Set([i.id]))}><Icon name="trash"/></button>}
          </>}
        </div>;
      })}
    </div>
    <canvas ref={paper}/>
    <canvas ref={overlay} className="board-overlay"/>
    {baseline !== undefined && <div className="board-space-guide" style={{top:baseline*c.z+c.y}}>
      {g?.action==='space' && g.dy>0 && <span style={{height:g.dy*c.z}}><output>+{g.dy/cell} 格</output></span>}
    </div>}
    {selection && <div className="board-selection" style={{
      left:(selection.x+(g?.action==='move'?g.dx:0))*c.z+c.x-6,top:(selection.y+(g?.action==='move'?g.dy:0))*c.z+c.y-6,
      width:(selection.right-selection.x)*c.z+12,height:(selection.bottom-selection.y)*c.z+12}}>
      <button className="board-delete" title="删除选区" onClick={()=>remove(selected)}><Icon name="trash"/></button>
      <button className="board-pin" title="钉到 AI 对话" aria-label="钉到 AI 对话" onClick={e=>{
        const picked = items.filter(item => selected.has(item.id));
        if (!picked.length) return;
        const pin = boardPin(doc.id, snapshot.version, picked);
        const anchor = { x: e.clientX, y: e.clientY, width: 1, height: 1 };
        void useStore.getState().openFloatingAgent({ pin, anchor }).catch(error => context.reportError?.(String(error)));
      }}><Icon name="agent-pin"/></button>
    </div>}
    {model.error && <div role="alert" className="editor-error">{model.error}，请切到源码模式检查。</div>}
    {toolError && <div role="alert" className="editor-error">{toolError} <button onClick={()=>void flush()}>重试</button></div>}
    {!readOnly && <div ref={bar} className="board-tools" role="toolbar" aria-label="白板工具" aria-orientation={horizontal ? 'horizontal' : 'vertical'}>
      <button type="button" className="board-handle" aria-expanded={!collapsed}
        title={collapsed?'展开工具栏（可自由拖动）':'收起工具栏（可自由拖动）'}
        aria-label={collapsed?'展开工具栏':'收起工具栏'}
        {...handle}>
        {collapsed ? <Icon name={current} size={20}/> : <span/>}
      </button>
      {!collapsed && <>
      {(['auto','red','blue'] as const).map(color => {
        const label = { auto: '钢笔', red: '红色钢笔', blue: '蓝色钢笔' }[color];
        return <button key={color} type="button" className="board-pen" title={label}
          aria-label={color === 'auto' ? '主题色钢笔' : label} aria-pressed={current === 'pencil' && prefs.color === color}
          disabled={disabled} style={{color: color === 'auto' ? 'var(--text-normal)' : inkColors[color]}}
          onClick={() => choosePen(color)}><Icon name="pencil" size={21}/></button>;
      })}
      {(Object.keys(tools) as Tool[]).filter(t=>t!=='pencil').map(t=>button(t,tools[t],()=>choose(t),current===t,disabled&&t!=='hand'))}
      <hr/>
      {button('undo','撤销',()=>history(false),undefined,disabled)}
      {button('redo','重做',()=>history(true),undefined,disabled)}
      <hr/>
      {button('plus','放大',()=>step(cam.z+0.25))}
      <button className="board-scale" title="恢复原始大小" onClick={()=>step(1)}>{Math.round(cam.z*100)}%</button>
      {button('minus','缩小',()=>step(cam.z-0.25))}
      {button(locked?'lock':'unlock',locked?'解锁缩放':'锁定缩放',()=>setLocked(!locked),locked)}
      </>}
    </div>}
    {options && !disabled && <BoardToolOptions tool={options} tools={prefs} update={update} close={()=>setOptions(undefined)}/>}
  </div>
    {active !== false && <>
      <PageTabNav viewId={context.navigationId ?? 'main'} />
      <HeadingRail marks={marks} current={marks.findIndex(m => identity(m) === location)} jump={jump} />
    </>}
  </>;
}
