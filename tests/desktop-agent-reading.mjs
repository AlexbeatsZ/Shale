import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const root = await fs.mkdtemp(path.join(os.tmpdir(), '.agents', 'shale-reading-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const file = '化学平衡.md', note = '笔记.md';
const blocks = [
  ['.math-block', '复制公式', '$$K = \\frac{[C]}{[A][B]}$$', 'eq'],
  ['.cm-mermaid', '复制图表', '~~~mermaid\nflowchart LR\n A[反应物] --> B[生成物]\n~~~', 'code'],
  ['.cm-svg-diagram', '复制图表', '~~~svg\n<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><circle cx="60" cy="20" r="18" fill="#428675"/></svg>\n~~~', 'code'],
  ['.cm-html-preview', '复制 HTML', '~~~html\n<button onclick="this.textContent=2">1</button>\n~~~', 'html'],
  ['.cm-table-wrap', '复制表格', '|物质|浓度|\n|---|---|\n|A|1|', 'table'],
  ['.md-code', '复制代码块', '~~~python\nprint(42)\n~~~', 'code'],
  ['.md-callout', '复制 Callout', '> [!note] 平衡常数\n> 注意温度。', 'note'],
];
const answer = ['反应达到平衡时，平衡常数 $K$ 可写为', ...blocks.map(b => b[2])].join('\n\n');
const id = 'msg-a-' + crypto.randomUUID().replaceAll('-', '');
const original = ['---','shale-page: agent','agent-format: 2','agent-id: ' + crypto.randomUUID(),'---','',
  '**我** ^msg-u-' + crypto.randomUUID().replaceAll('-', ''),'','如何表示平衡常数？','','**助手** ^' + id,'',answer,''].join('\n');
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.join(profile,'server-data'), {recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'), JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(vault,file), original);
  await fs.writeFile(path.join(vault,note), '# 引用\n\n');
  await fs.writeFile(path.join(profile,'server-data','uistate.json'), JSON.stringify({
    tabs:[{path:file}],activePath:file,leftOpen:false,rightOpen:false}));
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:['--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env,HOME:root,USERPROFILE:root}});
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.setViewportSize({width:1200,height:850});
  const reply = page.locator('.agent-message.assistant');
  await expect(reply.locator('.math-block mjx-container')).toBeAttached({timeout:60000});
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.lastCopy = text; }; });
  async function copy(block,title) {
    await page.evaluate(() => { window.lastCopy = undefined; });
    const button = block.getByTitle(title,{exact:true});
    await button.scrollIntoViewIfNeeded({timeout:3000});
    await button.hover({timeout:3000});
    await button.click({timeout:3000});
    return page.evaluate(() => window.lastCopy);
  }
  await expect(reply.locator('.cm-content[contenteditable=true],.cm-source-toggle,.cm-embed-edit')).toHaveCount(0);
  const inline = reply.locator('.math-inline').first();
  await inline.hover();
  assert.equal(await copy(inline,'复制公式'),'$K$');
  const selected = await reply.locator('.cm-content').first().evaluate(el => {
    const view = el.cmTile.root.view, data = new DataTransfer();
    view.dispatch({selection:{anchor:0, head:5}});
    el.dispatchEvent(new ClipboardEvent('copy', {clipboardData:data, bubbles:true,cancelable:true}));
    view.dispatch({changes:{from:0,insert:'不可写'}});
    return [data.getData('text/plain'),view.state.doc.toString()];
  });
  assert.deepEqual(selected,[answer.slice(0,5),answer]);
  const pasted = [];
  for (const [selector, title, text, prefix] of blocks) {
    const block = reply.locator(selector).filter({has:page.getByTitle(title,{exact:true})}).first();
    assert.equal(await copy(block,title),text);
    const embed = await copy(block,'复制显式引用'), link = await copy(block,'复制隐式引用');
    assert.equal(embed, '!'+link);
    assert.ok(link.startsWith('[[^'+prefix+'-') && link.endsWith(']]'),link);
    pasted.push(embed,link);
    console.log('PASS',selector,title);
  }
  assert.equal(await copy(reply,'复制整条回答的显式引用'),'![[^'+id+']]');
  assert.equal(await copy(reply,'复制整条回答的隐式引用'),'[[^'+id+']]');
  assert.equal(await copy(reply,'复制回答正文'),answer);
  assert.equal(await fs.readFile(path.join(vault,file),'utf8'),original);
  await page.evaluate(path=>window.app.workspace.getLeaf('split').openFile(window.app.vault.getAbstractFileByPath(path)),note);
  const reader=page.locator('[data-document-id="'+note+'"]').first();
  await reader.locator('.cm-content').first().evaluate((el, text)=>{
    const view=el.cmTile.root.view;
    view.dispatch({changes:{from:view.state.doc.length,insert:text}});
  },pasted.join('\n\n')+'\n\n结束');
  await expect(reader.locator('.cm-note-embed')).toHaveCount(blocks.length);
  await expect(reader.locator('.cm-note-embed .math-block mjx-container')).toBeAttached();
  await expect(reader.locator('.cm-note-embed .cm-mermaid svg').first()).toBeAttached();
  await expect(reader.locator('.cm-note-embed .cm-svg-diagram')).toBeAttached();
  await expect(reader.locator('.cm-note-embed .cm-html-preview iframe')).toBeAttached();
  await expect(reader.locator('.cm-note-embed .cm-table')).toHaveCount(1);
  await expect(reader.locator('.cm-note-embed .md-callout')).toHaveCount(1);
  await expect(reader.locator('.cm-note-embed .cm-embed-edit,.cm-note-embed [contenteditable=true]')).toHaveCount(0);
  await expect(reader.locator('.cm-wikilink').first()).toHaveText('Eq. (1-1)');
  await expect(reader.locator('.cm-wikilink.is-unresolved')).toHaveCount(0);
  await reply.locator('.math-block').first().hover();
  if (process.env.SHALE_READING_IMAGE) await page.screenshot({path:process.env.SHALE_READING_IMAGE,scale:'css'});
  assert.equal(await fs.readFile(path.join(vault,file),'utf8'),original);
  await reply.locator('.md-callout').last().scrollIntoViewIfNeeded();
  const origin = reader.locator('.cm-note-embed .markdown-embed-link').first();
  await origin.click({timeout:4000});
  const landed = page.locator('[data-view-id="split"] .agent-page .math-block');
  await expect(landed).toBeVisible();
  await expect.poll(() => landed.evaluate(el => {
    const box = el.getBoundingClientRect(), log = el.closest('.agent-log').getBoundingClientRect();
    return box.top >= log.top && box.bottom <= log.bottom;
  })).toBe(true);
  assert.deepEqual(errors,[]);
  console.log('PASS read-only embeds, numbering, clipboard payloads and unchanged source');
} catch (error) {
  if (app) {
    const page = await app.firstWindow();
    if (process.env.SHALE_READING_IMAGE) await page.screenshot({path:process.env.SHALE_READING_IMAGE,scale:'css'});
    console.log(await page.locator('.agent-message.assistant button').evaluateAll(nodes=>nodes.map(n=>[n.title,n.parentElement.parentElement.className,n.parentElement.parentElement.parentElement.className])));
  }
  throw error;
} finally {
  await app?.close();
  await fs.rm(root,{recursive:true,force:true});
}
