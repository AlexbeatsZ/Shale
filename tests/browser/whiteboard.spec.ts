import { test, expect } from './test';
import type { Page } from '@playwright/test';

async function openBoard(page: Page) {
  let ui = {}, content = '---\nshale-board: 1\n---\n\n';
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/vault-identity' || path === '/api/writing') return route.fallback();
    const patch = route.request().method()==='PUT' && route.request().postDataJSON();
    if (path === '/api/settings/') {
      if (patch) Object.assign(ui, patch.ui);
      return route.fulfill({json:{ui}});
    }
    if (path === '/api/files/content') {
      if (patch) content = patch.content;
      return route.fulfill({json:{path:'board.md', content, revision:'r1', vault:'browser-fixture'}});
    }
    return route.fulfill({ json: { ok:true, types:{}, backlinks:[], hits:[], matches:[] } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const load = (name: string) => import(name);
    const [react, dom, {default:Whiteboard}, {documents}] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/Whiteboard.tsx'), load('/src/lib/documents.ts'),
    ]);
    const React = react.default ?? react, doc = await documents.open('board.md');
    const host = document.createElement('div');
    document.getElementById('root')!.hidden = true;
    host.style.cssText = 'position:fixed;inset:0;--font-text-size:16px;--document-surface:white;--text-normal:#161616;--interactive-accent:#295f48';
    document.body.append(host);
    const context = { reportError(message:string) { throw Error(message); } };
    function Board() {
      React.useSyncExternalStore(doc.subscribe,()=>doc.snapshot);
      return React.createElement(Whiteboard,{doc,context,readOnly:false,active:true});
    }
    (dom.createRoot ?? dom.default.createRoot)(host).render(React.createElement(Board));
  });
  const board = page.locator('.whiteboard');
  await expect(board).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const pen = (type:'mousePressed'|'mouseReleased'|'mouseMoved',x:number,y:number,force=.65) =>
    cdp.send('Input.dispatchMouseEvent',{type,x,y,pointerType:'pen',button:'left',
      buttons:type==='mouseReleased'?0:1,force:type==='mouseReleased'?0:force,clickCount:1});
  return { board, pen, content:()=>content, ui:()=>ui };
}

test('ink remains identical after lasso shading and pressure erases only until lift', async ({page})=>{
  const {board,pen,content,ui}=await openBoard(page);
  const click=(title:string)=>board.getByTitle(title,{exact:true}).click();
  await click('钢笔');
  await expect(board.getByLabel('笔触风格')).toBeVisible();
  await board.getByLabel('笔触风格').selectOption('onenote');
  await board.getByLabel('蓝色').click();
  await expect(board.getByLabel('出墨')).toHaveCount(0);
  await board.getByRole('slider',{name:'笔宽'}).press('End');
  await expect.poll(ui).toMatchObject({boardTools:{preset:'onenote',color:'blue',width:20}});
  await click('套索');
  await pen('mousePressed',380,200);
  await pen('mouseMoved',580,300);
  await pen('mouseMoved',400,340);
  await expect.poll(()=>board.locator('.board-overlay').evaluate((el:HTMLCanvasElement)=>el.getContext('2d')!.globalAlpha)).toBeCloseTo(.09);
  await pen('mouseReleased',400,340);
  await click('钢笔');
  await pen('mousePressed',400,260);
  await pen('mouseMoved',450,230);
  await pen('mouseMoved',500,260);
  await pen('mouseMoved',550,260);
  const pixels = (index:number) => board.locator(':scope > canvas').nth(index).evaluate((el:HTMLCanvasElement)=>{
    const ctx=el.getContext('2d')!;
    return {alpha:ctx.globalAlpha,blue:ctx.getImageData(525,260,1,1).data[2],
      data:[...ctx.getImageData(385,215,180,60).data].reduce((h,v)=>(Math.imul(h,31)+v)|0,0)};
  });
  await expect.poll(()=>pixels(1)).toMatchObject({alpha:1,blue:189});
  const wet=await pixels(1);
  await pen('mouseReleased',550,260);
  await expect.poll(()=>pixels(0)).toEqual(wet);
  await expect.poll(content).toContain('blue onenote:20:100:0:0');
  const written = content();
  await pen('mousePressed',500,260,.3);
  await pen('mouseMoved',501,260,.95);
  await expect(board).toHaveAttribute('data-tool','eraser',{timeout:1500});
  await expect.poll(async()=>(await pixels(0)).blue).toBe(0);
  await pen('mouseReleased',501,260);
  await expect(board).toHaveAttribute('data-tool','pencil');
  await expect.poll(content).not.toContain('<!-- ink');
  await click('撤销');
  await expect.poll(content).toBe(written);
  await expect.poll(async()=>(await pixels(0)).blue).toBe(189);
  await click('橡皮'); await click('橡皮');
  await expect(board.getByLabel('书写压感切换')).toBeChecked();
  await expect(board.getByRole('slider',{name:'按压力度'})).toHaveValue('78');
  await expect(board.getByText('像素擦除')).toHaveCount(0);
});

