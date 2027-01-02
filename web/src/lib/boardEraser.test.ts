import { expect, it } from 'vitest';
import { appendedItems, blockLine, boardBlocks, boardHeader, boardReader, inkLine, moved, type Stroke } from './board';
import { BoardEraser, StrokeGrid } from './boardEraser';
import { intersectsInk } from './boardInk';
import { visitOutline } from './boardOutline';

const p=(x:number,y:number)=>({x,y,pressure:.7,time:0});
const brush={preset:'notein' as const,width:4,pressure:200,flow:100,stability:50};
const contour='BAD/BYCMAQAAgAz/iwEA'; // (0,-6) (140,-6) (140,6) (0,6)

it('retains the native contour relative to the first point across moves and reload',()=>{
  const line=inkLine('fa',[p(-30,-40),p(110,-40)],false,'blue',brush,contour);
  const read=boardReader();
  const stroke=read(boardHeader+line)[0] as Stroke;
  expect(stroke).toMatchObject({x:-30,y:-46,right:110,bottom:-34,outline:contour});
  const next=read(boardHeader+moved(stroke,16,32))[0] as Stroke;
  const vertices:number[][]=[];
  visitOutline(next.outline!,next.points[0],(x,y)=>vertices.push([x,y]));
  expect(vertices).toEqual([[-14,-14],[126,-14],[126,-2],[-14,-2]]);
  expect(()=>read(boardHeader+line.replace(contour,'BAD/'))).toThrow('轮廓');
});

it('matches the exhaustive swept eraser across negative cells, wide strokes and overflow',()=>{
  const lines=[];
  for(let i=0;i<3000;i++) {
    const x=i%100*14-720, y=Math.floor(i/100)*17-270;
    lines.push(inkLine(i.toString(16),[p(x,y),p(x+4,y+8),p(x+9,y)],false,undefined,{...brush,width:i%20+1}));
  }
  lines.push(inkLine('ffff',[p(-100000,0),p(100000,0)],true));
  const strokes=boardReader()(boardHeader+lines.join('')) as Stroke[];
  const hits=new Set<string>(), expected=new Set<string>(), index=new BoardEraser(new StrokeGrid(strokes),hits);
  const route=[p(-66,-65),p(-66,-65),p(-64,-60),p(67,63),p(512,192),p(10000,-8000)];
  for(let i=1;i<route.length;i++){
    const a=route[i-1],b=route[i];
    index.erase(a,b,3);
    for(const s of strokes) if(intersectsInk(s.points,a,b,3,s.brush)) expected.add(s.id);
    expect(hits).toEqual(expected);
  }
});

it('shares text through skipped ink snapshots but isolates undo, replacement and other readers',()=>{
  const read=boardReader();
  const base=boardHeader+blockLine('a',0,0,160,'hello');
  const first=read(base);
  const one=base+inkLine('b',[p(8,10)],false);
  read(one);
  const two=one+inkLine('c',[p(9,10)],false);
  const latest=read(two);
  expect(boardBlocks(latest)).toBe(boardBlocks(first));
  expect(appendedItems(first,latest)?.map(i=>i.id)).toEqual(['b','c']);
  expect(appendedItems(latest,first)).toBeUndefined();
  const more=read(two+blockLine('d',64,64,160,'next'));
  expect(boardBlocks(more).map(b=>b.id)).toEqual(['a','d']);
  expect(boardBlocks(first)).toHaveLength(1);
  const undo=read(one);
  expect(appendedItems(first,undo)).toBeUndefined();
  expect(appendedItems(undo,boardReader()(two))).toBeUndefined();
  expect(appendedItems(undo,read(two.replace('hello','world')))).toBeUndefined();
});
