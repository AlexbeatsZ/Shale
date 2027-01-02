import { useLayoutEffect, useRef } from 'react';
import type { BoardTools } from '../../../server/src/contracts/uiSettings';
import { brushFor, drawInk, inkColors } from '../lib/boardInk';
import { watchCanvasColor } from '../lib/mediaFilter';
import Icon from './Icon';

export const optionNames = { pencil: '钢笔', eraser: '整笔橡皮', lasso: '套索', hand: '抓手' };
export type OptionTool = keyof typeof optionNames;

function PenSample({ tools }: { tools: BoardTools }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!;
    const points = Array.from({ length: 101 }, (_, i) => ({
      x: 12 + i * 2.16, y: 23 + Math.sin(i * Math.PI / 20) * 12,
      pressure: .2 + .78 * Math.sin(i * Math.PI / 100), time: i * 6,
    }));
    const paint = () => {
      ctx.setTransform(2,0,0,2,0,0);
      ctx.clearRect(0,0,240,46);
      ctx.fillStyle = tools.color === 'auto' ? getComputedStyle(canvas).color : inkColors[tools.color];
      drawInk(ctx, points, false, brushFor(tools));
    };
    paint();
    if (tools.color === 'auto') return watchCanvasColor(canvas, paint);
  }, [tools]);
  return <canvas ref={ref} width={480} height={92} aria-label="笔触预览" />;
}

export default function BoardToolOptions({ tool, tools, update, close, left }: {
  tool: OptionTool; tools: BoardTools; update: (next: BoardTools) => void; close: () => void; left: number;
}) {
  const change = (patch: Partial<BoardTools>) => update({ ...tools, ...patch });
  const slider = (name: string, value: number, min: number, max: number, set: (v:number)=>void,
    step = 1, unit = '%', divisor = 1) =>
    <label className="board-range">{name}<output>{value / divisor} {unit}</output>
      <input type="range" aria-label={name} min={min} max={max} step={step} value={value}
        onChange={e=>set(e.target.valueAsNumber)} />
    </label>;
  const { preset } = tools, params = tools[preset];
  const parameter = (key: 'pressure' | 'stability' | 'flow', value: number) =>
    change({ [preset]: { ...params, [key]: value } });
  return <section className="board-options" style={{ left }} aria-label={optionNames[tool] + '设置'}>
    <header><strong>{optionNames[tool]}</strong>
      <button type="button" aria-label="关闭工具设置" onClick={close}><Icon name="x" size={18}/></button>
    </header>
    {tool === 'pencil' && <>
      <PenSample tools={tools} />
      <div className="board-swatches">颜色
        {(['auto','blue','red'] as const).map(color=><button key={color} type="button"
          aria-label={{auto:'跟随主题',blue:'蓝色',red:'红色'}[color]} aria-pressed={color===tools.color}
          style={{color: color==='auto' ? 'var(--text-normal)' : inkColors[color]}}
          onClick={()=>change({color})}/>)}
      </div>
      <label>笔触风格<select value={preset} onChange={e=>change({preset:e.target.value as BoardTools['preset']})}>
        <option value="notein">Notein风格</option><option value="onenote">OneNote风格</option>
      </select></label>
      {slider('笔宽',tools.width,1,20,width=>change({width}),1,'mm',10)}
      {slider('压感',params.pressure,0,preset==='notein'?400:100,v=>parameter('pressure',v))}
      {preset==='notein' && slider('出墨',tools.notein.flow,0,200,v=>parameter('flow',v))}
      {slider('稳定性',params.stability,0,100,v=>parameter('stability',v))}
      <label>停笔转直线<input type="checkbox" checked={tools.straighten} onChange={e=>change({straighten:e.target.checked})}/></label>
      {tools.straighten && slider('等待时间',tools.delay,200,2000,delay=>change({delay}),50,'ms')}
    </>}
    {tool === 'eraser' && <>
      {slider('橡皮半径',tools.radius,.25,40,radius=>change({radius}),.25,'mm')}
      <label>书写压感切换<input type="checkbox" checked={tools.pressureErase} onChange={e=>change({pressureErase:e.target.checked})}/></label>
      {tools.pressureErase && <>
        <p>写完一笔后，在要擦除的位置重按并停留。抬笔恢复书写。</p>
        {slider('按压力度',tools.threshold,40,100,threshold=>change({threshold}))}
        {slider('按压时间',tools.dwell,50,500,dwell=>change({dwell}),10,'ms')}
        {slider('触发路程上限',tools.travel,.1,10,travel=>change({travel}),.1,'mm')}
      </>}
    </>}
    {tool === 'lasso' && <div className="board-shapes">
      {[false,true].map(rectangle=><button key={String(rectangle)} aria-pressed={tools.rectangle===rectangle}
        onClick={()=>change({rectangle})}>{rectangle?'矩形':'自由圈选'}</button>)}
    </div>}
    {tool === 'hand' && slider('移动灵敏度',tools.panSpeed,25,300,panSpeed=>change({panSpeed}))}
  </section>;
}
