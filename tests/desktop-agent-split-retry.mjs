import { draftEditor } from './agent-draft.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-split-retry-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const file = '平衡常数.md', data = path.join(profile, 'server-data');
const prefix = ['---','shale-page: agent','agent-format: 3','agent-id: '+crypto.randomUUID(),'---','',
  '@我{} ^msg-u-'+crypto.randomUUID().replaceAll('-',''),'','课程开始','',
  '@助手{} ^msg-a-'+crypto.randomUUID().replaceAll('-',''),'','课程概览',''].join('\n');
let app, page;
const requests=[];
const server = createServer(async (req,res) => {
  let body='';
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  requests.push(request);
  res.writeHead(200, {'Content-Type':'text/event-stream'});
  // The answer looks complete, but the connection closes before the end marker.
  const content = requests.length === 1 ? '原回答已经显示。'
    : request.messages.at(-1).content.includes('原回答已经显示。') ? '用户手动续写。' : '第二次生成覆盖。';
  res.write('data: '+JSON.stringify({top_p: requests.length === 1 ? 0.98 : undefined, choices:[{delta:{content}}]})+'\n\n');
  if (requests.length === 1) res.end();
  else res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
});
try {
  await fs.mkdir(vault);
  await fs.mkdir(data,{recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'),JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(data,'settings.json'),JSON.stringify({vault:{path:vault,agentFolder:'06 Agents'}}));
  await fs.writeFile(path.join(data,'uistate.json'),JSON.stringify({tabs:[{path:file}],activePath:file,leftOpen:false,rightOpen:false}));
  await fs.writeFile(path.join(vault,file),prefix);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const config = path.join(root,'service.json');
  await fs.writeFile(config,JSON.stringify({baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',models:['study'],contextWindow:64000}));
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:['--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env, HOME:root,USERPROFILE:root}});
  page = await app.firstWindow();
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.setViewportSize({width:1500,height:940});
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
  await page.evaluate(path=>window.app.workspace.getLeaf('split').openFile(window.app.vault.getAbstractFileByPath(path)),file);
  const panes = page.locator('.agent-page');
  await expect(panes).toHaveCount(2);
  const draft = draftEditor(panes.nth(1));
  const read = () => fs.readFile(path.join(vault,file),'utf8');
  await draft.fill('同一问题只问一次');
  await draft.press('Enter');
  await expect.poll(read).toContain('原回答已经显示。');
  await page.waitForTimeout(2000); // Longer than the first automatic retry delay.
  assert.equal(requests.length,1);
  for (const pane of [panes.first(),panes.last()]) {
    await expect(pane.locator('.agent-log')).toContainText('原回答已经显示。');
    await expect(pane.getByTitle('从中断处继续写')).toBeVisible();
    await expect(pane.locator('.agent-answer-details').first()).toHaveAttribute('aria-label', /top_p 未记录/);
    await expect(pane.locator('.agent-answer-details .is-warn')).toHaveText('top_p 0.98');
  }
  await panes.first().getByTitle('从中断处继续写').click();
  await expect.poll(read).toContain('原回答已经显示。用户手动续写。');
  const result = await read();
  assert.equal(requests.length,2);
  assert.doesNotMatch(result, /topP=/);
  for (const pane of [panes.first(),panes.last()]) {
    await expect(pane.locator('.agent-answer-details .is-warn')).toHaveCount(0);
    await expect(pane.locator('.agent-answer-details').last()).toHaveAttribute('aria-label', /top_p 未记录/);
  }
  for (const text of ['同一问题只问一次','原回答已经显示。','用户手动续写。']) assert.equal(result.split(text).length,2);
  assert.ok(!result.includes('第二次生成覆盖。'));
  assert.deepEqual(errors,[]);
  console.log('PASS two panes, one POST after EOF, one explicit continuation, original text preserved');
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
