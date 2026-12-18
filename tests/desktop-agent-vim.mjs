import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron as electron, expect } from '@playwright/test';
import { readClipboardText, restoreClipboard, saveClipboard, writeClipboardText } from './support/electron-clipboard.mjs';

const base = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(base, {recursive:true});
const root = await fs.mkdtemp(path.join(base, 'agent-vim-'));
const vault = path.join(root,'vault'), profile = path.join(root,'profile'), data = path.join(profile,'server-data');
const chat = '学习.md', note = '笔记.md';
const message = (role, text) => '**' + (role === 'u' ? '我' : '助手') + '** ^msg-' + role + '-' +
  crypto.randomUUID().replaceAll('-','') + '\n\n' + text;
const reading = 'Inbox/阅读.md';
const body = ['alpha beta','gamma delta','find target', ...Array.from({length:115}, (_, i) => 'row ' + i)].join('\n');
const original = ['---\nshale-page: agent\nagent-format: 2\nagent-id: ' + crypto.randomUUID() + '\n---',
  message('u','第一问'),message('a','第一答 $x$\n第二行'),
  message('u','下一问'), message('a','表前\n\n| A | B |\n| --- | --- |\n| X | Y |\n\n```svg\n<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/></svg>\n```\n\n表后'), message('u','再问'),message('a',Array.from({length:85},(_,i)=>'回答第' + (i+1) + '行').join('\n'))].join('\n\n') + '\n';
