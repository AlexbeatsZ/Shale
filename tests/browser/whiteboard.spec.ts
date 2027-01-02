import { test, expect } from './test';
import type { Page } from '@playwright/test';
import path from 'node:path';

const { PNG } = require(path.join(path.dirname(require.resolve('playwright-core/package.json')), 'lib/utilsBundle.js'));

async function openBoard(page: Page, body = '') {
  let ui = {}, content = '---\nshale-board: 1\n---\n\n' + body;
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
    host.className = 'theme-light';
    host.style.cssText = 'position:fixed;inset:0;--font-text-size:16px';
    document.body.append(host);
    const context = {
      sourcePath: 'board.md', tags: async () => [], properties: async () => [],
      files: () => ['board-image.png'], rawUrl: () => '/board-image.png',
      openMenu(menu:{items:{label:string}[]}) { Reflect.set(window,'boardMenu',menu.items.map(i=>i.label)); },
      reportError(message:string) { throw Error(message); },
    };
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

test('paper grows only on committed ink, without moving the origin or shrinking on undo', async ({page}) => {
  const {board,pen,content} = await openBoard(page);
  const sheet = board.locator('.board-paper');
  await expect(sheet).toHaveCSS('width','1260px');
  await expect(sheet).toHaveCSS('height','1782px');
  const initial = content();
  const pixels = PNG.sync.read(await board.screenshot());
  const pixel = (x:number) => pixels.data.readUInt32BE((250*pixels.width+x)*4);
  expect(pixel(1200)).not.toBe(pixel(1208));
  expect(pixel(1360)).toBe(pixel(1368));
  await page.mouse.click(1150,240);
  await expect(board.locator('.board-block')).toHaveCount(1);
  await expect(sheet).toHaveCSS('width','1260px');
  await page.keyboard.press('Escape');
  await pen('mousePressed',450,300);
  await pen('mouseMoved',1150,300);
  await expect(sheet).toHaveCSS('width','1260px');
  expect(content()).toBe(initial);
  await pen('mouseReleased',1150,300);
  await expect(sheet).toHaveCSS('width','1860px');
  await expect(sheet).toHaveCSS('height','1782px');
  await expect(sheet).toHaveCSS('left','0px');
  await expect(sheet).toHaveCSS('top','0px');
  await expect.poll(content).toContain('<!-- ink');
  await board.getByTitle('撤销').click();
  await expect.poll(content).toBe(initial);
  await expect(sheet).toHaveCSS('width','1860px');
  await page.mouse.move(500,350);
  await page.mouse.wheel(0,1300);
  await expect(sheet).toHaveCSS('top','-1300px');
  await expect(sheet).toHaveCSS('height','1782px');
  await pen('mousePressed',460,365);
  await pen('mouseReleased',460,365);
  await expect(sheet).toHaveCSS('height','2382px');
  await expect(sheet).toHaveCSS('width','1860px');
  await expect(sheet).toHaveCSS('top','-1300px');
});

test('a short text block leaves its unused wrapping width free outside edit mode, while edit mode keeps full width', async ({page}) => {
  const {board}=await openBoard(page, '<!-- block a 160 160 720 -->\n几个字\n<!-- end a -->\n');
  await page.mouse.click(360,175);
  await expect(board.locator('.board-block')).toHaveCount(2);
  await page.keyboard.type('next');
  await expect(board.locator('[data-block=a]')).toHaveCSS('width','720px');
  await expect(board.locator('.board-block').last()).toContainText('next');
  await page.mouse.click(175,175);
  await page.mouse.click(175,175);
  await expect(board.locator('[data-block=a]')).toHaveAttribute('data-active','true');
  await page.mouse.click(360,175);
  await expect(board.locator('[data-block=a]')).toHaveAttribute('data-active','true');
});

test('block resizing and inserting space expand the paper on release only', async ({page}) => {
  const {board} = await openBoard(page, '<!-- block a 800 160 160 -->\ntext\n<!-- end a -->\n'
    + '<!-- block b 320 1584 160 -->\ntext\n<!-- end b -->\n');
  const sheet = board.locator('.board-paper');
  await page.mouse.click(820,175);
  const grip = board.locator('[data-grip=width]');
  await grip.hover();
  await page.mouse.down();
  await page.mouse.move(1190,192);
  await expect(board.locator('[data-block=a]')).toHaveCSS('width','390px');
  await expect(sheet).toHaveCSS('width','1260px');
  await page.mouse.up();
  await expect(sheet).toHaveCSS('width','1860px');
  await board.getByTitle('插入空白空间').click();
  await page.mouse.move(400,300);
  await page.mouse.down();
  await page.mouse.move(400,380);
  await expect(board.locator('[data-block=b]')).toHaveCSS('top','1664px');
  await expect(sheet).toHaveCSS('height','1782px');
  await page.mouse.up();
  await expect(sheet).toHaveCSS('height','2382px');
});

test('restores only real block extents and ignores zoom, resize and negative overflow', async ({page}) => {
  const {board,content} = await openBoard(page,
    '<!-- block a -320 5008 160 -->\nleft\n<!-- end a -->\n' +
    '<!-- block b 6000 -160 160 -->\nabove\n<!-- end b -->\n' +
    '<!-- block c 144 1584 320 -->\nfirst\nsecond\nthird\n<!-- end c -->\n');
  const sheet = board.locator('.board-paper');
  const before = content();
  await expect(sheet).toHaveCSS('height','2382px');
  await expect(sheet).toHaveCSS('width','1260px');
  await page.setViewportSize({width:1720,height:960});
  await board.getByTitle('缩小',{exact:true}).click();
  await expect(sheet).toHaveCSS('width','945px');
  await board.getByTitle('放大',{exact:true}).click();
  await expect(sheet).toHaveCSS('width','1260px');
  await expect(sheet).toHaveCSS('height','2382px');
  await expect(board.locator('[data-block=a]')).toHaveCSS('left','-320px');
  expect(content()).toBe(before);
});

test('ink remains identical after lasso shading and pressure erases only until lift', async ({page})=>{
  const {board,pen,content,ui}=await openBoard(page);
  const click=(title:string)=>board.getByTitle(title,{exact:true}).click();
  await click('钢笔');
  await expect(board.getByLabel('笔触风格')).toBeVisible();
  await board.getByLabel('笔触风格').selectOption('onenote');
  await click('蓝色钢笔');
  await expect(board.getByLabel('笔触风格')).toHaveCount(0);
  await click('蓝色钢笔');
  await expect(board.getByLabel('出墨')).toHaveCount(0);
  await board.getByRole('slider',{name:'笔宽'}).press('End');
  await expect.poll(ui).toMatchObject({boardTools:{preset:'onenote',color:'blue',width:20}});
  await click('套索');
  await pen('mousePressed',380,200);
  await pen('mouseMoved',580,300);
  await pen('mouseMoved',400,340);
  await expect.poll(()=>board.locator('.board-overlay').evaluate((el:HTMLCanvasElement)=>el.getContext('2d')!.globalAlpha)).toBeCloseTo(.09);
  await pen('mouseReleased',400,340);
  await click('蓝色钢笔');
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
  await board.getByTitle('钢笔',{exact:true}).click();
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
      pressed:(down:boolean)=>channel.port1.postMessage(JSON.stringify({key:'upper',down,time:down?0:500,penSession})),
      listening:()=>!!penSession,
    });
  });
  const {board,pen}=await openBoard(page);
  await page.evaluate(()=>(window as any).connectPen());
  await page.waitForFunction(()=>(window as any).listening());
  await board.getByTitle('钢笔',{exact:true}).click();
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
  const single=settings.locator('fieldset').first().locator('select').first();
  await expect(single).toHaveValue('contextMenu');
  await single.selectOption('lasso');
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