test('insert space shows a snapped baseline before dragging, then shifts by whole cells',async({page})=>{
  const {board,pen,content}=await openBoard(page);
  await pen('mousePressed',410,302); await pen('mouseReleased',410,302);
  await expect.poll(content).toContain('<!-- ink');
  const before=content();
  await board.getByTitle('插入空白空间').click();
  const line=board.locator('.board-space-guide');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',pointerType:'pen',x:450,y:130,buttons:0});
  await expect(line).toHaveCSS('top','128px');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:450,y:143,id:0}]});
  await expect(line).toHaveCSS('top','144px');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await expect(line).toHaveCount(0);
  await page.mouse.move(500,157);
  await expect(line).toHaveCSS('top','160px');
  await page.mouse.down();
  await expect(line).toHaveCSS('top','160px');
  await expect(line.locator('span')).toHaveCount(0);
  await page.mouse.move(500,190);
  await expect(line).toHaveCSS('top','160px');
  await expect(line.locator('output')).toHaveText('+2 格');
  expect(content()).toBe(before);
  await page.mouse.up();
  await expect.poll(content).not.toBe(before);
  await expect(line).toHaveCSS('top','192px');
  await board.getByTitle('撤销').click();
  await expect.poll(content).toBe(before);
  await page.mouse.move(500,190);
  await board.getByTitle('钢笔').click();
  await expect(line).toHaveCount(0);
});

