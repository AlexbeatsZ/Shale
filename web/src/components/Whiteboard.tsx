import { getActiveNavigationId, subscribeActiveNavigation } from '../lib/activeEditor';
import { useSyncExternalStore } from 'react';
import { useBoardPenKeys } from '../lib/boardPenKeys';
import { isAndroid } from '../lib/platform';
import { EditorView } from '@codemirror/view';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { HeadingRail } from './HeadingNav';
import { useHeadingLimit } from '../lib/documentViewSettings';
import PageTabNav from './PageTabNav';
import { extractMetadata, type DocumentSession, type SourceChange } from '@shale/markdown-core';
import type { RenderContext } from '../lib/renderContext';
import { nativeVimDisabled } from '../lib/nativeVim';
import { boardReader, blockLine, cell, editBlock, fragment, inkLine, inside, enclosesInk, moved, snap, type BoardItem, type Block, pointerAction, rectangle } from '../lib/board';
import { drawInk, HoldToStraighten, intersectsInk, type Point } from '../lib/boardInk';
import { boardPin } from '../lib/boardPin';
import { useStore } from '../lib/store';
import MarkdownView from './MarkdownView';
import Icon from './Icon';
import '../styles/whiteboard.css';

const tools = { pencil:'钢笔', eraser:'橡皮', lasso:'套索', hand:'抓手', type:'插入文本块', space:'插入空白空间' };
type Tool = keyof typeof tools;
type Camera = { x: number; y: number; z: number };
type Gesture = {
  action: Tool | 'move' | 'resize' | 'direct'; direct:boolean; secondary:boolean; dragged:boolean; pointer: number; origin: Point; points: Point[]; version: number;
  camera: Camera; ids: Set<string>; dx: number; dy: number; hold: HoldToStraighten;
};
const extensions = [nativeVimDisabled.of(true)];
const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y);
function zoom(c: Camera, z: number, x: number, y: number) {
  z = Math.min(6, Math.max(0.15,z));
  return { x: x - (x-c.x)*z/c.z, y: y - (y-c.y)*z/c.z, z };
}
function fitCanvas(canvas: HTMLCanvasElement, c: Camera) {
  const ratio = Math.min(3, devicePixelRatio);
  const w = Math.ceil(canvas.clientWidth*ratio), h = Math.ceil(canvas.clientHeight*ratio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d')!;
  ctx.resetTransform(); ctx.clearRect(0,0,w,h);
  ctx.setTransform(c.z*ratio,0,0,c.z*ratio,c.x*ratio,c.y*ratio);
  ctx.fillStyle = ctx.strokeStyle = getComputedStyle(canvas).color;
  return ctx;
}
function bounds(items: BoardItem[], ids: Set<string>) {
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const item of items) if (ids.has(item.id)) {
    x = Math.min(x,item.x); y = Math.min(y,item.y);
    right = Math.max(right,item.right); bottom = Math.max(bottom,item.bottom);
  }
  return x === Infinity ? null : { x,y,right,bottom };
}