test('board paper, automatic ink and dark images follow live document colors', async ({page}) => {
  await page.route('**/board-image.png', route => route.fulfill({ contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="white"/></svg>' }));
  const {board,pen,content} = await openBoard(page, '<!-- block abc 160 96 480 -->\n'
    + '![[board-image.png|适配#dark]] ![[board-image.png|原图]]\n<!-- end abc -->\n');
  const dark = board.locator('[data-image-dark] > img');
  const plain = board.locator('.cm-image-wrap:not([data-image-dark]) > img');
  const expectInk = (channel:number) => expect.poll(() => board.locator(':scope > canvas').first()
    .evaluate((el:HTMLCanvasElement, expected) => {
      const [r,g,b,a] = el.getContext('2d')!.getImageData(450,350,1,1).data;
      return a ? Math.max(...[r,g,b].map(value => Math.abs(value-expected))) : Infinity;
    },channel)).toBeLessThanOrEqual(2);
  await expect(board).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(dark).toHaveCSS('filter','none');
  await board.getByTitle('钢笔',{exact:true}).click();
  await board.getByRole('slider',{name:'笔宽'}).press('End');
  await board.getByLabel('关闭工具设置').click();
  await pen('mousePressed',400,350);
  await pen('mouseMoved',500,350);
  await pen('mouseReleased',520,350);
  await expectInk(34);
  await expect.poll(content).toContain('<!-- ink');
  const saved = content();
  await board.evaluate(el => el.parentElement!.className = 'theme-dark');
  await expect(board).toHaveCSS('background-color','rgb(30, 30, 30)');
  await expect(dark).toHaveCSS('filter',/invert\(0.882353\) hue-rotate\(180deg\)/);
  await expectInk(218);
  const setPaper = (color:string) => page.evaluate(async color => {
    const load = (name:string) => import(name);
    const {pageColorsCss} = await load('/src/lib/pageColors.ts');
    document.getElementById('shale-page-colors')?.remove();
    const style = document.createElement('style');
    style.id = 'shale-page-colors';
    style.textContent = pageColorsCss('#f8f4e8',color);
    document.head.append(style);
  },color);
  await setPaper('#182028');
  await expect(board).toHaveCSS('background-color','rgb(24, 32, 40)');
  await expect(dark).toHaveCSS('filter',/url\(/);
  await expect(plain).toHaveCSS('filter','none');
  const image = PNG.sync.read(await dark.screenshot());
  const at = (Math.floor(image.height/2) * image.width + Math.floor(image.width/2)) * 4;
  for (const [i,channel] of [24,32,40].entries()) expect(Math.abs(image.data[at+i]-channel)).toBeLessThanOrEqual(2);
  await board.getByTitle('钢笔',{exact:true}).click();
  const sample = board.getByLabel('笔触预览');
  await expect(sample).toHaveCSS('background-color','rgb(24, 32, 40)');
  // The page itself can be bright even while the app stays in dark mode.
  await setPaper('#ffffff');
  await expect(dark).toHaveCSS('filter','none');
  await expectInk(0);
  await expect.poll(() => sample.evaluate((el:HTMLCanvasElement) => el.getContext('2d')!.fillStyle)).toBe('#000000');
  await board.evaluate(el => el.parentElement!.className = 'theme-light');
  await expect(board).toHaveCSS('background-color','rgb(248, 244, 232)');
  await expectInk(34);
  expect(content()).toBe(saved);
});

test('native completion keeps the real outline even if the following stroke finishes first',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'userAgent',{value:'ShaleAndroid/0.2.109 Tablet'});
    const channel=new MessageChannel(), pending:number[]=[];
    const reply=(id:number,value:unknown)=>channel.port1.postMessage(JSON.stringify({id,value}));
    channel.port1.onmessage=event=>{
      const {id,action,input}=JSON.parse(event.data);
      if (action==='board-ink' && input.commit===undefined) pending.push(id);
      else reply(id,action==='pen-settings'?{}:true);
    };
    Object.assign(window,{connectInk:()=>window.postMessage('shale-host','*',[channel.port2]),
      finish:()=>{ for (const id of pending.reverse()) reply(id,'BAD/BYCMAQAAgAz/iwEA'); },pending});
  });
  const {board,pen,content}=await openBoard(page);
  await page.evaluate(()=>Reflect.get(window,'connectInk')());
  for(const y of [250,350]){
    await pen('mousePressed',400,y);
    await pen('mouseMoved',540,y);
    await pen('mouseReleased',540,y);
  }
  await page.waitForFunction(()=>Reflect.get(window,'pending').length===2);
  await page.evaluate(()=>Reflect.get(window,'finish')());
  const alpha=(y:number)=>board.locator(':scope > canvas').first()
    .evaluate((el:HTMLCanvasElement,y)=>el.getContext('2d')!.getImageData(480,y,1,1).data[3],y);
  await expect.poll(()=>alpha(255)).toBe(255);
  await expect.poll(()=>alpha(355)).toBe(255);
  await expect.poll(()=>content().match(/outline:/g)?.length).toBe(2);
  await board.getByTitle('撤销').click();
  await expect.poll(()=>alpha(355)).toBe(0);
  expect(await alpha(255)).toBe(255);
});

