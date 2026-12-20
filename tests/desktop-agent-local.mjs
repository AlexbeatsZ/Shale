import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-local-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const pageId = crypto.randomUUID(), file = '复习.md';
const outputs = path.join(vault, '.shale-agent', 'outputs', pageId);
const image = path.join(root, '本地 课件.png');
const link = 'sandbox:/mnt/data/整理稿.docx';
const fence = '\x60'.repeat(3);
const body = ['开头', '', fence + 'text', '', '', '![](' + image + ')', '', '## 复习重点', '',
  '- [Word 文档](' + link + ')', '- [Markdown](sandbox:/mnt/data/讲义.md)', fence].join('\n');
const original = ['---','shale-page: agent','agent-format: 3','agent-id: ' + pageId,'---','',
  '@我{} ^msg-u-' + crypto.randomUUID().replaceAll('-', ''),'','复习','','@助手{} ^msg-a-' +
  crypto.randomUUID().replaceAll('-', ''),'',body,''].join('\n');
let app;
try {
  await fs.mkdir(outputs,{recursive:true});
  await fs.mkdir(path.join(profile,'server-data'),{recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'),JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(profile,'server-data','uistate.json'),JSON.stringify({
    tabs:[{path:file}],activePath:file,leftOpen:false,rightOpen:false}));
  const source = process.argv[3] ? await fs.readFile(process.argv[3],'utf8') : original;
  await fs.writeFile(path.join(vault,file), source);
  if (process.argv[5]) {
    const owner = /^agent-id: ([a-f0-9-]{36})$/m.exec(source)?.[1];
    assert.equal(owner, path.basename(process.argv[5]));
    await fs.cp(process.argv[5],path.join(vault,'.shale-agent','outputs',owner),{recursive:true});
  }
  await fs.writeFile(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aT8AAAAASUVORK5CYII=','base64'));
  await fs.writeFile(path.join(outputs,'整理稿.docx'),'test');
  await fs.writeFile(path.join(outputs,'讲义.md'),'# 已导入');
  await fs.writeFile(path.join(vault,'讲义.md'),'# 已有');
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:['--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env,HOME:root,USERPROFILE:root}});
  const page = await app.firstWindow();
  page.setDefaultTimeout(6000);
  await page.setViewportSize({width:1200,height:850});
  const reply = page.locator('.agent-message.assistant');
  await reply.first().waitFor({timeout:20000});
  const pic = reply.locator('img.cm-embed-image');
  if (process.argv[3]) {
    const log = page.locator('.agent-log');
    const loaded = new Set();
    await page.waitForTimeout(700);
    for (let i = 0; i < 60; i++) {
      const end = await log.evaluate((el,y)=>{el.scrollTop=y;return y>=el.scrollHeight-el.clientHeight},i*680);
      await page.waitForTimeout(100);
      for (const name of await pic.evaluateAll(nodes=>nodes.filter(n=>n.naturalWidth>0).map(n=>n.closest('.cm-image-wrap').dataset.localTarget))) loaded.add(name);
      if(end) break;
    }
    console.log('old answer loaded pictures',loaded.size,'code blocks',await reply.locator('.md-code').count(),'missing',await reply.locator('[data-render-error=image]').count());
    assert.equal(loaded.size, Number(process.argv[4] ?? 1));
    assert.equal(await fs.readFile(path.join(vault,file),'utf8'),source);
  } else await expect.poll(()=>pic.evaluateAll(nodes=>nodes.filter(n=>n.naturalWidth>0).length),{timeout:8000}).toBeGreaterThan(0);

  if (!process.argv[3]) {
    await expect(reply.locator('.md-code')).toHaveCount(0);
    await app.evaluate(({shell})=>{shell.openPath=async p=>{globalThis.opened=p;return ''}});
    await reply.getByText('Word 文档',{exact:true}).click();
    await expect.poll(()=>app.evaluate(()=>globalThis.opened)).toBe(path.join(outputs,'整理稿.docx'));
    await reply.getByText('Markdown',{exact:true}).click({button:'right'});
    await page.getByText('复制到当前笔记库',{exact:true}).first().click();
    await expect.poll(()=>fs.readFile(path.join(vault,'讲义 1.md'),'utf8').catch(()=>'')).toBe('# 已导入');
    assert.equal(await fs.readFile(path.join(vault,'讲义.md'),'utf8'),'# 已有');
    assert.equal(await fs.readFile(path.join(vault,file),'utf8'),original);
    console.log('open and copy passed');
  }
} finally {
  await app?.close();
  await fs.rm(root,{recursive:true,force:true});
}
