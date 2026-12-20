import assert from 'node:assert/strict';
import { promises as fs, constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

// Supply a source Vault and relative files explicitly. Only the temporary
// copy is opened by Shale. Keep private titles and screenshots out of CI.
const [, , exe, source, ...files] = process.argv;
assert(source && files.length, 'Usage: node tests/desktop-recent-scroll.mjs executable vault file.md ...');
const temp = process.platform === 'win32' ? path.join(os.tmpdir(), '.agents') : '/tmp/.agents';
await fs.mkdir(temp, { recursive: true });
const root = await fs.mkdtemp(path.join(temp, 'shale-recent-scroll-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
let app;
try {
  await fs.cp(path.resolve(source), vault, { recursive: true, mode: constants.COPYFILE_FICLONE,
    filter: async p => p === path.resolve(source) || (!path.basename(p).startsWith('.') && !(await fs.lstat(p)).isSymbolicLink()) });
  await fs.mkdir(path.join(profile, 'server-data'), { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  await fs.writeFile(path.join(profile, 'server-data', 'settings.json'), JSON.stringify({
    vault: { path: vault, agentFolder: '06 Agents' },
    ui: { theme: 'shale-dark', fontTextSize: 18, defaultView: 'live', vimEnabled:true, lineNumbers:'relative', fileLineWidth:700 },
  }));
  await fs.writeFile(path.join(profile, 'server-data', 'uistate.json'), JSON.stringify({
    tabs: [{ path: files[0] }], activePath: files[0], leftOpen: false, rightOpen: false,
  }));
  app = await electron.launch({ executablePath: path.resolve(exe),
    args: ['--user-data-dir=' + profile, '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])],
    env: { ...process.env, HOME: root, USERPROFILE: root },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.waitForFunction(file => window.app?.vault?.getAbstractFileByPath(file), files[0], { timeout: 60000 });
  const shots = process.env.SHALE_SCROLL_SHOTS;
  for (const [index, rel] of files.entries()) {
    const original = await fs.readFile(path.join(vault,rel),'utf8');
    const agent = /^shale-page: agent/m.test(original);
    await page.evaluate(file => window.app.workspace.getLeaf(false).openFile(window.app.vault.getAbstractFileByPath(file)), rel);
    const selector = await page.evaluate(([agent, file]) => agent
      ? '[data-agent-path="'+CSS.escape(file)+'"] .agent-log'
      : '[data-document-id="'+CSS.escape(file)+'"] > .cm-editor > .cm-scroller', [agent,rel]);
    const scroll = page.locator(selector).first();
    await expect(scroll).toBeVisible({timeout:30000});
    const state = () => scroll.evaluate(el => [el.scrollTop, el.scrollHeight-el.clientHeight]);
    await expect.poll(async () => (await state())[1],{timeout:30000}).toBeGreaterThan(600);
    await page.waitForTimeout(900);
    const box = await scroll.boundingBox();
    await page.mouse.move(box.x + box.width * 0.12, box.y + box.height * 0.45);
    console.log(index, agent ? 'agent' : 'draft', await state());
    const jumps = [];
    let samples = 0, tracked = 0;
    for (const start of [0,0.5,1]) {
      await scroll.evaluate((el,ratio) => { el.scrollTop = (el.scrollHeight-el.clientHeight)*ratio; },start);
      await page.waitForTimeout(450);
      for (const direction of start === 1 ? [-1,1] : [1,-1]) {
        // Track visible text, not only scrollTop. Layout corrections can move
        // scrollTop while a line stays perfectly still.
        await scroll.evaluate(el => {
          window.measure = () => {
            const box = el.getBoundingClientRect();
            return Array.from(el.querySelectorAll('.cm-line, .cm-mermaid, .cm-note-embed, .math-block'))
              .map(node => [node,node.getBoundingClientRect()])
              .filter(([,r]) => r.height && r.bottom > box.top && r.top < box.bottom)
              .map(([node,r]) => [node,r.top,node.textContent]);
          };
          window.lines = window.measure();
        });
        let moved = 0;
        const distance = Math.min(4800, (await state())[1]*0.42);
        for(let i=0;i<Math.ceil(distance/160);i++) {
          await page.mouse.wheel(0, direction*160);
          await page.waitForTimeout(36);
          const step = await scroll.evaluate(el=>{
            const delta = [];
            for (const [node,top,text] of window.lines) {
              if (el.contains(node) && node.textContent === text) delta.push(top-node.getBoundingClientRect().top);
            }
            window.lines = window.measure();
            return [delta.sort((a,b)=>a-b)[Math.floor(delta.length/2)],el.scrollTop,el.scrollHeight-el.clientHeight];
          });
          samples++;
          if (step[0] != null) tracked++;
          if(step[0] != null && (direction*step[0]<-12 || direction*step[0]>340)) jumps.push([start,direction,i,...step]);
          if(direction*step[0] > 10) moved++;
          if(direction>0 ? step[1]>=step[2]-1 : step[1]<=1) break;
        }
        await page.waitForTimeout(150);
        const before = await state();
        await page.waitForTimeout(420);
        const drift = await scroll.evaluate(el=>{
          const lines = window.lines.filter(([n,,text])=>el.contains(n)&&n.textContent===text);
          return lines.map(([n,y])=>Math.abs(n.getBoundingClientRect().top-y)).sort((a,b)=>a-b)[Math.floor(lines.length/2)];
        });
        if(drift>3) jumps.push(['idle',start,direction,drift,before,await state()]);
        if(!moved) jumps.push(['no movement',start,direction,await state()]);
        if(shots && direction<0) await page.screenshot({path:path.join(shots,index+'-'+start+'.png'),scale:'css'});
      }
    }
    assert.equal(await fs.readFile(path.join(vault,rel),'utf8'),original);
    console.log('scroll anomalies', index, JSON.stringify(jumps.slice(0,12)), jumps.length, { samples, tracked });
    if(jumps.length) errors.push('scroll '+index);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS bidirectional reading in copied notes and conversations');
} finally {
  await app?.close();
  await fs.rm(root, { recursive: true, force: true });
}