test('eraser skips empty space and repaints only the affected strokes until lift',async({page})=>{
  const {board,pen,content}=await openBoard(page);
  for(const y of [200,300,400]){
    await pen('mousePressed',400,y);
    await pen('mouseMoved',540,y);
    await pen('mouseReleased',540,y);
  }
  await expect.poll(()=>content().match(/<!-- ink /g)?.length).toBe(3);
  const saved=content();
  const canvas=board.locator(':scope > canvas').first();
  await canvas.evaluate((el:HTMLCanvasElement)=>{
    const ctx=el.getContext('2d')!, calls:string[]=[];
    for(const name of ['reset','clearRect','fill'] as const){
      const fn=ctx[name];
      Object.assign(ctx,{[name]:(...args:unknown[])=>{ calls.push(name); return Reflect.apply(fn,ctx,args); }});
    }
    Object.assign(window,{calls});
  });
  const calls=()=>page.evaluate(()=>Reflect.get(window,'calls'));
  const alpha=(y:number)=>canvas.evaluate((el:HTMLCanvasElement,y)=>el.getContext('2d')!.getImageData(470,y,1,1).data[3],y);
  await board.getByTitle('橡皮',{exact:true}).click();
  await pen('mousePressed',480,110);
  await pen('mouseMoved',480,135);
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  expect(await calls()).toEqual([]);
  await pen('mouseMoved',480,240);
  await expect.poll(()=>alpha(200)).toBe(0);
  expect(await alpha(300)).toBeGreaterThan(0);
  expect(await calls()).toEqual(['clearRect']);
  await pen('mouseMoved',480,320);
  await expect.poll(()=>alpha(300)).toBe(0);
  expect(await alpha(400)).toBeGreaterThan(0);
  await pen('mouseReleased',480,320);
  await expect.poll(()=>content().match(/<!-- ink /g)?.length).toBe(1);
  await board.getByTitle('撤销').click();
  await expect.poll(content).toBe(saved);
  expect(await alpha(200)).toBeGreaterThan(0);
});