export default function Whiteboard({ doc, context, active, readOnly }: {
  doc: DocumentSession; context: RenderContext; active?: boolean; readOnly: boolean;
}) {
  const snapshot = doc.snapshot;
  const root = useRef<HTMLDivElement>(null), paper = useRef<HTMLCanvasElement>(null), overlay = useRef<HTMLCanvasElement>(null);
  const reader = useMemo(boardReader,[doc]);
  const model = useMemo(() => {
    try { return { items:reader(snapshot.text) }; }
    catch (e) { return { items:[] as BoardItem[], error:String(e) }; }
  },[reader,snapshot.text]);
  const { items } = model;
  const [tool,setTool] = useState<Tool>('pencil');
  const [locked,setLocked] = useState(false);
  const [cam,setCamera] = useState<Camera>({x:0,y:0,z:1});
  const outline = useRef<Point[]>([]);
  const [selected,select] = useState(new Set<string>());
  const [editing,setEditing] = useState('');
  const [size,setSize] = useState({w:0,h:0,font:16});
  const [themeVersion,repaint] = useState(0);
  const [revision,redraw] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  const spaceKey=useRef(false);
  const [draft,setDraft]=useState<Block>();
  const [caret,setCaret]=useState<{x:number;y:number}>();
  const activeView=useSyncExternalStore(subscribeActiveNavigation,getActiveNavigationId);
  const clearEdit=()=>{ setEditing(''); setDraft(undefined); setCaret(undefined); };
  const touches = useRef(new Map<number,Point>());
  const timer = useRef<number>(), frame = useRef<number>();
  const pinch = useRef<{a:Point;b:Point;camera: Camera}>();
  const disabled = !!(snapshot.locked || readOnly || model.error);
  const current = disabled ? 'hand' : tool;
  const ctx = useMemo(() => ({ ...context, sourceFragment:true, renameTitle:undefined }),[context]);
  const selection = useMemo(()=>bounds(items,selected),[items,selected]);
  const g = gesture.current;
  const textItems = useMemo(()=>(draft ? [...items,draft] : items).filter((i):i is Extract<BoardItem,{kind:'text'}>=>i.kind==='text').map(i=>({block:i,display:fragment(snapshot,i.source)})),[items,snapshot,draft]);
  function refresh() {
    if (frame.current === undefined) frame.current = requestAnimationFrame(() => {
      frame.current = undefined; redraw(n => n+1);
    });
  }
  function cancel() {
    clearTimeout(timer.current); gesture.current = null; refresh();
  }
  function reset() {
    spaceKey.current=false; cancel(); touches.current.clear(); pinch.current = undefined;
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
      clearTimeout(timer.current); clearInterval(interval);
      if (frame.current !== undefined) cancelAnimationFrame(frame.current);
      frame.current = undefined;
      window.removeEventListener('blur',reset); document.removeEventListener('visibilitychange',pulse);
    };
  },[active]);
  useLayoutEffect(() => {
    const el = root.current!;
    const observer = new ResizeObserver(() => setSize({w:el.clientWidth,h:el.clientHeight,font:parseFloat(getComputedStyle(el).fontSize)}));
    observer.observe(el); observer.observe(el.querySelector('.board-em')!);
    const theme = new MutationObserver(()=>repaint(v=>v+1));
    theme.observe(document.body,{attributes:true,attributeFilter:['class','style']});
    theme.observe(document.documentElement,{attributes:true,attributeFilter:['class','style']});
    return () => { observer.disconnect(); theme.disconnect(); };
  },[]);
  useEffect(() => {
    const host = root.current!;
    const wheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.board-tools')) return;
      e.preventDefault();
      if (gesture.current) return;
      const rect = host.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        if (!locked) setCamera(c => zoom(c, c.z*Math.exp(-e.deltaY*unit*0.01),e.clientX-rect.left,e.clientY-rect.top));
      } else if (e.shiftKey && !e.deltaX) setCamera(c=>({...c,x:c.x-e.deltaY*unit}));
      else setCamera(c => ({...c,x:c.x-e.deltaX*unit,y:c.y-e.deltaY*unit}));
    };
    host.addEventListener('wheel',wheel,{passive:false});
    return () => host.removeEventListener('wheel',wheel);
  },[locked]);

  const c = {...cam,z:cam.z * size.font/cell};
  const offset = (item: BoardItem) => g?.ids.has(item.id) && (g.action === 'move' || g.action === 'space') ? g : {dx:0,dy:0};
  // Keep the dry layer untouched while the pen is in contact.
  const preview = g && ['move','space','eraser'].includes(g.action) ? revision : -1;
  useLayoutEffect(() => {
    const dry = fitCanvas(paper.current!,c);
    for (const item of items) {
      if (item.kind !== 'ink' || (g?.action === 'eraser' && g.ids.has(item.id))) continue;
      const { dx,dy } = offset(item);
      if ((item.right+dx)*c.z+c.x < -5 || (item.bottom+dy)*c.z+c.y < -5 ||
          (item.x+dx)*c.z+c.x > size.w+5 || (item.y+dy)*c.z+c.y > size.h+5) continue;
      dry.save();
      if (item.color==='red') dry.fillStyle='#df3846';
      dry.translate(dx,dy); drawInk(dry,item.points,true,item.straight); dry.restore();
    }
  },[items,cam,size,preview,active,themeVersion]);
  useLayoutEffect(() => {
    const wet = fitCanvas(overlay.current!,c);
    const showSelection = selection && (!g || g.action==='move' || g.action==='hand');
    if (!g && !showSelection) return;
    const p = showSelection ? outline.current : g!.points, first = p[0], last = p[p.length-1];
    if (g?.action === 'pencil') { wet.fillStyle = getComputedStyle(paper.current!).color; drawInk(wet,g.hold.snapped ? [first,last] : p,false,g.hold.snapped); }
    wet.fillStyle = wet.strokeStyle = getComputedStyle(overlay.current!).color;
    wet.lineWidth = 1.5/c.z; wet.setLineDash([5/c.z,4/c.z]); wet.beginPath();
    if (showSelection || g?.action === 'lasso' || g?.action==='direct' && g.dragged) {
      if (g?.action==='move') wet.translate(g.dx,g.dy);
      for (const point of g?.action==='direct' ? rectangle(first,last) : p) wet.lineTo(point.x,point.y);
      wet.closePath(); wet.stroke(); wet.globalAlpha = 0.09; wet.fill();
    } else if (g?.action === 'space' && g.dragged) {
      wet.rect(-c.x/c.z,snap(first.y),size.w/c.z,g.dy);
      wet.stroke(); wet.globalAlpha = 0.12; wet.fill();
    } else if (g?.action === 'eraser') {
      wet.arc(last.x,last.y,10/c.z,0,Math.PI*2); wet.stroke();
    }
  });
  function commit(changes:SourceChange[],version=snapshot.version) {
    if (disabled || doc.snapshot.conflict) return;
    try { doc.edit(version,changes,'board'); }
    catch (error) { context.reportError?.(String(error)); }
  }
  function append(line:string,version:number) {
    const from = snapshot.text.length;
    commit([{from,to:from,insert:(snapshot.text.endsWith('\n')?'':'\n') + line}],version);
  }
  function remove(ids:Set<string>) {
    commit(items.filter(i=>ids.has(i.id)).map(i=>({from:i.from,to:i.to,insert:''})));
    select(new Set()); clearEdit();
  }
  function history(redo:boolean, id?:string) {
    reset(); select(new Set()); setDraft(undefined);
    if (!disabled) { if (redo) doc.redo(); else doc.undo(); }
    if (!id) return doc.snapshot;
    const item = reader(doc.snapshot.text).find(i=>i.id===id);
    return fragment(doc.snapshot,item?.kind==='text' ? item.source : '');
  }
  function local(e:PointerEvent):Point {
    const box = root.current!.getBoundingClientRect();
    return { x:e.clientX-box.left,y:e.clientY-box.top,pressure:e.pointerType==='pen' ? e.pressure : 0.55,time:e.timeStamp };
  }
  function world(p:Point) { return {...p,x:(p.x-c.x)/c.z,y:(p.y-c.y)/c.z}; }
  function erase(m:Gesture,a:Point,b:Point) {
    const r = 10/c.z;
    for (const i of items) if (i.kind==='ink' && !m.ids.has(i.id) &&
      i.x<=Math.max(a.x,b.x)+r && i.y<=Math.max(a.y,b.y)+r && i.right>=Math.min(a.x,b.x)-r &&
      i.bottom>=Math.min(a.y,b.y)-r && intersectsInk(i.points,a,b,r)) m.ids.add(i.id);
  }
  function bottom(i:Block) {
    const el=root.current?.querySelector<HTMLElement>('[data-block="'+i.id+'"]');
    return i.y + (el?.offsetHeight || cell*2);
  }
  function hit(p:Point) {
    return [...items].reverse().find(i=>i.kind==='text'
      ? p.x>=i.x && p.x<=i.right && p.y>=i.y && p.y<=bottom(i)
      : intersectsInk(i.points,p,p,4/c.z));
  }
  function createDraft(p:Point,width:number) {
    const id=crypto.randomUUID(), x=snap(p.x), y=snap(p.y);
    setDraft({kind:'text',id,x,y,width,source:'',right:x+width,bottom:y+cell*2,start:0,from:0,to:0});
    setEditing(id); setCaret(undefined); select(new Set());
  }
  function tap(p:Point,e:ReactPointer,secondary=false) {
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
      outline.current=rectangle({...p,x:item.x-r,y:item.y-r},{...p,x:item.right+r,y:(item.kind==='text'?bottom(item):item.bottom)+r});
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

  function down(e:ReactPointer) {
    const target = e.target as Element;
    if (target.closest('.board-tools,.board-delete,.board-pin')) return;
    const handle = target.closest<HTMLElement>('[data-grip]');
    const host = root.current!, origin = local(e.nativeEvent), p = world(origin);
    const isTouch=e.pointerType==='touch';
    if (isTouch && gesture.current && !touches.current.size) return;
    if (pinch.current && !isTouch) return;
    if (isTouch) {
      touches.current.set(e.pointerId,origin);
      if (touches.current.size>=2) {
        e.preventDefault(); cancel(); clearEdit(); select(new Set());
        for (const id of touches.current.keys()) if (host.hasPointerCapture(id)===false) host.setPointerCapture(id);
        const [a,b]=touches.current.values(); pinch.current={a,b,camera:cam}; return;
      }
    }
    if (target.closest('.cm-host') && e.button!==1 && (e.pointerType!=='pen' || current==='type') &&
        (target.closest('[data-active=true]') || target.closest('a,iframe,.cm-hmd-internal-link,.cm-link'))) return;
    if (gesture.current) {
      if (e.pointerType!=='pen') return;
      reset();
    }
    e.preventDefault(); host.setPointerCapture(e.pointerId);
    host.focus({preventScroll:true});
    let action:Gesture['action']=pointerAction(e.pointerType,e.button,e.buttons,current,disabled,spaceKey.current || e.altKey);
    const direct=action==='direct' || action==='space' && e.pointerType!=='pen';
    const ids = new Set<string>();
    if (handle && !disabled && !draft && (direct || current==='type')) {
      action=handle.dataset.grip==='width' ? 'resize' : 'move';
      ids.add(handle.dataset.id!);
    } else {
      clearEdit();
      if ((action==='direct'|| action==='lasso' && e.button!==2) && selection && inside(p.x,p.y,outline.current)) {
        action='move'; selected.forEach(id=>ids.add(id));
      } else if (action!=='direct' && action!=='space' && e.button!==2) select(new Set());
    }
    const m:Gesture = { action, direct, secondary:e.button===2, dragged:false, pointer:e.pointerId,origin,points:[p],camera:cam,ids,dx:0,dy:0,
      version:snapshot.version,hold:new HoldToStraighten() };
    gesture.current=m;
    if (action==='space') {
      for (const item of items) if (item.y>=snap(p.y)) ids.add(item.id);
      m.dy=0;
    }
    if (action==='eraser') erase(m,p,p);
    if (action==='pencil') {
      m.hold.begin(origin,performance.now());
      const check = () => {
        if (gesture.current!==m) return;
        if (m.hold.trySnap(performance.now(),1000)) refresh();
        else timer.current=window.setTimeout(check,35);
      };
      timer.current=window.setTimeout(check,1000);
    }
    refresh();
  }
  function move(e:ReactPointer) {
    const pos=local(e.nativeEvent);
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId,pos);
      const pin=pinch.current;
      if (pin && touches.current.size>=2) {
        const [a,b]=touches.current.values(), x=(pin.a.x+pin.b.x)/2, y=(pin.a.y+pin.b.y)/2;
        const next=zoom(pin.camera,locked ? pin.camera.z : pin.camera.z*distance(a,b)/Math.max(1,distance(pin.a,pin.b)),x,y);
        setCamera({...next,x:next.x+(a.x+b.x)/2-x,y:next.y+(a.y+b.y)/2-y}); return;
      }
    }
    const m=gesture.current;
    if (!m || m.pointer!==e.pointerId) return;
    if (!m.dragged && distance(pos,m.origin)>(e.pointerType==='touch'?7:3)) {
      m.dragged=true;
      if (m.action==='direct' || m.action==='space' || m.secondary) select(new Set());
    }
    if (m.action==='hand') {
      if (e.ctrlKey || e.metaKey) {
        if (!locked) setCamera(zoom(m.camera,m.camera.z*Math.exp((pos.x+pos.y-m.origin.x-m.origin.y)*0.005),m.origin.x,m.origin.y));
        return;
      }
      setCamera({...m.camera,x:m.camera.x+pos.x-m.origin.x,y:m.camera.y+pos.y-m.origin.y}); return;
    }
    const samples = e.nativeEvent.getCoalescedEvents?.();
    for (const event of samples?.length ? samples : [e.nativeEvent]) {
      const p=world(local(event)), last=m.points[m.points.length-1];
      if (distance(last,p)<0.15/c.z) continue;
      if (m.action==='eraser') erase(m,last,p);
      if (m.action==='pencil') m.hold.move(local(event),performance.now(),2.5);
      m.points.push(p);
    }
    m.dx=snap((pos.x-m.origin.x)/c.z); m.dy=snap((pos.y-m.origin.y)/c.z);
    if (m.action==='space') {m.dx=0; m.dy=m.dragged ? Math.max(cell,m.dy) : 0;}
    refresh();
  }
  function up(e:ReactPointer) {
    if (e.target instanceof Element && e.target.closest('.board-tools,.board-delete,.board-pin')) return;
    if (touches.current.delete(e.pointerId) && touches.current.size<2) pinch.current=undefined;
    const m=gesture.current;
    if (!m || m.pointer!==e.pointerId) return;
    move(e); cancel();
    if (m.action==='hand' || disabled) return;
    if (doc.snapshot.version!==m.version) {
      context.reportError?.('白板已更新，请重新操作'); return;
    }
    const p=m.points,first=p[0],last=p[p.length-1];
    if (!m.dragged && (m.direct || m.secondary) && m.action!=='resize') {
      tap(first,e,m.secondary); return;
    }
    const id=crypto.randomUUID();
    switch (m.action) {
      case 'pencil':
        append(inkLine(id,m.hold.snapped ? [first,last] : p,m.hold.snapped),m.version); break;
      case 'eraser': remove(m.ids); break;
      case 'type': {
        const width = Math.abs(m.dx)>=cell*5 ? Math.abs(m.dx) : Math.max(8*cell,Math.min(24*cell,snap((size.w-local(e.nativeEvent).x)/c.z-cell)));
        if (hit(first)?.kind==='text') tap(first,e);
        else createDraft({...first,x:Math.min(first.x,last.x)},width);
        break;
      }
      case 'direct':
      case 'lasso': {
        const ring=m.action==='direct' ? rectangle(first,last) : p;
        for (const i of items) {
          const path=i.kind==='text' ? rectangle({...first,x:i.x,y:i.y},{...first,x:i.right,y:bottom(i)}) : i.points;
          if (i.kind==='text' ? path.every(q=>inside(q.x,q.y,ring)) : enclosesInk(path,ring)) m.ids.add(i.id);
        }
        outline.current=ring; select(m.ids); break;
      }
      default:
        if (m.action==='move' && selected.size) {
          outline.current=outline.current.map(q=>({...q,x:q.x+m.dx,y:q.y+m.dy}));
        }
        if (m.dx || m.dy) commit(items.filter(i=>m.ids.has(i.id)).map(i=>({
          from:i.from,to:i.to,insert:m.action==='resize' ? moved(i,0,0,m.dx) : moved(i,m.dx,m.dy)
        })),m.version);
    }
  }
  const changeTool=(value:Tool)=>{ reset(); setTool(value); clearEdit(); select(new Set()); root.current?.focus({preventScroll:true}); };
  const penSettings=useBoardPenKeys(!disabled && active!==false && activeView===(context.navigationId??'main'),tool,changeTool,history);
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
    style={{backgroundPosition:c.x+'px '+c.y+'px',backgroundSize:cell*c.z+'px '+cell*c.z+'px'}}
    onPointerDownCapture={down} onPointerMove={move} onPointerUpCapture={up}
    onContextMenu={e=>{if (!(e.target as Element).closest('.cm-host')) e.preventDefault();}}
    onKeyUp={e=>{if(e.code==='Space') spaceKey.current=false;}}
    onPointerCancel={reset} onLostPointerCapture={e=>{ if (gesture.current?.pointer===e.pointerId) reset(); }}
    onKeyDown={e=>{
      if (e.key==='Escape') { changeTool(tool); return; }
      if ((e.target as Element).closest('.cm-host')) return;
      if (e.code==='Space') { e.preventDefault(); spaceKey.current=true; }
      if (!disabled && (e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='z') { e.preventDefault(); history(e.shiftKey); }
      if (!disabled && selected.size && ['Backspace','Delete'].includes(e.key)) { e.preventDefault(); remove(selected); }
    }}>
    <i className="board-em"/>
    <div className="board-content" style={{transform:'translate('+c.x+'px,'+c.y+'px) scale('+c.z+')'}}>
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
                append(blockLine(i.id,i.x,i.y,i.width,text),v);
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
    {selection && <div className="board-selection" style={{
      left:(selection.x+(g?.dx??0))*c.z+c.x-6,top:(selection.y+(g?.dy??0))*c.z+c.y-6,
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
    <div className="board-tools" role="toolbar" aria-label="白板工具" aria-orientation="vertical">
      {(Object.keys(tools) as Tool[]).map(t=>button(t,tools[t],()=>t==='pencil' && current===t && isAndroid() ? penSettings() : changeTool(t),current===t,disabled&&t!=='hand'))}
      <hr/>
      {button('undo','撤销',()=>history(false),undefined,disabled)}
      {button('redo','重做',()=>history(true),undefined,disabled)}
      <hr/>
      {button('plus','放大',()=>step(cam.z*1.2),undefined,locked)}
      <button className="board-scale" title="恢复原始大小" disabled={locked} onClick={()=>step(1)}>{Math.round(cam.z*100)}%</button>
      {button('minus','缩小',()=>step(cam.z/1.2),undefined,locked)}
      {button(locked?'lock':'unlock',locked?'解锁缩放':'锁定缩放',()=>setLocked(!locked),locked)}
    </div>
  </div>
    {active !== false && <>
      <PageTabNav viewId={context.navigationId ?? 'main'} />
      <HeadingRail marks={marks} current={marks.findIndex(m => identity(m) === location)} jump={jump} />
    </>}
  </>;
}
