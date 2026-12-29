import { draftEditor } from './agent-draft.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-answer-links-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const file = '平衡常数.md', data = path.join(profile, 'server-data');
const table = '|物质|浓度|\n|---|---|\n|A|1|';
const html = '~~~html\n<button>平衡</button>\n~~~';
const prefix = ['---','shale-page: agent','agent-format: 3','agent-id: '+crypto.randomUUID(),'---','',
  '@我{} ^msg-u-'+crypto.randomUUID().replaceAll('-',''),'','给出定义。','',
  '@助手{} ^msg-a-'+crypto.randomUUID().replaceAll('-',''),'','# 平衡','',
  '$$x=1$$ ^eq-start','',table,'',html,'','> [!note] 条件\n> 恒温。',''].join('\n');
const other = '$$y=2$$ ^eq-energy\n\n$$z=3$$ ^eq-energy-2\n\n' + table + '\n\n^table-data';
const blocks = ['引用笔记 [[^eq-energy]]。',
  '\\[G=H-TS\\] ^eq-energy','由 [[^eq-energy]] 可得。',table+'\n\n^table-data','见 [[^table-data]]。',
  html+'\n^html-demo','见 [[^html-demo]]。','> [!note] 温度\n> 保持恒温。 ^note-temp','见 [[^note-temp]]。',
  '~~~svg\n<svg width="40" height="24"><circle cx="12" cy="12" r="10"/></svg>\n~~~\n^svg-fig','见 [[^svg-fig]]。',
  '~~~python\nprint("[[^eq-energy]]")\n~~~\n^code-demo','见 [[^code-demo]]。',
  '$$F=ma$$ ^eq-energy','再用 [[^eq-energy]]。'];