test('dense ink tiles survive pan, append, erase, cancel, undo and repaint at exact zoom',async({page})=>{
  const {inkLine}=await import('../../web/src/lib/board');
  const body=Array.from({length:17400},(_,i)=>{
    const x=i%100*16,y=Math.floor(i/100)*12+900;
    return inkLine(i.toString(16),[{x,y,time:0,pressure:.5},{x:x+8,y,time:10,pressure:.5}],true);
  }).join('');
  const {board,pen,content}=await openBoard(page,body);
  const canvas=board.locator(':scope > canvas').first();
  const alpha=(x:number,y:number)=>canvas.evaluate((el:HTMLCanvasElement,[x,y])=>el.getContext('2d')!.getImageData(x,y,1,1).data[3],[x,y]);
  for(const [x,y] of [[420,210],[1040,340]]){
    await pen('mousePressed',x,y); await pen('mouseMoved',x+190,y); await pen('mouseReleased',x+190,y);
  }
  await expect.poll(()=>alpha(511,210)).toBeGreaterThan(0);
  expect(await alpha(512,210)).toBeGreaterThan(0);
  expect(await alpha(1100,340)).toBeGreaterThan(0);
  await expect.poll(()=>content().match(/<!-- ink /g)?.length).toBe(17402);
  const saved=content();
  await board.getByTitle('橡皮',{exact:true}).click();
  await pen('mousePressed',530,210);
  await expect.poll(()=>alpha(510,210)).toBe(0);
  expect(await alpha(1100,340)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await pen('mouseReleased',530,210);
  await expect.poll(()=>alpha(510,210)).toBeGreaterThan(0);
  await pen('mousePressed',530,210); await pen('mouseReleased',530,210);
  await expect.poll(()=>alpha(510,210)).toBe(0);
  await board.getByTitle('撤销').click();
  await expect.poll(()=>alpha(510,210)).toBeGreaterThan(0);
  await page.mouse.move(540,260);
  await page.mouse.wheel(0,65);
  await expect.poll(()=>alpha(510,145)).toBeGreaterThan(0);
  await page.mouse.wheel(0,-65);
  await expect.poll(()=>alpha(510,210)).toBeGreaterThan(0);
  await canvas.dispatchEvent('contextrestored');
  await expect.poll(()=>alpha(1100,340)).toBeGreaterThan(0);
  expect(content()).toBe(saved);
});

test('three direct pen choices and four toolbar edges keep options on the canvas', async ({page}) => {
  const {board}=await openBoard(page);
  const tools=board.locator('.board-tools');
  await expect(board).toHaveAttribute('data-toolbar','bottom');
  await expect(tools.locator('.board-pen')).toHaveCount(3);
  for (const color of ['红色钢笔','蓝色钢笔','主题色钢笔']) {
    const pen=tools.getByRole('button',{name:color});
    await pen.click();
    await expect(pen).toHaveAttribute('aria-pressed','true');
    await expect(board.locator('.board-options')).toHaveCount(0);
  }
  await page.setViewportSize({width:390,height:560});
  for (const edge of ['top','left','right','bottom']) {
    const handle = tools.locator('.board-handle');
    await handle.click();
    await expect(tools.locator('.board-pen')).toHaveCount(0);
    const grip = (await handle.boundingBox())!;
    await page.mouse.move(grip.x+12,grip.y+12);
    await page.mouse.down();
    await page.mouse.move(edge==='left'?10:edge==='right'?380:195,edge==='top'?10:edge==='bottom'?550:280,{steps:6});
    await page.mouse.up();
    await expect(handle).toHaveAttribute('aria-expanded','false');
    await handle.click();
    await expect(board).toHaveAttribute('data-toolbar',edge);
    await expect(board).toHaveAttribute('data-compact-tools','true');
    await tools.getByTitle('钢笔',{exact:true}).click();
    const panel=board.locator('.board-options');
    await expect(panel).toBeVisible();
    const box=(await panel.boundingBox())!, bar=(await tools.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x+box.width).toBeLessThanOrEqual(390);
    expect(box.y+box.height).toBeLessThanOrEqual(560);
    expect({top:bar.y+bar.height<=box.y,bottom:bar.y>=box.y+box.height,
      left:bar.x+bar.width<=box.x,right:bar.x>=box.x+box.width}[edge]).toBe(true);
    await board.getByLabel('关闭工具设置').click();
  }
});

async function tablet(page:Page) {
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'userAgent',{value:'ShaleAndroid Tablet'});
    const channel=new MessageChannel(), pending:number[]=[];
    const post=(value:unknown)=>channel.port1.postMessage(JSON.stringify(value));
    channel.port1.onmessage=event=>{
      const {id,action,input}=JSON.parse(event.data);
      if (action==='pen-keys') Reflect.set(window,'penSession',input);
      if (action==='board-ink' && input.commit===undefined) pending.push(id);
      else post({id,value:action==='pen-settings'?{}:true});
    };
    Object.assign(window,{connectInk:()=>window.postMessage('shale-host','*',[channel.port2]),
      finish:()=>{for(const id of pending.splice(0)) post({id,value:'BAD/BYCMAQAAgAz/iwEA'});},
      penKey:(down:boolean,time:number)=>post({penSession:Reflect.get(window,'penSession'),key:'upper',down,time}),pending});
  });
  const result=await openBoard(page);
  await page.evaluate(()=>Reflect.get(window,'connectInk')());
  const key=async(down:boolean,time:number)=>{
    await page.waitForFunction(()=>Reflect.get(window,'penSession'));
    await page.evaluate(([down,time])=>Reflect.get(window,'penKey')(down,time),[down,time]);
  };
  return {...result,key};
}

