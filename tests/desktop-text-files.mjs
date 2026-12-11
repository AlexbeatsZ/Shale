import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';
const [executablePath] = process.argv.slice(2);
const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
const scratch = await fs.mkdtemp(path.join(base, 'shale-text-files-'));
const vault = path.join(scratch, 'vault'), profile = path.join(scratch, 'profile');
await fs.mkdir(vault); await fs.mkdir(profile);
await fs.mkdir(path.join(vault, '.shale'));
await fs.writeFile(path.join(vault, '.shale', 'git.jsonc'), JSON.stringify({
  enabled: true, autoSync: false, autoCommitOnSave: false, branch: 'main',
}));
execFileSync('git', ['init', '--quiet', '--initial-branch=main'], { cwd: vault });
const sources = {
  'sample.py': '# Python source\nvalue = "..."\nprint(value)\n',
  'sample.txt': '# literal heading\n\n**literal bold** ...  1.25\n',
  'sample.custom': '\ufeffliteral\r\nunknown extension\r\n',
  'sample.html': '<!doctype html><html><body><button onclick="this.textContent=String(Number(this.textContent)+1)">0</button></body></html>',
  'Move.md': 'Move me', 'Keep.md': 'Keep me',
};
for (const [name, text] of Object.entries(sources)) await fs.writeFile(path.join(vault, name), text);
await fs.mkdir(path.join(vault, 'Target')); await fs.mkdir(path.join(vault, 'Target', 'Nested'));
await fs.writeFile(path.join(vault, 'Target', 'Child.md'), 'child');
await fs.writeFile(path.join(vault, 'Target', 'Nested', 'Deep.md'), 'deep');
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const checks = [], failures = []; let app;
const check = async (name, work) => { try { const result = await work(); checks.push({name,result}); console.log('PASS', name, JSON.stringify(result)); } catch (e) { failures.push({name,error:String(e)}); console.error('FAIL', name, String(e)); } };
try {
  app = await electron.launch({executablePath,args:[`--user-data-dir=${profile}`,'--use-mock-keychain',...(process.platform==='darwin'?['--shale-test-background']:[])],cwd:scratch,env,timeout:120000});
  const page = await app.firstWindow(); await page.setViewportSize({width:1300,height:900});
  await expect(page.locator('.workspace-launcher')).toBeVisible({timeout:60000});
  await page.evaluate(async () => { const id=await(await fetch('/api/vault-identity')).json(); const r=await fetch('/api/settings/',{method:'PUT',headers:{'Content-Type':'application/json','X-Vault-Identity':id.vault},body:JSON.stringify({ui:{vimEnabled:false,vimInputMethod:false}})});window.dispatchEvent(new CustomEvent('settings-changed',{detail:await r.json()})); });
  if (!await page.locator('.dock-left').evaluate(e=>e.classList.contains('is-open'))) await page.getByRole('button',{name:'折叠/展开左侧边栏',exact:true}).click();
  if (await page.locator('.dock-right').evaluate(e=>e.classList.contains('is-open'))) await page.getByRole('button',{name:'折叠/展开右侧边栏',exact:true}).click();
  const row = name => page.locator(`.tree-row[data-path="${name}"]`);
  const content = name => page.locator(`.workspace .main-pane [data-document-id="${name}"] .cm-content`).first();
  for (const name of ['sample.py','sample.txt','sample.custom','sample.html']) await check('Literal edit/save/undo: '+name,async()=>{
    await row(name).click(); await expect(content(name)).toBeVisible({timeout:5000});
    await expect.poll(()=>content(name).evaluate(e=>e.cmTile.root.view.state.doc.toString())).toBe(sources[name].replace(/\r\n/g,'\n').replace(/^\ufeff/,''));
    const literal='\n# **literal** ...  1.25';
    await content(name).focus(); await page.keyboard.press(process.platform==='darwin'?'Meta+End':'Control+End'); await page.keyboard.insertText(literal);
    await page.keyboard.press(process.platform==='darwin'?'Meta+s':'Control+s');
    await expect.poll(()=>fs.readFile(path.join(vault,name),'utf8')).toContain('# **literal** ...  1.25');
    if(name==='sample.py'||name==='sample.html') await expect.poll(()=>content(name).locator('span').count()).toBeGreaterThan(1);
    await page.keyboard.press(process.platform==='darwin'?'Meta+z':'Control+z');
    await expect.poll(()=>content(name).evaluate(e=>e.cmTile.root.view.state.doc.toString())).toBe(sources[name].replace(/\r\n/g,'\n').replace(/^\ufeff/,''));
    if(name==='sample.html') {
      await page.getByRole('button',{name:'折叠/展开左侧边栏',exact:true}).click();
      await page.getByRole('button',{name:/— 切换视图/}).click(); await page.getByRole('menuitemcheckbox',{name:'阅读视图',exact:true}).click();
      const button=page.frameLocator('.html-file-view iframe').getByRole('button'); await expect(button).toHaveText('0'); await button.click(); await expect(button).toHaveText('1');
      await page.getByRole('button',{name:/— 切换视图/}).click(); await page.getByRole('menuitemcheckbox',{name:'源码模式',exact:true}).click(); await expect(content(name)).toBeVisible();
      await page.getByRole('button',{name:'折叠/展开左侧边栏',exact:true}).click();
    }
    return {literal:true,highlight:name.endsWith('.py')||name.endsWith('.html'),preview:name.endsWith('.html')};
  });
  await check('Real mouse hover expands a collapsed destination',async()=>{
    await expect.poll(()=>page.locator('.dock-left').evaluate(e=>e.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0);
    const from=await row('Move.md').boundingBox(),to=await row('Target').boundingBox();
    await page.mouse.move(from.x+50,from.y+from.height/2); await page.mouse.down(); await page.mouse.move(from.x+60,from.y+from.height/2,{steps:5});
    await page.mouse.move(to.x+60,to.y+to.height/2,{steps:15}); await page.mouse.move(to.x+61,to.y+to.height/2);
    await expect(row('Target')).toHaveClass(/drop-target/);
    await expect(row('Target/Child.md')).toBeVisible({timeout:2500});
    await page.mouse.up(); await expect.poll(()=>fs.access(path.join(vault,'Target','Move.md')).then(()=>true,()=>false)).toBe(true);
    return {expanded:true,moved:true};
  });
  await page.mouse.up();
  await check('Expanded-folder indentation drops into that folder',async()=>{
    if (!await row('Target/Child.md').isVisible()) await row('Target').click();
    const from=await row('Keep.md').boundingBox(),child=await row('Target/Child.md').boundingBox(),folder=await row('Target').boundingBox();
    await page.mouse.move(from.x+55,from.y+from.height/2); await page.mouse.down(); await page.mouse.move(from.x+70,from.y+from.height/2,{steps:5});
    await page.mouse.move(folder.x+5,child.y+child.height/2,{steps:20}); await page.mouse.move(folder.x+6,child.y+child.height/2);
    await page.mouse.up(); await expect.poll(()=>fs.access(path.join(vault,'Target','Keep.md')).then(()=>true,()=>false)).toBe(true);
    assert.equal(await page.locator('.drop-target').count(),0); return {indentTarget:'Target',cleaned:true};
  });
  await check('Sync activity shares size and choreography',async()=>{
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('file-sync-status',{detail:{enabled:true,phase:'idle',lastSuccess:new Date().toISOString()}})));
    const native=page.locator('.native-sync-button'),git=page.locator('button[title="Git 同步"]');
    await expect(native.locator('.sync-activity')).toHaveCount(1);await expect(git.locator('.sync-activity')).toHaveCount(1);
    const a=await native.locator('svg').boundingBox(),b=await git.locator('svg').boundingBox();assert.equal(a.width,16);assert.equal(b.width,16);
    await page.route('**/api/git/sync',async route=>{await new Promise(r=>setTimeout(r,650));await route.fulfill({json:{ok:true,log:[]}})});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('file-sync-status',{detail:{enabled:true,phase:'syncing'}})));
    await git.click();await expect(page.locator('.status-bar .sync-activity m3e-loading-indicator')).toHaveCount(2);
    return {size:16,sharedAnimation:true};
  });
  if(process.env.SHALE_TEXT_OUTPUT){await fs.mkdir(process.env.SHALE_TEXT_OUTPUT,{recursive:true});await page.screenshot({path:path.join(process.env.SHALE_TEXT_OUTPUT,'text-files.png')});await fs.writeFile(path.join(process.env.SHALE_TEXT_OUTPUT,'checks.json'),JSON.stringify({checks,failures},null,2));}
} finally {if(app){await app.evaluate(({app})=>app.exit(0)).catch(()=>{});await app.close().catch(()=>{});}await fs.rm(scratch,{recursive:true,force:true});}
if(failures.length)throw new Error(JSON.stringify(failures));
