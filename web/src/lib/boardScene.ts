import type { BoardItem, Stroke } from './board';
import { drawStoredInk, inkColors, penWidth } from './boardInk';
import { StrokeGrid, type Bounds } from './boardEraser';

// Mojian ViewportSceneCache.kt + DryInkView.drawSceneTiles. WebView canvases
// replace RenderNodes. Keep a 2px bleed and a fractional anchor so tiles are
// copied 1:1 at rest. Only gestures may temporarily resample a cached image.
const size=512, bleed=2, drift=1.5;
type Tile = { col:number; row:number; bounds:Bounds; bitmap?:HTMLCanvasElement };
const fraction=(x:number)=>x-Math.floor(x);
const key=(col:number,row:number)=>col+','+row;

export class BoardScene {
  private tiles=new Map<string,Tile>();
  private items:BoardItem[]=[];
  grid=new StrokeGrid([]);
  private scale=0;
  private fx=0;
  private fy=0;
  private color='';
  private prefetch?:number;

  private discard(tile:Tile) {
    if (tile.bitmap) tile.bitmap.width=0;
    this.tiles.delete(key(tile.col,tile.row));
  }
  clear() {
    if (this.prefetch!==undefined) cancelAnimationFrame(this.prefetch);
    this.prefetch=undefined;
    for (const tile of this.tiles.values()) this.discard(tile);
  }
  private invalidate(stroke:Stroke) {
    const pad=penWidth(stroke.brush);
    for (const tile of this.tiles.values()) {
      const b=tile.bounds;
      if (stroke.right+pad>=b.left && stroke.x-pad<=b.right &&
          stroke.bottom+pad>=b.top && stroke.y-pad<=b.bottom) this.discard(tile);
    }
  }
  sync(items:BoardItem[]) {
    const old=this.items;
    if (old===items) return;
    this.items=items;
    if (old.length && items.length>=old.length && old.every((item,i)=>item===items[i])) {
      const added=items.slice(old.length);
      this.grid.add(added);
      for (const item of added) if (item.kind==='ink') this.invalidate(item);
      return;
    }
    // The reader retains point identity when only Markdown offsets changed.
    // Keep unaffected tiles on deletion, but drop everything for a reorder,
    // external replacement or a changed stroke.
    let i=0;
    for (const item of old) {
      if (item.kind!=='ink') continue;
      while (items[i]?.kind==='text') i++;
      const next=items[i];
      if (next?.kind==='ink' && next.points===item.points) i++;
      else this.invalidate(item);
    }
    if (items.slice(i).some(item=>item.kind==='ink')) this.clear();
    this.grid=new StrokeGrid(items);
  }
  private tile(col:number,row:number) {
    const id=key(col,row), cached=this.tiles.get(id);
    if (cached && !cached.bitmap?.getContext('2d')?.isContextLost?.()) return cached;
    const x=col*size-this.fx-bleed, y=row*size-this.fy-bleed, extent=size+2*bleed;
    const bounds={left:x/this.scale,top:y/this.scale,right:(x+extent)/this.scale,bottom:(y+extent)/this.scale};
    const tile:Tile={col,row,bounds};
    const strokes=this.grid.visible(bounds);
    if (strokes.length) {
      const canvas=tile.bitmap=document.createElement('canvas');
      canvas.width=canvas.height=extent;
      const ctx=canvas.getContext('2d')!;
      ctx.setTransform(this.scale,0,0,this.scale,-x,-y);
      for (const stroke of strokes) {
        ctx.fillStyle=stroke.color ? inkColors[stroke.color] : this.color;
        drawStoredInk(ctx,stroke);
      }
      canvas.addEventListener('contextlost',()=>{ if (this.tiles.get(id)===tile) this.tiles.delete(id); });
    }
    this.tiles.set(id,tile);
    return tile;
  }
  draw(ctx:CanvasRenderingContext2D, moving:boolean) {
    if (this.prefetch!==undefined) cancelAnimationFrame(this.prefetch);
    this.prefetch=undefined;
    const {a:scale,e:x,f:y}=ctx.getTransform(), color=String(ctx.fillStyle);
    const fits=moving ? scale/this.scale<=drift && scale/this.scale>=1/drift :
      this.scale===scale && Math.abs(fraction(x)-this.fx)<.001 && Math.abs(fraction(y)-this.fy)<.001;
    if (!fits || color!==this.color) {
      this.clear();
      this.scale=scale; this.fx=fraction(x); this.fy=fraction(y); this.color=color;
    }
    const ratio=moving ? scale/this.scale : 1;
    const ox=moving ? x-this.fx*ratio : Math.round(x-this.fx);
    const oy=moving ? y-this.fy*ratio : Math.round(y-this.fy);
    const step=size*ratio;
    const left=Math.floor(-ox/step), right=Math.ceil((ctx.canvas.width-ox)/step)-1;
    const top=Math.floor(-oy/step), bottom=Math.ceil((ctx.canvas.height-oy)/step)-1;
    for (const tile of this.tiles.values()) {
      if (tile.col<left-1 || tile.col>right+1 || tile.row<top-1 || tile.row>bottom+1) this.discard(tile);
    }
    ctx.save();
    ctx.resetTransform();
    for (let row=top;row<=bottom;row++) for (let col=left;col<=right;col++) {
      const {bitmap}=this.tile(col,row);
      if (!bitmap) continue;
      const dx=Math.round(ox+col*step), dy=Math.round(oy+row*step);
      ctx.drawImage(bitmap,bleed,bleed,size,size,dx,dy,
        Math.round(ox+(col+1)*step)-dx,Math.round(oy+(row+1)*step)-dy);
    }
    ctx.restore();
    if (moving) {
      this.prefetch=requestAnimationFrame(()=>{
        this.prefetch=undefined;
        const deadline=performance.now()+6;
        for (let row=top-1;row<=bottom+1;row++) for (let col=left-1;col<=right+1;col++) {
          if (performance.now()>=deadline) return;
          if (row<top || row>bottom || col<left || col>right) this.tile(col,row);
        }
      });
    }
  }
}