test('delayed Android stroke completion during pressure erase keeps the gesture and undo',async({page})=>{
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  const {pen,board,content}=await tablet(page);
  for(const y of [240,350]){
    await pen('mousePressed',400,y); await pen('mouseMoved',540,y); await pen('mouseReleased',540,y);
    await page.waitForFunction(()=>Reflect.get(window,'pending').length>0);
    if(y===240) {
      await page.evaluate(()=>Reflect.get(window,'finish')());
      await expect.poll(content).toContain('outline:');
    }
  }
  await pen('mousePressed',460,240,.95);
  await expect(board).toHaveAttribute('data-tool','eraser');
  await page.evaluate(()=>Reflect.get(window,'finish')());
  await page.waitForTimeout(80);
  await pen('mouseReleased',460,240);
  await page.waitForTimeout(500);
  expect(errors).toEqual([]);
  expect(content().match(/<!-- ink /g)).toHaveLength(1);
  await board.getByTitle('撤销').click();
  await expect.poll(()=>content().match(/<!-- ink /g)?.length).toBe(2);
});

test('Xiaomi short press opens the right-click menu, long press lassos and the pen moves that selection',async({page})=>{
  const {pen,key,board,content}=await tablet(page);
  const menu=()=>page.evaluate(()=>Reflect.get(window,'boardMenu'));
  await pen('mousePressed',400,250); await pen('mouseMoved',540,250); await pen('mouseReleased',540,250);
  await page.waitForFunction(()=>Reflect.get(window,'pending').length>0);
  await page.evaluate(()=>Reflect.get(window,'finish')());
  await expect.poll(content).toContain('outline:');
  const written=content();
  const circle=async()=>{
    await pen('mousePressed',360,210);
    await pen('mouseMoved',570,210);
    await pen('mouseMoved',570,300);
    await pen('mouseMoved',360,300);
    await pen('mouseReleased',360,210);
  };
  await key(true,0); await circle(); await key(false,200);
  await expect.poll(menu).toEqual(['粘贴', '全选']);
  await expect(board.locator('.board-selection')).toHaveCount(0);
  await page.evaluate(()=>Reflect.deleteProperty(window,'boardMenu'));
  await key(true,300); await circle(); await key(false,750);
  const selection=board.locator('.board-selection');
  await expect(selection).toHaveCount(1);
  expect(await menu()).toBeUndefined();
  await expect(board).toHaveAttribute('data-tool','pencil');
  const old=(await selection.boundingBox())!;
  await pen('mousePressed',470,250); await pen('mouseMoved',550,330); await pen('mouseReleased',550,330);
  await expect.poll(async()=>(await selection.boundingBox())?.x).toBeCloseTo(old.x+80,0);
  await expect.poll(content).not.toBe(written);
  expect(content().match(/<!-- ink /g)).toHaveLength(1);
  expect(content()).toContain('outline:');
  const moved=content();
  await key(true,900); await key(false,990);
  await expect.poll(menu).toEqual(['剪切', '拷贝', '复制', '粘贴', '全选', '删除']);
  await expect(selection).toHaveCount(1);
  await pen('mousePressed',330,390); await pen('mouseMoved',490,445); await pen('mouseReleased',490,445);
  await expect(selection).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(content()).toBe(moved);
  await board.getByTitle('撤销').click();
  await expect.poll(content).toBe(written);
});

