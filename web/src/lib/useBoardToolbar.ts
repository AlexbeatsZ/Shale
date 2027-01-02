import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { useBoardToolbarPosition } from './documentViewSettings';

type Edge = ReturnType<typeof useBoardToolbarPosition>;
type Anchor = { x:number; y:number; edge:Edge };
type Drag = { id:number; x:number; y:number; start:Anchor; previous?:Anchor; moved:boolean };

const clamp = (v:number, max:number) => Math.max(8,Math.min(v,max-8));

// Coordinates are local to this pane. A drag must not change the synced default
// for a different screen or resize the toolbar under the pointer.
export function useBoardToolbar(root:RefObject<HTMLDivElement>, width:number, height:number,
  options:string|undefined, readOnly:boolean, close:()=>void) {
  const preferred=useBoardToolbarPosition();
  const [anchor,setAnchor]=useState<Anchor>();
  const [collapsed,setCollapsed]=useState(false);
  const bar=useRef<HTMLDivElement>(null);
  const drag=useRef<Drag>();
  const moved=useRef(false);
  const edge=anchor?.edge ?? preferred;
  const horizontal=edge==='top' || edge==='bottom';
  const compact=!collapsed && (horizontal ? width : height)<670;

  useLayoutEffect(()=>{
    setAnchor(undefined);
    drag.current=undefined;
  },[preferred]);

  useLayoutEffect(()=>{
    const el=bar.current;
    if (!el) return;
    if (!anchor) {
      el.removeAttribute('style');
      root.current?.querySelector('.board-options')?.removeAttribute('style');
      return;
    }
    const x=clamp(anchor.x,width-el.offsetWidth), y=clamp(anchor.y,height-el.offsetHeight);
    Object.assign(el.style,{left:x+'px',top:y+'px',bottom:'auto',right:'auto',transform:'none'});
    const panel=root.current?.querySelector<HTMLElement>('.board-options');
    if (!panel) return;
    const w=el.offsetWidth, h=el.offsetHeight;
    const above=y>height-y-h, before=x>width-x-w;
    const maxH=horizontal ? (above?y:height-y-h)-18 : height-16;
    const maxW=horizontal ? width-16 : (before?x:width-x-w)-18;
    Object.assign(panel.style,{transform:'none',right:'auto',bottom:'auto',
      maxHeight:Math.max(100,maxH)+'px',maxWidth:Math.max(160,maxW)+'px'});
    const pw=panel.offsetWidth, ph=panel.offsetHeight;
    const left=horizontal ? x+(w-pw)/2 : before ? x-pw-10 : x+w+10;
    const top=horizontal ? above ? y-ph-10 : y+h+10 : y+(h-ph)/2;
    panel.style.left=clamp(left,width-pw)+'px';
    panel.style.top=clamp(top,height-ph)+'px';
  },[anchor,collapsed,compact,width,height,options,readOnly]);

  function position():Anchor {
    const pane=root.current!.getBoundingClientRect(), rect=bar.current!.getBoundingClientRect();
    return {x:rect.left-pane.left,y:rect.top-pane.top,edge};
  }
  function move(e:PointerEvent,release=false) {
    const d=drag.current;
    if (!d || d.id!==e.pointerId) return;
    const dx=e.clientX-d.x, dy=e.clientY-d.y;
    if (!d.moved && Math.hypot(dx,dy)<6) return;
    d.moved=moved.current=true;
    let next=d.start.edge;
    if (release) {
      const rect=root.current!.getBoundingClientRect();
      const distances={left:e.clientX-rect.left,right:rect.right-e.clientX,top:e.clientY-rect.top,bottom:rect.bottom-e.clientY};
      const nearest=(Object.keys(distances) as Edge[]).sort((a,b)=>distances[a]-distances[b])[0];
      if (distances[nearest]<=24) next=nearest;
    }
    setAnchor({x:d.start.x+dx,y:d.start.y+dy,edge:next});
  }
  function cancel(e:PointerEvent) {
    const d=drag.current;
    if (d?.id!==e.pointerId) return;
    moved.current=true;
    drag.current=undefined;
    setAnchor(d.previous);
  }
  const handle={
    onPointerDown(e:PointerEvent) {
      if (e.button || drag.current) return;
      close();
      moved.current=false;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,start:position(),previous:anchor,moved:false};
    },
    onPointerMove:(e:PointerEvent)=>move(e),
    onPointerUp(e:PointerEvent) {
      if (drag.current?.id!==e.pointerId) return;
      move(e,true);
      drag.current=undefined;
    },
    onPointerCancel:cancel,
    onLostPointerCapture:cancel,
    // Wait for the actual click. Inserting buttons on pointerup lets WebView
    // deliver its synthesized click to the tool now underneath the tip.
    onClick(e:React.MouseEvent) {
      if (moved.current && e.detail) return;
      close();
      setAnchor(position());
      setCollapsed(!collapsed);
    },
  };
  return {bar,edge,horizontal,collapsed,compact,handle};
}
