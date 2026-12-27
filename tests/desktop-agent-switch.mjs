import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
import { draftEditor } from './agent-draft.mjs';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-switch-'));
const vault = path.join(root,'vault'), profile = path.join(root,'profile');
const layout = path.join(profile,'server-data','uistate.json');
const names = ['化学平衡','反应级数','缓冲溶液'];
const ids = names.map(() => crypto.randomUUID());
const questions = ['加入催化剂，平衡会移动吗？','如何判断一级反应？','缓冲液稀释十倍，pH 会怎样变化？'];
const answers = ['不会。催化剂让正、逆反应都加快，体系会更快达到同一个平衡。','对一级反应而言，半衰期与初始浓度无关。','在常用近似下，pH 基本不变。'];
const agentFolder = '06 Agents', project = '化学/物理化学';
const folders = ['', '06 Agents 其他', agentFolder + '/' + project];
const paths = names.map((name,i) => [folders[i], name + '.md'].filter(Boolean).join('/'));
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.dirname(layout), {recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'), JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(path.dirname(layout),'settings.json'), JSON.stringify({vault:{path:vault,agentFolder}}));
  await fs.writeFile(path.join(vault,'物化笔记.md'), '# 物理化学');
  for (const [i,file] of paths.entries()) {
    await fs.mkdir(path.dirname(path.join(vault,file)), { recursive: true });
    const messages = Array.from({length:i ? 1 : 12}, () => [
      '@我{} ^msg-u-' + crypto.randomUUID().replaceAll('-',''),questions[i],
      '@助手{} ^msg-a-' + crypto.randomUUID().replaceAll('-',''),answers[i],
    ].join('\n\n'));
    await fs.writeFile(path.join(vault,file), ['---','shale-page: agent','agent-format: 3','agent-id: '+ids[i],'---','',messages.join('\n\n')].join('\n'));
  }
  const initial = [paths[0],'物化笔记.md',paths[2],paths[1]];
  await fs.writeFile(layout,JSON.stringify({tabs:initial.map(path=>({path})),activePath:paths[0],markdownTabOrder:paths,leftOpen:false,rightOpen:false}));
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:['--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[]), ...process.argv.slice(3)],env:{...process.env, HOME:root,USERPROFILE:root}});
  const page = await app.firstWindow();
  const errors=[];
  page.on('pageerror',err=>errors.push(String(err)));
  await page.setViewportSize({width:1050,height:720});
  const chat = i=>page.locator('[data-agent-page="'+ids[i]+'"]');
  const dots = page.locator('.agent-tab-nav button[aria-current]');
  const labels = ()=>dots.evaluateAll(items=>items.map(b=>b.getAttribute('aria-label')));
  const tabs = ()=>page.locator('[data-tab-path]').evaluateAll(items=>items.map(t=>t.dataset.tabPath));
  await expect(dots).toHaveCount(3,{timeout:60000});
  assert.deepEqual(await labels(),names);
  await expect(chat(0).locator('.agent-page-path')).toHaveText(names[0]);
  await expect(chat(0).locator('.agent-tab-nav button').last()).toHaveAttribute('aria-label','新建对话');
  const original = draftEditor(chat(0));
  const log = chat(0).locator('.agent-log');
  const checkRails = async scope => {
    const [box, left, right] = await Promise.all(['.agent-log', '.agent-tab-nav', '.agent-turn-rail']
      .map(selector => scope.locator(selector).boundingBox()));
    const center = rect => rect.y + rect.height / 2;
    assert.ok(box.height > 0 && left.height > 0 && right.height > 0);
    assert.ok(Math.abs(left.x - box.x) < 1 && Math.abs(right.x + right.width - box.x - box.width) < 1);
    for (const rail of [left, right]) assert.ok(Math.abs(center(rail) - center(box)) < 1);
    return box.height;
  };
  const initialHeight = await checkRails(chat(0));
  await original.fill('多行草稿\n'.repeat(5));
  await expect.poll(async () => (await log.boundingBox()).height).toBeLessThan(initialHeight);
  await checkRails(chat(0));
  await original.fill('这条草稿留在化学平衡');
  await log.evaluate(el=>{el.scrollTop=210});
  await expect.poll(()=>log.evaluate(el=>el.scrollTop)).toBe(210);
  if (process.env.SHALE_SWITCH_PREVIEW)
    await page.screenshot({path:process.env.SHALE_SWITCH_PREVIEW+'-aligned.png',scale:'css',animations:'disabled'});
  const mark = chat(0).locator('.agent-turn-mark').nth(5);
  await mark.hover();
  const preview = await chat(0).locator('.agent-turn-preview').boundingBox();
  assert.ok(preview.x >= (await log.boundingBox()).x && preview.x + preview.width <= (await mark.boundingBox()).x + 1);
  await dots.nth(2).hover();
  await expect(dots.first().locator('span')).toBeVisible();
  assert.ok((await dots.first().locator('span').boundingBox()).x > (await dots.first().boundingBox()).x);
  await dots.nth(2).click();
  await expect(chat(2)).toBeVisible();
  await expect(chat(2).locator('.agent-page-path')).toHaveText(project + '/' + names[2]);
  const rootChanged = agentFolder => page.evaluate(folder => window.dispatchEvent(
    new CustomEvent('settings-changed', {detail:{vault:{agentFolder:folder}}})), agentFolder);
  await rootChanged(agentFolder + '/化学');
  await expect(chat(2).locator('.agent-page-path')).toHaveText('物理化学/' + names[2]);
  await rootChanged(agentFolder);
  await expect(chat(2).locator('.agent-page-path')).toHaveText(project + '/' + names[2]);
  assert.deepEqual(await tabs(),[paths[2],initial[1],paths[0],paths[1]]);
  assert.deepEqual(await labels(),names);
  await dots.nth(0).click();
  await expect(chat(0)).toBeVisible();
  assert.equal(await original.value(),'这条草稿留在化学平衡');
  assert.equal(await log.evaluate(el=>el.scrollTop),210);
  const before = await tabs();
  const a = await dots.last().boundingBox(), b = await dots.first().boundingBox();
  await page.mouse.move(a.x+14,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(b.x+14,b.y+b.height/2,{steps:10});
  await page.mouse.up();
  const sorted = [names[2],names[0],names[1]];
  await expect.poll(labels).toEqual(sorted);
  assert.deepEqual(await tabs(),before);
  await expect(chat(0)).toBeVisible();
  await expect.poll(async()=>JSON.parse(await fs.readFile(layout,'utf8')).markdownTabOrder[0]).toBe(paths[2]);
  await page.reload();
  await expect.poll(labels,{timeout:20000}).toEqual(sorted);
  await page.evaluate(()=>window.app.workspace.getLeaf('split').openFile(window.app.vault.getAbstractFileByPath('物化笔记.md')));
  const note=page.locator('.split-pane [data-document-id="物化笔记.md"]');
  await expect(note).toBeVisible();
  await dots.first().click();
  await expect(chat(2)).toBeVisible();
  await expect(note).toBeVisible();
  await page.mouse.move(10,10);
  await checkRails(chat(2));
  if (process.env.SHALE_SWITCH_PREVIEW) {
    await page.screenshot({path:process.env.SHALE_SWITCH_PREVIEW+'-dots.png',scale:'css'});
    await dots.nth(1).hover();
    await page.screenshot({path:process.env.SHALE_SWITCH_PREVIEW+'-titles.png',scale:'css'});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('settings-changed',{detail:{ui:{theme:'shale-dark'}}})));
    await expect(page.locator('body')).toHaveClass(/theme-dark/);
    await page.screenshot({path:process.env.SHALE_SWITCH_PREVIEW+'-dark.png',scale:'css',animations:'disabled'});
  }
  await dots.last().click();
  await expect(chat(1).locator('.agent-page-path')).toHaveText(folders[1] + '/' + names[1]);
  await dots.first().click();
  await expect(chat(2)).toBeVisible();
  await draftEditor(chat(2)).fill('保留原来的草稿');
  const main = page.locator('[data-view-id="main"]');
  const create = main.locator('.agent-tab-new');
  const vaultKey = createHash('sha256').update(process.platform === 'win32' ? vault.toLowerCase() : vault).digest('base64url');
  await page.evaluate(key => window.shaleDesktop.agent.access(key, { defaultEffort: 'high' }), vaultKey);
  const checkNew = async (dir, title) => {
    await create.click();
    const next = main.locator('.agent-page:has(.agent-tab-new)');
    await expect(next.locator('.agent-empty')).toBeVisible();
    await expect(next.locator('.agent-page-path')).toHaveText(title);
    await expect(note).toBeVisible();
    const file = [dir,title.split('/').at(-1)+'.md'].filter(Boolean).join('/');
    const id = await next.getAttribute('data-agent-page');
    assert.ok(id && !ids.includes(id));
    const content = await fs.readFile(path.join(vault,file),'utf8');
    assert.ok(content.includes('shale-page: agent') && content.includes('agent-id: '+id));
    assert.match(content, /^agent-default-effort: high$/m);
    assert.doesNotMatch(content,/msg-u-|保留原来的草稿/);
    const sidebar = page.getByLabel('折叠/展开左侧边栏');
    await expect(sidebar).toHaveAttribute('aria-expanded','false');
  };
  await checkNew(folders[2],project + '/学习对话');
  await expect(dots).toHaveCount(4);
  await page.mouse.move(10,10);
  if (process.env.SHALE_SWITCH_PREVIEW) {
    await page.screenshot({path:process.env.SHALE_SWITCH_PREVIEW+'-new.png',scale:'css',animations:'disabled'});
  }
  await checkNew(folders[2],project + '/学习对话 1');
  await dots.first().click();
  await expect(chat(2)).toBeVisible();
  assert.equal(await draftEditor(chat(2)).value(),'保留原来的草稿');
  await dots.nth(1).click();
  await expect(chat(0)).toBeVisible();
  await checkNew('', '学习对话');
  await expect(dots).toHaveCount(6);
  await dots.first().click();
  await expect(chat(2)).toBeVisible();
  const ask = async (content, phrase, pane, source, destination) => {
    const order = await tabs();
    await page.mouse.move(10,10);
    await content.click();
    const point = await content.evaluate((el, phrase) => {
      const view = el.cmTile.root.view;
      const start = view.state.doc.toString().indexOf(phrase);
      if (start < 0) throw Error('Missing selection');
      view.focus();
      view.dispatch({selection:{anchor:start,head:start+phrase.length}});
      const pos = view.coordsAtPos(start+1);
      return [pos.left, (pos.top+pos.bottom)/2];
    },phrase);
    // Leave the expanded conversation list before right-clicking the text beneath it.
    await expect.poll(() => content.evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),point)).toBe(true);
    await page.mouse.click(...point,{button:'right'});
    const menu = page.getByRole('menuitem',{name:'问 Agent',exact:true});
    await expect(menu).toBeVisible();
    if (process.env.SHALE_SWITCH_PREVIEW)
      await page.screenshot({path:process.env.SHALE_SWITCH_PREVIEW+'-ask-'+pane+'.png',scale:'css',animations:'disabled'});
    await menu.click();
    const next = page.locator('.'+pane+'-pane .agent-page');
    await expect(next.locator('.agent-empty')).toBeVisible();
    await expect(next.locator('.agent-chip.fixed')).toHaveCount(1);
    await expect(next).toHaveAttribute('data-agent-path',destination);
    await expect(draftEditor(next).input).toBeFocused();
    await next.locator('.agent-chip.fixed button').first().click();
    await expect(next.locator('.agent-raw')).toHaveText(phrase);
    assert.ok(!(await fs.readFile(path.join(vault,destination),'utf8')).includes(phrase));
    const moved = await tabs();
    assert.equal(moved.length,order.length+1);
    assert.equal(moved[order.indexOf(source)],destination);
    assert.ok(moved.includes(source));
  };
  const created = folders[2] + '/学习对话 2.md';
  await ask(chat(2).locator('.agent-message.assistant .agent-md .cm-content').first(),'常用近似','main',paths[2],created);
  await expect(note).toBeVisible();
  await ask(note.locator('.cm-content').first(),'物理化学','split','物化笔记.md',agentFolder+'/学习对话.md');
  await expect(main.locator('.agent-page')).toHaveAttribute('data-agent-path',created);
  console.log('PASS Ask Agent swaps answer and note tabs in place, leaves counterpart visible, opens with exact pin and empty draft');
  const activeChat = main.locator('.agent-page');
  const commandInput = draftEditor(activeChat);
  await commandInput.fill('/compact');
  await commandInput.press('Enter');
  await expect(activeChat.getByText('下一轮发送前压缩历史')).toBeVisible();
  await commandInput.fill('/rename 新标题');
  await activeChat.locator('.agent-send').click();
  const renamed = folders[2] + '/新标题.md';
  await expect(activeChat).toHaveAttribute('data-agent-path',renamed);
  const sourceText = await fs.readFile(path.join(vault,renamed),'utf8');
  const beforeDive = await tabs();
  await commandInput.fill('/dive');
  await commandInput.press('Enter');
  await expect(activeChat).not.toHaveAttribute('data-agent-path',renamed);
  await expect(activeChat.locator('.agent-chip.fixed')).toHaveCount(1);
  await activeChat.locator('.agent-chip.fixed button').first().click();
  assert.equal((await activeChat.locator('.agent-raw').textContent()).trim(), sourceText.trim());
  assert.equal((await tabs())[beforeDive.indexOf(renamed)], await activeChat.getAttribute('data-agent-path'));
  await expect(page.locator('.split-pane .agent-page')).toBeVisible();
  const divePath = await activeChat.getAttribute('data-agent-path');
  await main.locator('.pane-close').click();
  await expect(activeChat).not.toHaveAttribute('data-agent-path',divePath);
  await expect.poll(tabs).toHaveLength(beforeDive.length);
  await expect(activeChat).toBeVisible();
  await expect(page.locator('.split-pane .agent-page')).toBeVisible();
  assert.equal((await tabs()).length,beforeDive.length);
  console.log('PASS compact, same-folder rename, dive with one page pin and split agent replacement');
  assert.deepEqual(errors,[]);
  console.log('PASS relative project path, outside prefix, same-folder creation, collision, retained draft and explicit Vault root');
  console.log('PASS restored tabs, independent order, single swap, retained draft and scroll, drag, reload, split');
} finally {
  if (app) await app.close().catch(()=>{});
  await fs.rm(root,{recursive:true,force:true});
}