test('free toolbar drag, fold, tap and cancellation keep the grip and active pen', async({page})=>{
  const {board,ui}=await openBoard(page);
  const tools=board.locator('.board-tools'), handle=tools.locator('.board-handle');
  const start=(await handle.boundingBox())!;
  await page.mouse.move(start.x+15,start.y+15);
  await page.mouse.down();
  await page.mouse.move(321,257,{steps:6});
  await page.mouse.up();
  const at=(await handle.boundingBox())!;
  expect(at.x).toBeCloseTo(306,0);
  expect(at.y).toBeCloseTo(242,0);
  await expect(handle).toHaveAttribute('aria-expanded','true');
  const cdp=await page.context().newCDPSession(page);
  for(const expanded of ['false','true','false','true']){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:321,y:257,id:1}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect(handle).toHaveAttribute('aria-expanded',expanded);
    expect((await handle.boundingBox())!.x).toBeCloseTo(at.x,0);
    expect((await handle.boundingBox())!.y).toBeCloseTo(at.y,0);
    await expect(board).toHaveAttribute('data-tool','pencil');
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:321,y:257,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:521,y:457,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  expect((await handle.boundingBox())!.x).toBeCloseTo(at.x,0);
  expect(ui()).not.toHaveProperty('boardToolbarPosition');
});

