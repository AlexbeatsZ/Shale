import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, {recursive:true});
const root = await fs.mkdtemp(path.join(base, 'agent-outline-'));
const vault = path.join(root,'vault'), profile = path.join(root,'profile'), data = path.join(profile,'server-data');
const chat = '学习.md', note = '笔记.md';
const message = (role, text) => '@' + (role === 'u' ? '我' : '助手') + '{} ^msg-' + role + '-' +
  crypto.randomUUID().replaceAll('-','') + '\n\n' + text;
const lines = Array.from({length:55},(_,i) => '观察记录 ' + i);
const original = ['---\nshale-page: agent\nagent-format: 3\nagent-id: ' + crypto.randomUUID() + '\n---',
  message('u','为什么会有两个峰？'), message('a', [
    '# 光谱', ...lines, '## 归属', '第一处', ...lines, '## 归属', '第二处', ...lines, '### 小结', ...lines,
  ].join('\n\n')),
  message('u','换一种解释'), message('a',['## 归属', '第三处', ...lines].join('\n\n')),
  message('u','还有问题')].join('\n\n') + '\n';
let app, page;
try {
  await fs.mkdir(vault);
  await fs.mkdir(data,{recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'), JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(data,'settings.json'), JSON.stringify({vault:{path:vault},ui:{vimEnabled:true,vimInputMethod:false}}));
  await fs.writeFile(path.join(data,'uistate.json'), JSON.stringify({tabs:[chat,note].map(path=>({path})),activePath:chat,leftOpen:false,rightOpen:true,rightPanel:'outline'}));
  await fs.writeFile(path.join(vault,chat),original);
  await fs.writeFile(path.join(vault,note),'# 普通笔记');
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:[...process.argv.slice(3),'--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env,HOME:root,USERPROFILE:root}});
  page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const log = page.locator('.agent-log');
  const outline = page.getByRole('navigation', {name:'文档大纲'});
  const action = name => outline.getByRole('button', {name, exact:true});
  const offset = item => item.evaluate(el => el.getBoundingClientRect().top - el.closest('.agent-log').getBoundingClientRect().top);
  await expect(log.locator('.agent-message .cm-editor')).toHaveCount(5,{timeout:60000});
  await expect(action('归属')).toHaveCount(3);
  for (const index of [1,0,2,0]) {
    await action('归属').nth(index).click();
    const body = log.locator('.cm-line').filter({hasText:['第一处','第二处','第三处'][index]});
    await expect(body).toBeInViewport();
    await expect.poll(()=>offset(body)).toBeLessThan(150);
    console.log('Heading',index, await log.evaluate(el => el.scrollTop));
  }
  await action('第 2 轮 · 换一种解释').click();
  await expect.poll(()=>offset(log.locator('.agent-message.user').nth(1))).toBeCloseTo(14,0);
  await action('收起 第 1 轮 · 为什么会有两个峰？').click();
  await expect(action('归属')).toHaveCount(1);
  await expect(action('第 3 轮 · 还有问题')).toBeVisible();
  await action('展开 第 1 轮 · 为什么会有两个峰？').click();
  await action('小结').click();
  const summary = log.locator('.cm-line').filter({hasText:'小结'});
  await expect(summary).toBeInViewport();
  await expect.poll(()=>offset(summary)).toBeLessThan(50);
  if (process.env.OUTLINE_IMAGE) await page.screenshot({path:process.env.OUTLINE_IMAGE,scale:'css'});
  await action('第 3 轮 · 还有问题').click();
  await expect(log.locator('.agent-message.user').last()).toBeInViewport();
  await page.locator('[data-tab-path="' + note + '"]').first().click();
  await expect(action('普通笔记')).toBeVisible();
  const nativeTitle = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(win => win.getTitle()));
  await expect.poll(nativeTitle).toContain('笔记 - Shale');
  await expect(outline.locator('[data-outline-action]')).toHaveCount(1);
  await page.locator('[data-tab-path="' + chat + '"]').first().click();
  await expect(action('第 3 轮 · 还有问题')).toBeVisible();
  await expect.poll(nativeTitle).toContain('学习 - Shale');
  for (const branch of ['学习 分支', '学习 分支 1']) {
    const button = page.locator('.agent-page:visible').getByRole('button',{name:'分支',exact:true}).first();
    await button.click();
    await expect.poll(nativeTitle).toContain(branch + ' - Shale');
    await expect(page.locator('.agent-page:visible .agent-message')).toHaveCount(2);
    const data = await fs.readFile(path.join(vault, branch + '.md'), 'utf8');
    assert.ok(data.includes('为什么会有两个峰？') && data.includes('小结') && !data.includes('换一种解释'));
    assert.ok(!original.includes(data.match(/agent-id: .+/)[0]));
    await page.locator('[data-tab-path="' + chat + '"]').first().click();
    await expect(action('第 3 轮 · 还有问题')).toBeVisible();
  }
  await page.locator('.agent-page:visible').getByRole('button',{name:'源码模式'}).click();
  await expect(page.locator('.cm-agent-header[data-shale-no-format="true"] .cm-agent-author').first()).toBeVisible();
  await expect(action('第 3 轮 · 还有问题')).toHaveCount(0);
  await expect(action('归属')).toHaveCount(3);
  assert.equal(await fs.readFile(path.join(vault,chat),'utf8'),original);
  assert.deepEqual(errors,[]);
  console.log('PASS agent outline');
} finally {
  await app?.close();
  await fs.rm(root,{recursive:true,force:true});
}
