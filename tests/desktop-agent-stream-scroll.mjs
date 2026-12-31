import { draftEditor } from './agent-draft.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-stream-scroll-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const file = '平衡常数.md', data = path.join(profile, 'server-data');
const lines = Array.from({length:60}, (_,i) => '段落 '+i+' 光谱分析与能量守恒。').join('\n\n');
const prefix = ['---','shale-page: agent','agent-format: 3','agent-id: '+crypto.randomUUID(),'---','',
  '@我{} ^msg-u-'+crypto.randomUUID().replaceAll('-',''),'','课程开始','',
  '@助手{} ^msg-a-'+crypto.randomUUID().replaceAll('-',''),'',lines,''].join('\n');
let app, page, send, done;
const requests=[];
const server = createServer(async (req,res) => {
  let body='';
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  requests.push(request);
  res.writeHead(200, {'Content-Type':'text/event-stream'});
  const delta = value => res.write('data: '+JSON.stringify({choices:[{delta:value}]})+'\n\n');
  send = content => delta({content});
  done = () => res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  if (request.messages.at(-1).content === '工具中断') {
    send('正在读取资料。');
    delta({tool_calls:[{index:0,id:'lookup',type:'function',function:{name:'read_file',arguments:'{"path":"外部.md"}'}}]});
    res.end('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n');
  } else if(request.messages.at(-1).role === 'tool') {
    // Text before a tool call is progress. Truncate an actual answer after it.
    send('已核对能级关系。');
    res.end('data: {');
  }
  else if (request.messages.at(-1).content.includes('已核对能级关系。')) { send('接着计算。'); done(); }
});
try {
  await fs.mkdir(vault);
  await fs.mkdir(data,{recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'),JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(data,'settings.json'),JSON.stringify({vault:{path:vault,agentFolder:'06 Agents'}}));
  await fs.writeFile(path.join(data,'uistate.json'),JSON.stringify({tabs:[{path:file}],activePath:file,leftOpen:false,rightOpen:false}));
  await fs.writeFile(path.join(vault,file),prefix);
  await fs.writeFile(path.join(vault,'外部.md'),'光谱');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const config = path.join(root,'service.json');
  await fs.writeFile(config,JSON.stringify({baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',models:['study'],contextWindow:64000}));
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:['--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env, HOME:root,USERPROFILE:root}});
  page = await app.firstWindow();
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.setViewportSize({width:1100,height:940});
  await expect(page.locator('.agent-page')).toBeVisible({timeout:60000});
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({ canceled:false,filePaths:[file] });
    dialog.showMessageBox = async () => ({response:1});
  },config);
  const toggle = page.getByLabel('折叠/展开左侧边栏');
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await page.locator('.settings-backdrop').getByRole('button',{name:'学习对话',exact:true}).click();
  await page.getByText('导入 auth.json 或服务配置',{exact:true}).click();
  await expect(page.getByText('移除账号',{exact:true})).toHaveCount(1);
  await page.getByRole('button',{name:'关闭设置',exact:true}).click();
  if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
  const draft = draftEditor(page);

  const log = page.locator('.agent-log');
  const read = () => fs.readFile(path.join(vault,file),'utf8');
  const sync = async (a,b) => {
    const original = await read();
    assert.ok(original.includes(a));
    await fs.writeFile(path.join(vault,file+'.tmp'),original.replace(a,b));
    await fs.rename(path.join(vault,file+'.tmp'),path.join(vault,file));
    await expect(log.locator('.agent-message.user').first()).toContainText(b,{timeout:12000});
  };
  await draft.fill('持续输出'); await draft.press('Enter');
  await expect.poll(()=>typeof send).toBe('function');
  await sync('课程开始','课程引入');
  send('初始结论。\n\n');
  await expect.poll(read).toContain('state=streaming');
  const live = log.locator('.agent-turn-live.is-streaming');
  send('```html\n<button>waiting</button><script>const b=document.querySelector("button");b.textContent="ready";b.onclick=()=>b.textContent="clicked"</script>');
  await expect(live).toContainText('waiting');
  await expect(live.locator('iframe.html-attachment-frame')).toHaveCount(0);
  send('\n```\n\n');
  const frame = live.frameLocator('iframe.html-attachment-frame').frameLocator('iframe.agent-html-content');
  await expect(frame.locator('button')).toHaveText('ready');
  await frame.locator('button').click();
  await expect(frame.locator('button')).toHaveText('clicked');
  send('继续推导。\n\n');
  await expect(live).toContainText('继续推导。');
  await expect(frame.locator('button')).toHaveText('clicked');
  console.log('PASS interactive HTML before the stream ends');
  const gap = () => log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight);
  await expect.poll(gap).toBeLessThan(2);
  const box=await log.boundingBox();
  await page.mouse.move(box.x+100,box.y+box.height/2);
  await page.mouse.wheel(0,-26);
  await expect.poll(gap).toBeGreaterThan(20);
  const top = () => log.evaluate(el=>el.scrollTop);
  const slight = await top();
  send('离开底部后保持原位。\n\n');
  await expect.poll(read).toContain('离开底部后保持原位');
  await page.waitForTimeout(300);
  assert.ok(Math.abs(await top()-slight)<=2,'Small upward gesture must stop following');
  for(let i=0;i<9;i++) await page.mouse.wheel(0,-135);
  await page.waitForTimeout(250);
  const text = await log.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return Array.from(el.querySelectorAll('.agent-message.assistant .cm-line')).find(n=>
      n.textContent.startsWith('段落') && Math.abs(n.getBoundingClientRect().top-box.top-box.height/2)<100)?.textContent;
  });
  assert.ok(text);
  const marker = log.getByText(text,{exact:true});
  await expect(marker).toBeInViewport();
  const y = () => marker.evaluate(el=>el.getBoundingClientRect().top);
  const start = await y();
  // Chromium suspends requestAnimationFrame in offscreen opaque frames. The
  // initial layout and math must still be available before scrolling there.
  send('```html\n<div style="height:160px">公式 $x$</div>\n```\n\n');
  const offscreen = live.locator('iframe.html-attachment-frame').nth(1);
  await expect(offscreen).toBeAttached();
  await expect(offscreen).not.toBeInViewport();
  await expect(offscreen.contentFrame().frameLocator('iframe.agent-html-content').locator('mjx-container')).toHaveCount(1);
  await expect.poll(() => offscreen.evaluate(el => el.clientHeight)).toBeGreaterThanOrEqual(160);
  console.log('PASS offscreen HTML formulas and height during streaming');
  await sync('课程引入','课程概述');
  const offsets = [];
  // The provider is still streaming in the desktop host when the local
  // file service dies. Verify every delta reaches disk without a new turn.
  const origin = new URL(page.url()).origin;
  const {pid,url} = JSON.parse(await fs.readFile(path.join(data,'operations-endpoint.json'),'utf8'));
  assert.equal(url,origin);
  assert.ok(Number.isSafeInteger(pid) && pid>1 && pid!==app.process().pid);
  assert.deepEqual(await (await fetch(origin+'/healthz')).json(),{ok:true,pid});
  process.kill(pid,'SIGKILL');
  for(let i=0;i<36;i++) {
    send('逐步推导 '+i+'。\n\n$$E_{'+i+'}=h\\nu$$\n\n');
    await page.waitForTimeout(85);
    offsets.push(await y()-start);
    if(i===14 && process.env.SHALE_STREAM_SHOT) await page.screenshot({path:process.env.SHALE_STREAM_SHOT,scale:'css'});
  }
  await expect.poll(read,{timeout:20000}).toContain('逐步推导 35');
  assert.notEqual((await (await fetch(origin+'/healthz')).json()).pid,pid);
  await page.getByTitle('滚动到底部').click();
  await expect.poll(gap).toBeLessThan(2);
  for (let i=0;i<7;i++) await page.mouse.wheel(0,-130);
  await page.waitForTimeout(500);
  const reading = await log.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return Array.from(el.querySelectorAll('.agent-turn-live .cm-line')).find(n=>
      n.textContent.includes('逐步推导') && Math.abs(n.getBoundingClientRect().top-box.top-box.height/2)<150)?.textContent;
  });
  assert.ok(reading);
  const liveMarker = log.getByText(reading,{exact:true});
  const liveY = () => liveMarker.evaluate(el=>el.getBoundingClientRect().top);
  const liveStart = await liveY();
  for (let i=36; i<48; i++) {
    send('逐步推导 '+i+'。\n\n$$E_{'+i+'}=h\\nu$$\n\n');
    await page.waitForTimeout(95);
    offsets.push(await liveY()-liveStart);
  }
  await expect.poll(read).toContain('逐步推导 47');
  done();
  await expect(log.locator('.agent-message.assistant')).toHaveCount(2,{timeout:10000});
  await page.waitForTimeout(600);
  offsets.push(await liveY()-liveStart);
  console.log('stream shifts',Math.min(...offsets),Math.max(...offsets),offsets.slice(-13));
  assert.ok(offsets.every(n=>Math.abs(n)<=2));
  const result = await read();
  assert.ok(result.includes('课程概述') && !result.includes('state=streaming'));
  assert.equal(result.split('持续输出').length,2);
  for(let i=0;i<48;i++) assert.equal(result.split('逐步推导 '+i+'。').length,2);
  await page.getByTitle('滚动到底部').click();
  await expect.poll(gap).toBeLessThan(2);
  // Force invoke completion to beat the final delta notification.
  await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows().find(win => win.webContents.getURL().startsWith('http://127.0.0.1:')).webContents;
    const send = contents.send.bind(contents);
    contents.send = (channel,...args) => {
      if (channel === 'agent:delta' && args[1] === '已核对能级关系。') return;
      return send(channel,...args);
    };
  });
  await draft.fill('工具中断'); await draft.press('Enter');
  // Once the tool follow-up emits text, only the user may continue it.
  await expect(page.getByText(/未自动重发/)).toBeVisible({timeout:10000});
  await expect(page.getByTitle('从中断处继续写')).toBeVisible();
  assert.equal(requests.filter(request=>request.messages.at(-1).role==='tool').length,1);
  await page.getByTitle('从中断处继续写').click();
  await expect.poll(read,{timeout:10000}).toContain('已核对能级关系。接着计算。');
  assert.equal((await read()).split('工具中断').length,2);
  assert.equal(requests.length,4);
  assert.match(requests[3].messages.at(-1).content,/外部\.md/);
  assert.ok(requests[3].tools.some(tool=>tool.function.name==='view_document'));
  // An external writer modified this exact turn. It must win, even
  // when the conversation and question IDs have not changed.
  await draft.fill('并发保护'); await draft.press('Enter');
  await expect.poll(()=>requests.length).toBe(5);
  send('待同步正文。');
  await expect.poll(read).toContain('待同步正文。');
  await page.waitForTimeout(250);
  const changed = (await read()).replace('待同步正文。','另一台设备保留的正文。');
  await fs.writeFile(path.join(vault,file),changed);
  await page.waitForTimeout(1200);
  send('新内容。');
  done();
  await expect(page.locator('.agent-bottom [role=alert]')).toContainText('笔记已变化');
  await expect(page.getByRole('button',{name:'显示副本'})).toBeVisible();
  await expect.poll(async () => {
    const dir = path.join(profile, 'agent', 'unsaved');
    const names = await fs.readdir(dir);
    assert.equal(names.length, 1);
    return fs.readFile(path.join(dir, names[0]), 'utf8');
  }).toBe('待同步正文。新内容。');
  assert.equal(await read(),changed);
  assert.deepEqual(errors,[]);
  console.log('PASS saved stream, two external replacements, public progress and resume');
} catch(error) {
  console.error(error);
  if(page) console.log((await page.locator('body').innerText()).slice(-650));
  throw error;
} finally {
  server.closeAllConnections(); server.close();
  if (app) {
    const timeout = setTimeout(()=>app.process().kill('SIGKILL'),10000);
    try { await app.close().catch(()=>{}); } finally { clearTimeout(timeout); }
  }
  await fs.rm(root,{recursive:true,force:true});
}