const expected = ['外部/Eq. (0-1)','Eq. (1-2)','Table 1-2','HTML 1-2','Note 1-2','SVG 1-1','Code 1-1','Eq. (1-3)'];
let app, page, resume, finish;
const requests = [];
const server = createServer(async (req,res) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  requests.push(JSON.parse(data));
  res.writeHead(200, {'Content-Type':'text/event-stream'});
  const send = content => res.write('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n');
  if (requests.length === 1) {
    for (const block of blocks) {
      send(block+'\n\n');
      await new Promise(resolve => setTimeout(resolve,80));
    }
    await new Promise(resolve => { resume = resolve; });
    for (let i=1; i<=100; i+=5) {
      send(Array.from({length:5},(_,j)=>'$$x_{'+(i+j)+'}='+(i+j)+'$$ ^eq-series-'+(i+j)+'\n\n由 [[^eq-series-'+(i+j)+']] 继续推导。\n\n').join(''));
      await new Promise(resolve => setTimeout(resolve,95));
    }
    send('回到 [[^eq-energy]]。');
    await new Promise(resolve => { finish = resolve; });
  } else if (requests.length === 3 || requests.length === 7) {
    send('半截公式\n\n$$G=H-');
    return;
  } else if (requests.length === 4) send('TS$$ ^eq-energy\n\n续写完成，见 [[^eq-energy]]。');
  else if (requests.length === 5) send('新的解答。');
  else if (requests.length === 6) send('补充说明。');
  else if (requests.length === 8) send('重新开始。这里的 $G=H-TS$ 是自由能。不要带上这句话。');
  else if (requests.length === 9) send('对于恒温恒压过程，体系的吉布斯自由能降低。');
  else send('继续使用 [[^eq-energy-4]]。');
  res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
});
try {
  await fs.mkdir(vault);
  await fs.mkdir(data,{recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'),JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(data,'settings.json'),JSON.stringify({vault:{path:vault,agentFolder:'06 Agents'}}));
  await fs.writeFile(path.join(data,'uistate.json'),JSON.stringify({tabs:[{path:file}],activePath:file,leftOpen:false,rightOpen:false}));
  await fs.writeFile(path.join(vault,file),prefix);
  await fs.writeFile(path.join(vault,'外部.md'),other);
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
  await draft.fill('继续推导'); await draft.press('Enter');
  const live = page.locator('.agent-turn-live .agent-md');
  const saved = page.locator('.agent-message.assistant').last();
  const read = () => fs.readFile(path.join(vault,file),'utf8');
  await expect.poll(()=>typeof resume,{timeout:15000}).toBe('function');
  assert.match(requests[0].messages[0].content,/自动去重/);
  await expect(live.locator('.cm-wikilink')).toHaveText(expected);
  await expect(live.locator('.cm-equation-number')).toHaveText(['(1-2)','(1-3)']);
  await expect(live.locator('.cm-html-preview iframe')).toHaveCount(0);
  await expect.poll(read).toContain('eq-energy-3');
  await expect.poll(read).toContain('state=streaming');
  const liveId = (await read()).match(/state=streaming[^}]*\} \^(msg-a-\w+)/)[1];
  const figure = live.locator('.cm-svg-diagram');
  await expect(figure.getByTitle('复制显式引用')).toHaveCount(1);
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.lastCopy = text; }; });
  await figure.getByTitle('复制显式引用').evaluate(el=>el.click());
  await expect.poll(()=>page.evaluate(()=>window.lastCopy)).toBe('![[^svg-fig]]');
  await figure.getByTitle('复制隐式引用').evaluate(el=>el.click());
  await expect.poll(()=>page.evaluate(()=>window.lastCopy)).toBe('[[^svg-fig]]');
  if (process.env.SHALE_REFERENCE_PREVIEW) await page.screenshot({path:process.env.SHALE_REFERENCE_PREVIEW});
  await page.evaluate(()=>{
    window.slow=[];
    new PerformanceObserver(list=>window.slow.push(...list.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask'});
  });
  resume();
  await expect.poll(()=>typeof finish,{timeout:20000}).toBe('function');
  await expect(live.locator('.cm-wikilink').last()).toHaveText('Eq. (1-3)',{timeout:15000});
  console.log('100 equations, renderer tasks >=50 ms',await page.evaluate(()=>window.slow));
  await expect(live.locator('.cm-wikilink').filter({hasText:'Eq. (1-103)'})).toHaveCount(1);
  await live.locator('.cm-wikilink').last().click();
  await expect(live.locator('.cm-equation-number').filter({hasText:'(1-3)'})).toBeInViewport();
  await page.getByTitle('滚动到底部').click();
  finish();
  await expect(page.locator('.agent-message.assistant')).toHaveCount(2,{timeout:15000});
  await expect(saved.locator('.cm-wikilink').last()).toHaveText('Eq. (1-3)',{timeout:15000});
  await expect.poll(read).toContain('[[^eq-energy-4]]');
  const source = await read();
  assert.ok(source.startsWith(prefix.trimEnd()));
  assert.ok(source.includes(liveId) && !source.includes('state=streaming'));
  for (const s of ['笔记 [[^eq-energy]]','^eq-energy-3','由 [[^eq-energy-3]]','^table-data-2','[[^table-data-2]]','print("[[^eq-energy]]")']) assert.ok(source.includes(s),s);
  assert.equal(await fs.readFile(path.join(vault,'外部.md'),'utf8'),other);
  await expect(saved.locator('[data-render-pending]')).toHaveCount(0);
  await saved.evaluate(el=>el.scrollIntoView({block:'start'}));
  await expect(saved.locator('.cm-wikilink').first()).toHaveText(expected[0]);
  // CodeMirror only mounts links within its viewport margin.
  for (const [index, label] of expected.entries()) {
    const link = saved.locator('.cm-wikilink').filter({hasText:label}).first();
    await expect(link).toHaveText(label);
    if (index === 4) await link.evaluate(el=>el.scrollIntoView({block:'start'}));
  }
  await draft.fill('再算一次'); await draft.press('Enter');
  await expect(page.locator('.agent-message.assistant')).toHaveCount(3,{timeout:15000});
  assert.ok(requests[1].messages.some(m=>m.role==='assistant' && m.content.includes('[[^eq-energy-4]]')));
  await expect(saved.locator('.cm-wikilink')).toHaveText('Eq. (1-3)');
  const interrupt = async question => {
    await draft.fill(question); await draft.press('Enter');
    await expect(live).toContainText('半截公式',{timeout:15000});
    await page.getByTitle('停止生成').click();
    await expect(page.getByTitle('从中断处继续写')).toBeVisible();
  };
  await interrupt('模拟中断');
  const interruptedId = (await read()).match(/state=streaming[^}]*\} \^(msg-a-\w+)/)[1];
  await page.reload();
  await expect(page.locator('.agent-bottom [role=alert]')).toContainText('已找回',{timeout:15000});
  if (process.env.SHALE_REFERENCE_PREVIEW) await page.screenshot({path:process.env.SHALE_REFERENCE_PREVIEW.replace('.png','-retry.png')});
  await page.getByTitle('从中断处继续写').click();
  await expect.poll(read,{timeout:15000}).toMatch(/续写完成，见 \[\[\^eq-[\w-]+\]\]/);
  const joined = await read();
  assert.ok(joined.includes(interruptedId) && !joined.includes('state=streaming'));
  // Automatic closure at interruption can already have assigned a stable ID.
  const formulaId = joined.match(/\$\$G=H-TS\$\$ \^(eq-[\w-]+)/)?.[1];
  assert.ok(formulaId && !['eq-energy', 'eq-energy-2', 'eq-energy-3', 'eq-energy-4'].includes(formulaId));
  assert.ok(joined.includes('续写完成，见 [[^' + formulaId + ']]'));
  assert.equal(joined.split('模拟中断').length,2);
  assert.equal(joined.split('半截公式').length,2);
  const request = requests[3];
  assert.match(request.messages.at(-1).content,/模拟中断[\s\S]*只输出新增内容[\s\S]*半截公式/);
  assert.ok(request.tools.some(tool => tool.function.name === 'view_document'));
  assert.ok(!request.tools.some(tool => ['exec_command', 'apply_patch', 'save_artifact', 'write_stdin', 'tool_search'].includes(tool.function.name)));
  await saved.hover();
  await saved.getByTitle('用当前模型重新回答，保留原回答').click();
  await expect.poll(read,{timeout:15000}).toContain('新的解答。');
  assert.ok((await read()).startsWith(joined.trimEnd()));
  assert.match(requests[4].messages.at(-1).content,/模拟中断[\s\S]*重新独立回答/);
  await saved.hover();
  await saved.getByTitle('在新一轮继续写').click();
  await expect.poll(read,{timeout:15000}).toContain('补充说明。');
  await interrupt('再次中断');
  await page.getByTitle('从头重试这个问题').click();
  await expect.poll(read,{timeout:15000}).toContain('重新开始。');
  assert.equal((await read()).split('再次中断').length,3);
  assert.equal(requests[7].messages.at(-1).content,'再次中断');
  console.log('PASS interrupted reload, resume across math, retry, preserve old answers and continue saved answer');
  const selectExcerpt = async (from, to) => {
    await saved.locator('.agent-md').evaluate((body, [from, to]) => {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node; (node = walker.nextNode());) {
        if (node.data.includes(from)) range.setStart(node, node.data.indexOf(from));
        if (node.data.includes(to)) {
          range.setEnd(node, node.data.indexOf(to) + to.length);
          const selection = document.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          return;
        }
      }
      throw Error('Missing excerpt');
    }, [from, to]);
  };
  const active = page.locator('.agent-page:has(.agent-tab-nav)');
  const candidate = active.locator('.agent-chip:not(.fixed)');
  const fixed = active.locator('.agent-chip.fixed');
  await expect(saved.locator('mjx-container')).toBeVisible();
  await selectExcerpt('这里的', '是自由能');
  await expect(candidate).toContainText(/平衡常数 · 第 \d+ 轮回答/);
  await candidate.locator('button').first().click();
  const excerpt = '这里的 $G=H-TS$ 是自由能';
  await expect(page.locator('.agent-raw')).toHaveText(excerpt);
  await page.locator('.agent-preview-pin').click();
  await expect(fixed).toHaveCount(1);
  await expect(candidate).toHaveCount(0);
  await draft.fill('这一步是怎么来的？');
  await draft.press('Enter');
  await expect(saved).toContainText('恒温恒压过程');
  const quotes = request => JSON.parse(request.messages.at(-1).content.split('\n')[1]);
  const local = quotes(requests[8]);
  assert.equal(local.length,1);
  assert.equal(local[0].text,excerpt);
  assert.equal(local[0].path,file);
  await selectExcerpt('恒温', '过程');
  await expect(candidate).toBeVisible();
  await page.locator('.agent-tab-new').click();
  await expect(page.locator('.agent-empty')).toBeVisible();
  if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
  await expect(fixed).toHaveCount(0);
  await expect(candidate).toContainText('平衡常数');
  await candidate.locator('button').first().click();
  await expect(page.locator('.agent-raw')).toHaveText('恒温恒压过程');
  if (process.env.SHALE_EXCERPT_PREVIEW)
    await page.screenshot({path:process.env.SHALE_EXCERPT_PREVIEW,scale:'css',animations:'disabled'});
  await active.getByTitle('固定到上下文').click();
  await expect(candidate).toHaveCount(0);
  await draftEditor(active).fill('这个条件有什么用？');
  await draftEditor(active).press('Enter');
  await expect.poll(()=>requests.length).toBeGreaterThan(9);
  const shared = quotes(requests[9]);
  assert.equal(shared.length,1);
  assert.equal(shared[0].text,'恒温恒压过程');
  assert.equal(shared[0].path,file);
  assert.doesNotMatch(JSON.stringify(requests[9].messages),/不要带上这句话|再次中断|吉布斯自由能降低/);
  console.log('PASS same-chat formula excerpt and new chat with only the selected text');
  assert.deepEqual(errors,[]);
  console.log('PASS live links, saved IDs, external references, 100 formulas, next turn and prompt');
} catch(error) {
  if(page) console.log((await page.locator('body').innerText()).slice(-650));
  throw error;
} finally {
  server.closeAllConnections(); server.close();
  if (app) await app.close().catch(()=>{});
  await fs.rm(root,{recursive:true,force:true});
}
