import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-reading-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const file = '化学平衡.md';
const q = 'msg-u-' + '1'.repeat(32), a = 'msg-a-' + '2'.repeat(32);
const original = ['---','shale-page: agent','agent-format: 3','agent-id: ' + crypto.randomUUID(),'---','',
  '@我{} ^' + q, '', '反应商和平衡常数有什么区别？', '',
  '@Codex/GPT-6.3 Astra{modelId=example;effort=high;verbosity=high} ^' + a, '',
  '反应商 $Q$ 由当前组成决定。温度一定时，平衡常数 $K$ 对应平衡时的反应商。', '',
  '对于反应 $\\mathrm{A+B \\rightleftharpoons C}$，用活度表示为', '',
  '$$Q = \\frac{a_{\\mathrm{C}}}{a_{\\mathrm{A}}a_{\\mathrm{B}}}$$', '',
  '@我{} ^msg-u-' + '3'.repeat(32), '', '根据 [[^' + a + ']]，怎样判断反应方向？', '',
  '@Codex/GPT-6.3 Astra{effort=high;verbosity=medium} ^msg-a-' + '4'.repeat(32), '',
  '当 $Q < K$ 时，反应向正方向进行。当 $Q > K$ 时，反应向逆方向进行。', ''].join('\n');
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.join(profile,'server-data'), {recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'), JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(vault,file), original);
  await fs.writeFile(path.join(profile,'server-data','settings.json'), JSON.stringify({
    vault:{path:vault}, ui:{theme:process.env.SHALE_READING_DARK ? 'shale-dark' : 'shale-light'}}));
  await fs.writeFile(path.join(profile,'server-data','uistate.json'), JSON.stringify({
    tabs:[{path:file}],activePath:file,leftOpen:false,rightOpen:false}));
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:['--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env,HOME:root,USERPROFILE:root}});
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.setViewportSize({width:1200,height:850});
  const reply = page.locator('.agent-message.assistant');
  await expect(reply.first().locator('.math-block mjx-container')).toBeAttached({timeout:60000});
  await expect(page.locator('.agent-page .cm-message-frame')).toHaveCount(0);
  const mode = async name => {
    await page.getByRole('button',{name:/— 切换视图/}).click({timeout:5000});
    await page.getByRole('menuitemcheckbox',{name,exact:true}).click({timeout:5000});
  };
  await mode('阅读视图');
  const frames = page.locator('.cm-message-frame');
  await expect(frames).toHaveCount(4);
  await expect(frames.locator('.cm-message-heading')).toHaveText(['Question 1-1',
    'Answer 1-1 Codex/GPT-6.3 Astra High (High)', 'Question 2-1', 'Answer 2-1 Codex/GPT-6.3 Astra High (Medium)']);
  await expect(frames.nth(1).locator('.math-block mjx-container')).toBeAttached();
  await expect(frames.nth(2).locator('.cm-wikilink')).toHaveText('Msg. (A-1-1)');
  const style = await frames.first().evaluate(el => {
    const font = sel => { const s = getComputedStyle(el.querySelector(sel)); return [s.fontFamily,s.fontSize]; };
    return [font('.cm-message-heading'),font('.cm-line'),getComputedStyle(el).backgroundColor];
  });
  assert.deepEqual(style[0],style[1]);
  assert.equal(style[2], 'rgba(0, 0, 0, 0)');
  const colors = await frames.locator('.cm-message-heading').evaluateAll(nodes => nodes.map(el => {
    const title = getComputedStyle(el);
    return { color:title.color, weight:title.fontWeight, dot:getComputedStyle(el,'::before').backgroundColor,
      body:getComputedStyle(el.parentElement.querySelector('.cm-line')).color };
  }));
  for (const {color,weight,dot,body} of colors) {
    assert.equal(weight,'600');
    assert.equal(color,dot);
    assert.notEqual(color,body);
  }
  assert.notEqual(colors[0].color, colors[1].color);
  console.log('PASS',style,colors.slice(0,2));
  if (process.env.SHALE_READING_IMAGE) {
    await page.setViewportSize({width:1060,height:1180});
    await page.evaluate(() => document.fonts.ready);
    await page.mouse.move(3,3);
    await page.waitForTimeout(500);
    const first = await frames.first().boundingBox(), last = await frames.last().boundingBox();
    await page.screenshot({path:process.env.SHALE_READING_IMAGE,scale:'css',clip:{
      x:first.x-18,y:first.y-18,width:first.width+36,height:last.y+last.height-first.y+36}});
  }
  await page.setViewportSize({width:440,height:920});
  await expect.poll(() => frames.nth(1).locator('.cm-message-heading').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.setViewportSize({width:1200,height:850});
  await mode('源码模式');
  await expect(frames).toHaveCount(0);
  await expect(page.locator('.cm-agent-header, .cm-agent-author, .cm-agent-id')).toHaveCount(0);
  const header = page.locator('.cm-line').filter({hasText:'@我{}'}).first();
  await expect(header).toBeVisible();
  await expect(header).toHaveCSS('box-shadow','none');
  if (process.env.SHALE_SOURCE_IMAGE) await page.screenshot({path:process.env.SHALE_SOURCE_IMAGE,scale:'css'});
  await mode('对话视图');
  await expect(reply.first()).toBeVisible();
  await expect(frames).toHaveCount(0);
  assert.equal(await fs.readFile(path.join(vault,file),'utf8'),original);
  assert.deepEqual(errors,[]);
  console.log('PASS chat, reading, narrow layout, source, unchanged file');
} catch (error) {
  if (app) await (await app.firstWindow()).screenshot({path:path.join(os.tmpdir(),'.agents','shale-heading-error.png')});
  throw error;
} finally {
  await app?.close();
  await fs.rm(root,{recursive:true,force:true});
}