let app, page;
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.join(vault,'Inbox'));
  await fs.mkdir(data,{recursive:true});
  await fs.writeFile(path.join(profile,'desktop-config.json'), JSON.stringify({vaultPath:vault}));
  await fs.writeFile(path.join(data,'settings.json'), JSON.stringify({vault:{path:vault,newFileLocation:'folder',newFileFolder:'Inbox'},ui:{vimEnabled:true,vimInputMethod:false}}));
  await fs.writeFile(path.join(data,'uistate.json'), JSON.stringify({tabs:[chat,note,reading].map(path=>({path})),activePath:chat,leftOpen:false,rightOpen:false}));
  await fs.writeFile(path.join(vault,chat),original);
  await fs.writeFile(path.join(vault,reading),body);
  await fs.writeFile(path.join(vault,note),'笔记原文');
  app = await electron.launch({executablePath:path.resolve(process.argv[2]),args:[...process.argv.slice(3),'--user-data-dir='+profile,'--use-mock-keychain',
    ...(process.platform==='darwin'?['--shale-test-background']:[])],env:{...process.env,HOME:root,USERPROFILE:root}});
  await saveClipboard(app);
  page = await app.firstWindow();
  const errors = [];
  page.on('pageerror',error=>console.log(error.stack));
  page.on('pageerror', error=>errors.push(String(error)));
  await page.setViewportSize({width:1080,height:780});
  const log = page.locator('.agent-log'), draft = page.locator('.agent-draft .cm-content');
  const press = async (...keys)=>{for (const key of keys) await page.keyboard.press(key);};
  // The Windows text clipboard serializes LF as CRLF.
  const clipboard = text => expect.poll(()=>readClipboardText(app)).toBe(process.platform === 'win32' ? text.replaceAll('\n','\r\n') : text);
  const top = ()=>log.evaluate(el=>el.scrollTop);
  await expect(log.locator('.agent-md')).toHaveCount(6,{timeout:60000});
  await expect(log).toBeFocused();
  if (['darwin','win32'].includes(process.platform)) await app.evaluate(({BrowserWindow}) => {
    BrowserWindow.getAllWindows()[0].webContents.ipc.on('ime:vim-command', (_event, value) => { globalThis.vimCommand = value; });
  });
  const mode = async value => {
    if (['darwin','win32'].includes(process.platform)) await expect.poll(()=>app.evaluate(()=>globalThis.vimCommand)).toBe(value);
  };
  const left = page.getByLabel('折叠/展开左侧边栏'), right = page.getByLabel('折叠/展开右侧边栏');
  const geometry = () => page.locator('.agent-page,.agent-log,.agent-draft').evaluateAll(nodes => nodes.map(node => {
    const {x,y,width,height} = node.getBoundingClientRect(); return [x,y,width,height];
  }));
  const initial = await geometry();
  for (const button of [left,right,left,right]) {
    await button.click();
    await page.waitForTimeout(380);
    assert.deepEqual(await geometry(), initial);
  }
  await log.focus();
  await draft.click();
  await mode(false);
  await log.focus();
  await mode(true);
  await expect.poll(top).toBeGreaterThan(100);
  await press('g','g');
  await expect.poll(top).toBe(0);
  await press('y','y'); await clipboard('第一问\n');
  await press('j','y','y'); await clipboard('第一答 $x$\n');
  await press('k','V','j');
  await expect(log).toHaveAttribute('data-vim-mode','visual');
  if (process.env.SHALE_VIM_IMAGE) await page.screenshot({path:process.env.SHALE_VIM_IMAGE,scale:'css'});
  await press('y'); await clipboard('第一问\n\n第一答 $x$\n');
  await expect(log.locator('.cm-table .cm-content')).toHaveCount(4);
  await press('g','g','6','j','y','y'); await clipboard('A\n');
  await press('$','0','^','d','d'); await clipboard('A\n');
  await press('l','j','y','y'); await clipboard('Y\n');
  await press('k','h','j','y','y'); await clipboard('X\n');
  await press('j','j','j','y','y'); await clipboard('表后\n');
  await press('k','k','k','y','y'); await clipboard('X\n');
  await press('g','g');
  await press('Control+d');
  const half = await top(), height = await log.evaluate(el=>el.clientHeight);
  assert.ok(Math.abs(half - height / 2) < 2, JSON.stringify({half,height}));
  await press('Control+f'); assert.ok(await top() > height);
  // Odd viewport heights can round both half-page writes up by half a pixel.
  await press('Control+b','Control+u'); await expect.poll(top).toBeLessThanOrEqual(1);
  await press('G','y','y'); await clipboard('回答第85行\n');
  await writeClipboardText(app,'unchanged');
  await press('d','d'); await clipboard('回答第85行\n');
  await press('g','g','V','j','d'); await clipboard('第一问\n\n第一答 $x$\n');
  await press('2','G','D'); await clipboard('第一答 $x$');
  await press('i','p','u','Escape');
  await expect(log.locator('[contenteditable=true]')).toHaveCount(0);
  await draft.click();
  await page.keyboard.type('jkivyp');
  await expect(draft).toHaveText('jkivyp');
  await expect(draft).toBeFocused();
  await expect(page.locator('.agent-draft [data-vim-mode]')).toHaveCount(0);
  await log.click({position:{x:8,y:40}});
  await press('g','g','j','v','l');
  await expect.poll(()=>page.evaluate(()=>getSelection()?.toString())).toBe('第一');
  await press('y'); await clipboard('第一');
  await writeClipboardText(app,'outside');
  const tab = name=>page.locator('[data-tab-path="'+name+'"]').first();
  await tab(note).click();
  const editor = page.locator('[data-document-id="'+note+'"] .cm-content').first();
  await expect(editor).toBeFocused();
  await press('i'); await mode(false);
  await press('Escape'); await mode(true);
  await press('p');
  await expect(editor).toHaveText('笔第一记原文');
  await tab(reading).click();
  const read = page.locator('[data-document-id="'+reading+'"] .cm-content').first();
  await expect(read).toBeFocused();
  await page.getByRole('button',{name:/— 切换视图/}).click();
  await page.getByRole('menuitemcheckbox',{name:'阅读视图',exact:true}).click();
  await expect(read).toBeFocused();
  await expect(read).not.toHaveAttribute('contenteditable','true');
  await mode(true);
  await press('g','g','d','d'); await clipboard('alpha beta\n');
  await press('d','w'); await clipboard('alpha ');
  await press('w','c','i','w'); await clipboard('beta');
  await press('0','x'); await clipboard('a');
  await press('2','d','d'); await clipboard('alpha beta\ngamma delta\n');
  await press('v','l','l','d'); await clipboard('alp');
  await press('g','g','Control+v','j','l');
  assert.deepEqual(await page.evaluate(()=>[...CSS.highlights.get('reader-block')].map(r=>r.toString())),['al','ga']);
  await press('d'); await clipboard('al\nga');
  await press('g','g','w','c','c'); await clipboard('alpha beta\n');
  await press('g','g','f','b','D'); await clipboard('beta');
  await press('g','g','v','l','ControlOrMeta+x'); await clipboard('al');
  await press('i','a','o','p','P','u','Control+r','Escape');
  await press('/');
  await expect(page.locator('.reader-search input')).toBeFocused();
  await page.keyboard.type('target');
  await press('Enter','D'); await clipboard('target');
  const scroll = () => read.evaluate(el=>el.closest('.cm-scroller').scrollTop);
  await press('g','g','Control+f');
  await expect.poll(scroll).toBeGreaterThan(100);
  await press('Control+b'); await expect.poll(scroll).toBeLessThan(5);
  await press('PageDown'); await expect.poll(scroll).toBeGreaterThan(100);
  await press('PageUp'); await expect.poll(scroll).toBeLessThan(5);
  await press('Control+e'); await expect.poll(scroll).toBeGreaterThan(5);
  await press('Control+y'); await expect.poll(scroll).toBeLessThan(5);
  await press('G','d','d'); await clipboard('row 114\n');
  await left.click();
  const locate = page.getByTitle('定位当前文件',{exact:true});
  const row = page.locator('.tree-row[data-path="'+reading+'"]');
  for (let i = 0; i < 2; i++) {
    await locate.click();
    await expect(row).toHaveClass(/reveal-flash/);
    await page.locator('.tree-row[data-path="Inbox"]').click();
    await expect(row).toBeHidden();
  }
  await left.click();
  assert.equal(await fs.readFile(path.join(vault,reading),'utf8'),body);
  await tab(chat).click();
  await expect(log).toBeFocused();
  await expect(draft).toHaveText('jkivyp');
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('settings-changed',{detail:{ui:{vimEnabled:false}}})));
  await expect(log).not.toHaveAttribute('data-vim-mode');
  assert.equal(await fs.readFile(path.join(vault,chat),'utf8'),original);
  await page.keyboard.press('ControlOrMeta+n');
  await expect(page.locator('[data-document-id="Inbox/Untitled.md"]')).toBeVisible();
  await expect(left).toHaveAttribute('aria-expanded','false');
  await expect(right).toHaveAttribute('aria-expanded','false');
  await page.evaluate(file => window.app.workspace.getLeaf('split').openFile(window.app.vault.getAbstractFileByPath(file)), reading);
  const split = page.locator('.split-pane [data-document-id="'+reading+'"] .cm-content').first();
  await split.click();
  await left.click();
  await locate.click();
  await expect(row).toHaveClass(/reveal-flash/);
  assert.deepEqual(errors,[]);
  console.log('PASS reading and agent Vim, paging, search, block and cross-message copies, plain draft, unchanged files and repeated split reveal');
} catch (error) {
  if (page) console.log(await page.evaluate(()=>[document.activeElement?.className,document.querySelector('.agent-log')?.dataset.vimMode]));
  throw error;
} finally {
  await restoreClipboard(app);
  await app?.close();
  await fs.rm(root,{recursive:true,force:true});
}
