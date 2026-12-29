import { draftEditor } from './agent-draft.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { promises as fs } from 'node:fs';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-interrupt-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const file = '06 Agents/课程/平衡常数.md', data = path.join(profile, 'server-data');
const questionId = () => 'msg-u-' + crypto.randomUUID().replaceAll('-', '');
const first = questionId(), moved = questionId();
const header = () => ['---', 'shale-page: agent', 'agent-format: 3', 'agent-id: ' + crypto.randomUUID(), '---', ''].join('\n');
const pins = Buffer.from(JSON.stringify([{ path: '外部.md', label: '外部', text: '固定快照', version: 1, selection: false }])).toString('base64');
const prefix = header() + '\n@我{} ^' + first + '\n\n原问题\n\n<!--shale-pins:' + first + ' ' + pins + '-->\n';
let app, page;
const requests = [];
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const request = JSON.parse(body);
  requests.push(request);
  if (requests.length === 1) { res.writeHead(400); res.end('offline'); return; }
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const delta = value => res.write('data: ' + JSON.stringify({ choices: [{ delta: value }] }) + '\n\n');
  const last = request.messages.at(-1);
  if (last.role === 'tool') return;
  if (last.content.endsWith('开始查阅')) {
    delta({ content: '正在核对教材。' });
    delta({ tool_calls: [{ index: 0, id: 'lookup', type: 'function', function: { name: 'read_file', arguments: '{"path":"外部.md"}' } }] });
    res.end('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n\n');
    return;
  }
  delta({ content: last.content.endsWith('插话') ? '插话已收到。' : '重试成功。' });
  res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
});
try {
  const topics = path.join(vault, '06 Agents/课程/_Memory/Topics');
  await fs.mkdir(topics, { recursive: true });
  const progress = '- 本课进度 · 2026-12-21 [[^' + first + ']]\n- 已移出内容 · 2026-12-21 [[^' + moved + ']]\n';
  await fs.writeFile(path.join(topics, 'progress.md'), progress);
  await fs.writeFile(path.join(vault, '06 Agents/移出.md'), header() + '\n@我{} ^' + moved + '\n\n其他问题\n');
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
  const retry = page.getByTitle('从头重试这个问题');
  await retry.click();
  await expect(page.locator('.agent-bottom [role=alert]')).toContainText('400');
  await expect(page.locator('.agent-chip.fixed')).toHaveCount(1);
  await retry.click();
  await expect(log.locator('.assistant')).toContainText('重试成功。');
  for (const request of requests.slice(0, 2)) {
    assert.match(request.messages.at(-1).content, /固定快照/);
    assert.doesNotMatch(request.messages[0].content, /本课进度/);
    assert.match(request.messages.at(-1).content, /本课进度/);
    assert.doesNotMatch(JSON.stringify(request.messages), /已移出内容/);
  }
  assert.ok((await read()).includes(pins));
  assert.equal(await fs.readFile(path.join(topics, 'progress.md'), 'utf8'), progress);
  await draft.fill('开始查阅');
  await draft.press('Enter');
  await expect(log.locator('.agent-turn-live .agent-activity')).toContainText('正在核对教材。');
  await draft.fill('插话');
  await page.getByTitle('中断并发送').click();
  await expect(log.locator('.assistant').last()).toContainText('插话已收到。');
  const history = log.locator('.user .agent-activity');
  await history.locator('button').click();
  await expect(history).toContainText('正在核对教材。');
  await expect(history).toContainText('read_file');
  assert.doesNotMatch(await read(), /正在核对教材|read_file/);
  assert.doesNotMatch(JSON.stringify(requests.at(-1).messages), /正在核对教材|固定快照/);
  assert.deepEqual(errors, []);
  console.log('PASS retry pins, scoped memory, interjection and retained tool progress');
} catch(error) {
  if(page) console.log((await page.locator('body').innerText()).slice(-650));
  throw error;
} finally {
  server.closeAllConnections(); server.close();
  if (app) await app.close().catch(()=>{});
  await fs.rm(root,{recursive:true,force:true});
}