test('pen keys live in Android hotkey settings and held lasso keeps the selection on release',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'userAgent',{value:'ShaleAndroid/1 Tablet'});
    const channel = new MessageChannel();
    let penSession=0, prefs={};
    channel.port1.onmessage = event=>{
      const {id,action,input} = JSON.parse(event.data);
      if (action==='pen-keys') penSession=input;
      if (action==='pen-settings' && input) prefs=input;
      channel.port1.postMessage(JSON.stringify({id,value:action==='pen-settings'?prefs:true}));
    };
    Object.assign(window,{
      connectPen:()=>window.postMessage('shale-host','*',[channel.port2]),
      pressed:(down:boolean)=>channel.port1.postMessage(JSON.stringify({key:'upper',down,time:performance.now(),penSession})),
      listening:()=>!!penSession,
    });
  });
  const {board,pen}=await openBoard(page);
  await page.evaluate(()=>(window as any).connectPen());
  await page.waitForFunction(()=>(window as any).listening());
  await board.getByTitle('钢笔').click();
  await expect(board.getByLabel('笔触风格')).toBeVisible();
  await expect(page.getByText('小米触控笔快捷键')).toHaveCount(0);
  await pen('mousePressed',435,250); await pen('mouseReleased',435,250);
  await page.evaluate(()=>(window as any).pressed(true));
  await expect(board).toHaveAttribute('data-tool','lasso');
  await pen('mousePressed',395,210);
  await pen('mouseMoved',480,210); await pen('mouseMoved',480,285); await pen('mouseMoved',395,285);
  await pen('mouseReleased',395,210);
  await page.evaluate(()=>(window as any).pressed(false));
  await expect(board).toHaveAttribute('data-tool','pencil');
  await expect(board.locator('.board-selection')).toBeVisible();
  await page.evaluate(async()=>{
    const load=(name:string)=>import(name);
    const [react,dom,{default:Hotkeys},{useStore}]=await Promise.all([
      load('/node_modules/.vite/deps/react.js'),load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/HotkeySettings.tsx'),load('/src/lib/store.ts'),
    ]);
    const panel=document.createElement('div');
    panel.style.cssText='position:fixed;inset:0;background:white;overflow:auto';
    document.body.append(panel);
    useStore.getState().setSettings(true);
    Object.assign(window,{closeSettings:()=>{panel.remove();useStore.getState().setSettings(false);}});
    (dom.createRoot??dom.default.createRoot)(panel).render((react.default??react).createElement(Hotkeys));
  });
  await page.getByText('小米触控笔快捷键').click();
  const settings=page.locator('.board-pen-settings');
  const hold=settings.locator('fieldset').first().getByLabel('按住');
  await expect(hold).toHaveValue('lasso');
  await hold.selectOption('eraser');
  const save=settings.getByRole('button',{name:'保存'});
  await save.click(); await expect(save).toBeDisabled();
  await page.evaluate(()=>(window as any).closeSettings());
  await page.waitForFunction(()=>(window as any).listening());
  await page.evaluate(()=>(window as any).pressed(true));
  await expect(board).toHaveAttribute('data-tool','eraser');
  await page.evaluate(()=>(window as any).pressed(false));
  await expect(board).toHaveAttribute('data-tool','pencil');
});

test('Android previews receive only down and handoff, retain old ink and cancel on straighten',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'userAgent',{value:'ShaleAndroid/0.2.107 Tablet'});
    const channel=new MessageChannel(), messages:unknown[]=[];
    channel.port1.onmessage=event=>{
      const {id,action,input}=JSON.parse(event.data);
      if(action==='board-ink') messages.push(input);
      channel.port1.postMessage(JSON.stringify({id,value:action==='pen-settings'?{}:true}));
    };
    Object.assign(window,{connectInk:()=>window.postMessage('shale-host','*',[channel.port2]),messages});
  });
  const {board,pen,content}=await openBoard(page);
  await page.evaluate(()=>Reflect.get(window,'connectInk')());
  const calls=()=>page.evaluate(()=>Reflect.get(window,'messages'));
  const pixel=(layer:number,x:number,y:number)=>board.locator(':scope > canvas').nth(layer)
    .evaluate((el:HTMLCanvasElement,[x,y])=>el.getContext('2d')!.getImageData(x,y,1,1).data[3],[x,y]);
  await pen('mousePressed',400,250);
  await expect.poll(calls).toHaveLength(1);
  await pen('mouseMoved',470,250);
  await pen('mouseMoved',520,250);
  expect(await pixel(1,450,250)).toBe(0);
  await pen('mouseReleased',540,250);
  await expect.poll(calls).toHaveLength(2);
  const [start,end]=await calls();
  expect(start).toMatchObject({preset:'notein',x:400,y:250});
  expect(end).toEqual({token:start.token,commit:true});
  expect(await pixel(0,450,250)).toBeGreaterThan(0);
  await pen('mousePressed',400,360);
  await pen('mouseMoved',540,360);
  await expect.poll(calls).toHaveLength(4);
  const [, ,second,stop]=await calls();
  expect(stop).toEqual({token:second.token,commit:false});
  await pen('mouseReleased',550,360);
  await expect.poll(()=>content().match(/<!-- ink /g)?.length).toBe(2);
  expect(await pixel(0,450,250)).toBeGreaterThan(0);
  expect(await pixel(0,450,360)).toBeGreaterThan(0);
  expect(await calls()).toHaveLength(4);
});