test('upper key takes over an active tip, release before pen-up commits once, blur cancels',async({page})=>{
  const {pen,key,board,content}=await tablet(page);
  await pen('mousePressed',400,250); await pen('mouseMoved',540,250); await pen('mouseReleased',540,250);
  await page.waitForFunction(()=>Reflect.get(window,'pending').length>0);
  await page.evaluate(()=>Reflect.get(window,'finish')());
  await expect.poll(content).toContain('outline:');
  const written=content();
  await pen('mousePressed',360,210);
  await key(true,500);
  await expect(board).toHaveAttribute('data-tool','lasso');
  await pen('mouseMoved',580,210); await pen('mouseMoved',580,310); await pen('mouseMoved',360,310);
  await key(false,1100);
  await expect(board.locator('.board-selection')).toHaveCount(1);
  await pen('mouseReleased',360,210);
  await key(true,1300);
  await expect(board).toHaveAttribute('data-tool','lasso');
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await key(false,1400);
  await expect(board).toHaveAttribute('data-tool','pencil');
  await expect(board.locator('.board-selection')).toHaveCount(1);
  expect(await page.evaluate(()=>Reflect.get(window,'boardMenu'))).toBeUndefined();
  expect(content()).toBe(written);
});

test('selection floating bar, right-click menu, bi-directional insert space, wheel zoom and zoom lock match Mojian', async ({page}) => {
  const {board, content} = await openBoard(page, '<!-- block a 160 160 240 -->\n测试文本\n<!-- end a -->\n');
  const menu = () => page.evaluate(() => Reflect.get(window, 'boardMenu'));
  // Right-click blank canvas shows 粘贴 / 全选 (no fabricated 插入文本块/撤销/重做).
  await page.mouse.click(500, 320, { button: 'right' });
  await expect.poll(menu).toEqual(['粘贴', '全选']);
  // Select block -> floating bar shows 复制 / 拷贝 / 剪切 / 删除 (no pin button).
  await page.mouse.click(180, 175);
  const bar = board.locator('.board-selection-bar');
  await expect(bar).toBeVisible();
  await expect(bar.locator('button')).toHaveText(['复制', '拷贝', '剪切', '删除']);
  await expect(board.locator('.board-pin')).toHaveCount(0);
  // Right-click inside selection box shows full selection menu.
  await page.mouse.click(180, 175, { button: 'right' });
  await expect.poll(menu).toEqual(['剪切', '拷贝', '复制', '粘贴', '全选', '删除']);
  // Duplicate (复制) clones left-down by 1 cell (-16, +16) and selects the clone.
  await bar.getByRole('button', { name: '复制' }).click();
  await expect(board.locator('.board-block')).toHaveCount(2);
  await expect(board.locator('.board-block').last()).toHaveCSS('left', '144px');
  await expect(board.locator('.board-block').last()).toHaveCSS('top', '176px');
  // Delete removes only the newly selected clone.
  await bar.getByRole('button', { name: '删除' }).click();
  await expect(board.locator('.board-block')).toHaveCount(1);
  // Bi-directional insert space: dragging UP shifts content upward by whole cells.
  await board.getByTitle('插入空白空间').click();
  await page.mouse.move(400, 128);
  await page.mouse.down();
  await page.mouse.move(400, 96);
  await expect(board.locator('.board-space-guide output')).toHaveText('-2 格');
  await page.mouse.up();
  await expect(board.locator('[data-block=a]')).toHaveCSS('top', '128px');
  // Ctrl+Wheel zooms ~1.12x per discrete notch and respects zoom lock.
  await board.getByTitle('钢笔', { exact: true }).click();
  await page.mouse.move(400, 300);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(board.locator('.board-scale')).toHaveText('112%');
  await board.locator('.board-tools').getByTitle('锁定缩放').click();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(board.locator('.board-scale')).toHaveText('112%');
  await expect(board.locator('.board-zoom-toast')).toBeVisible();
  expect(content()).toContain('测试文本');
});
