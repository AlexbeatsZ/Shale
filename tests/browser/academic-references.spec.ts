import { test, expect } from './test';
import { resolve } from 'node:path';
const core = '/@fs/' + resolve('packages/markdown-core/dist/index.js');
const image='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="80" height="40"%3E%3Crect width="80" height="40" fill="green"/%3E%3C/svg%3E';
test.beforeEach(async ({page})=>{await page.goto('/__render-test');await page.waitForFunction(()=>!!window.renderHarness);});

test('renders approved Callout order, English captions and stable references through reordering and reopening',async({page})=>{
  const source='# Empty\n\n# Chapter\n\n> [!proof] Real title\n> body\n>\n> ^proof-energy-balance\n\n'
    +`![~](${image}) ^fig-energy-balance\n\n[|~]\n| A |\n|---|\n| B |\n\n^table-energy-balance\n\nend`;
  await page.evaluate(source=>{window.renderHarness.notes({'target.md':source});window.renderHarness.reset(source);},source);
  await expect(page.locator('[data-slot="1"] .cm-callout-type')).toHaveText('Proof 2-1');
  await expect(page.locator('[data-slot="1"] .cm-image-caption')).toHaveText('Fig. 2-1 energy-balance');
  await expect(page.locator('[data-slot="1"] caption')).toHaveText('Table 2-1 energy-balance');
  await page.evaluate(()=>window.renderHarness.reset('[[^proof-energy-balance]] / [[^fig-energy-balance]] / [[^table-energy-balance]]\n\n[[^fig-energy-balance|]] / [[^proof-energy-balance|~]]\n\nend'));
  const links=page.locator('[data-slot="1"] .cm-wikilink');
  await expect(links).toHaveText(['target/Proof 2-1','target/Fig. 2-1','target/Table 2-1','energy-balance','energy-balance']);
  await page.evaluate(()=>window.renderHarness.save(0));
  const raw=await page.evaluate(()=>window.renderHarness.source(0));
  await page.evaluate(raw=>window.renderHarness.reset(raw),raw);
  await expect(page.locator('[data-slot="1"] .cm-wikilink')).toHaveText(['target/Proof 2-1','target/Fig. 2-1','target/Table 2-1','energy-balance','energy-balance']);
});

test('range command keeps the exact selected word, hides markers and supports undo/save/reopen',async({page})=>{
  const source='Before **important words** after\n\nend',from=source.indexOf('important'),to=from+9;
  await page.evaluate(source=>window.renderHarness.reset(source),source);
  await expect(page.locator('[data-slot="0"] .cm-content')).toContainText('end');
  const result=await page.evaluate(async({from,to,core})=>{
    const copied:string[]=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value:string)=>{copied.push(value);}}});
    window.renderHarness.cursor(0,from,to);window.renderHarness.focus(0);
    const path='/src/lib/contentReferenceCommands.ts';const {contentReferenceCommands}=await import(path);
    await contentReferenceCommands.find((command:{id:string})=>command.id==='content-reference:range').run();
    const {contentTargets,analyzeMarkdown}=await import(core);
    const raw=window.renderHarness.source(0), target=contentTargets(analyzeMarkdown(raw)).targets[0];
    return {raw,selected:raw.slice(target.from,target.to),copied};
  },{from,to,core});
  expect(result.selected).toBe('important');expect(result.copied[0]).toMatch(/^\[\[\^range-/);
  await page.evaluate(()=>window.renderHarness.cursor(0,window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="1"] .cm-content')).not.toContainText('%%');
  await page.evaluate(()=>window.renderHarness.save(0));
  expect(await page.evaluate(()=>window.renderHarness.writes.at(-1))).toBe(result.raw);
  await page.evaluate(()=>window.renderHarness.undo(0));expect(await page.evaluate(()=>window.renderHarness.source(0))).toBe(source);
  await page.evaluate(raw=>window.renderHarness.reset(raw),result.raw);
  await expect(page.locator('[data-slot="1"] .cm-content')).toContainText('important');
  await expect(page.locator('[data-slot="1"] .cm-content')).not.toContainText('range-');
});

for(const file of ['', 'target.md','~'])test(`search ${file||'global'} caret scope preserves the requested file and inserts the stable identity`,async({page})=>{
  await page.route('**/api/content-targets?**',route=>{
    const path=new URL(route.request().url()).searchParams.get('path');
    expect(path).toBe(file==='~'?'a.md':file||null);
    return route.fulfill({json:{targets:[{id:'proof-energy',kind:'callout',label:'Proof 2-1',path:path||'target.md'}]}});
  });
  await page.route('**/api/resolve?**',route=>route.fulfill({json:{status:'resolved',path:file==='~'?'a.md':'target.md',targetOccurrences:[{path:file==='~'?'a.md':'target.md',valid:true}]}}));
  await page.evaluate(()=>window.renderHarness.reset('end\n\n'));
  await expect(page.locator('[data-slot="0"] .cm-content')).toContainText('end');
  await page.evaluate(()=>{window.renderHarness.cursor(0,5);window.renderHarness.focus(0);});
  await page.keyboard.type('[['+file+'^energy');
  await expect(page.locator('.suggestion-title')).toHaveText('Proof 2-1');await page.keyboard.press('Enter');
  expect(await page.evaluate(()=>window.renderHarness.source(0))).toBe('end\n\n[[^proof-energy]]');
});


test('offscreen source action creates one identity, reuses it, saves through its Session and rejects stale models',async({page})=>{
  const result=await page.evaluate(async core=>{
    const load=(path:string)=>import(path), {DocumentSession}=await load(core);
    const {copySourceContentReference}=await load('/src/lib/contentReferenceCommands.ts');
    const writes:string[]=[],copied:string[]=[];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(text:string)=>{copied.push(text);}}});
    const session=new DocumentSession('offscreen.md','$$\\boxed{x}$$',undefined,async(_id:string,raw:string)=>{writes.push(raw);return{revision:'saved'};});
    const old=session.analysis;
    await copySourceContentReference({session,model:old,range:{from:0,to:old.text.length},kind:'equation'},true);
    await copySourceContentReference({session,model:session.analysis,range:{from:0,to:0},kind:'equation'},false);
    let stale='';try{await copySourceContentReference({session,model:old,range:{from:0,to:0}},false);}catch(error){stale=String(error);}
    return {raw:session.snapshot.raw,writes,copied,stale,dirty:session.snapshot.dirty};
  },core);
  expect(result.copied[0]).toBe('!'+result.copied[1]);
  expect(result.raw.match(/\^eq-/g)).toHaveLength(1);expect(result.writes).toHaveLength(1);expect(result.dirty).toBe(false);
  expect(result.stale).toContain('来源文档已变化');
});


test('comma effects and native table captions coexist without consuming non-table combinations',async({page})=>{
 const source='[one,two|Measurements]\n| A |\n|---|\n| B |\n\n[one,two]\n- item\n\nend';
 await page.evaluate(source=>window.renderHarness.reset(source),source);
 await expect(page.locator('[data-slot="1"] caption')).toHaveText('Table 0-1 Measurements');
 expect(await page.evaluate(()=>window.renderHarness.source(0))).toBe(source);
});

test('local caret equation completion creates a global identity and legacy typed references remain unresolved',async({page})=>{
 const raw='$$x+13$$\n\nend\n\n';
 await page.evaluate(raw=>window.renderHarness.reset(raw),raw);
 await expect(page.locator('[data-slot="0"] .cm-content')).toContainText('end');
 await page.evaluate(()=>{window.renderHarness.cursor(0,window.renderHarness.source(0).length);window.renderHarness.focus(0);});
 await page.keyboard.type('[[~^eq');
 await expect(page.locator('.suggestion-equation-preview mjx-container')).toHaveCount(1);
 await page.keyboard.press('Enter');
 const source=await page.evaluate(()=>window.renderHarness.source(0));
 const id=/\$\$ \^(eq-[\w-]+)/.exec(source)?.[1];expect(id).toBeTruthy();expect(source).toContain(`[[^${id}]]`);
 await page.evaluate(()=>window.renderHarness.reset('$$x$$ ^eq-old\n\n[[#^eq-old]]\n\nend'));
 await expect(page.locator('[data-slot="1"] .cm-wikilink')).toHaveClass(/is-unresolved/);
});

test('a Callout raw type matching a structural namespace uses its concrete kind',async({page})=>{
 await page.evaluate(()=>window.renderHarness.reset('> [!eq] Marker\n> body ^eq-callout\n\n[[^eq-callout]]\n\nend'));
 const link=page.locator('[data-slot="1"] .cm-wikilink');
 await expect(link).toHaveText('Eq 0-1');await expect(link).not.toHaveAttribute('data-equation-reference');
 await expect(link).not.toHaveClass(/is-unresolved/);
});

for (const scope of ['~', 'target.md', '']) test(`number search includes unidentified equation 8-27: ${scope || 'global'}`, async ({ page }) => {
  const formulaSource = Array.from({ length: 8 }, (_, n) => '# Chapter ' + (n + 1)).join('\n\n') + '\n\n'
    + Array.from({ length: 27 }, (_, n) => '$$x=' + (n + 1) + '$$' + (n === 1 ? ' ^eq-only-two' : '')).join('\n\n');
  let source = scope === '~' ? formulaSource + '\n\nend\n\n' : 'end\n\n';
  await page.route('**/api/content-targets?**', route => route.fulfill({ json: { targets: [{ id: 'eq-only-two', kind: 'equation', label: 'Eq. (8-2)', path: 'target.md' }],
    equations: [{ from: formulaSource.lastIndexOf('$$x=27$$'), tex: 'x=27', number: '8-27', heading: 'Chapter 8', path: 'target.md' }] } }));
  await page.route('**/api/resolve?**', route => route.fulfill({ json: { status: 'resolved', path: 'target.md' } }));
  await page.route('**/api/files/content?**', route => route.fulfill({ json: { path: 'target.md', content: formulaSource, revision: 'fixture', vault: 'browser-fixture', encoding: 'utf8' } }));
  await page.route('**/api/files/content', route => route.fulfill({ json: { ok: true, revision: 'saved' } }));
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => { window.renderHarness.cursor(0, window.renderHarness.source(0).length); window.renderHarness.focus(0); });
  await page.locator('[data-slot="0"] .cm-content').press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End');
  if (scope !== '~') {
    const values = await page.evaluate(async core => {
      const { documents } = await import('/src/lib/documents.ts');
      const { equations } = await import(core);
      const session = await documents.open('target.md');
      return equations(session.analysis).map(value => [value.number, value.tex, value.referenceable]);
    }, core);
    expect(values.at(-1)).toEqual(['8-27', 'x=27', true]);
  }
  await page.keyboard.type('[[' + scope + '^8-27');
  await expect(page.locator('.suggestion-title')).toHaveCount(1);
  await expect(page.locator('.suggestion-title')).toContainText('8-27');
  await expect(page.locator('.suggestion-equation-preview mjx-container')).toHaveAttribute('aria-label', 'x=27');
  expect(await page.evaluate(() => window.renderHarness.source(0))).not.toMatch(/\^eq-(?!only-two)/);
  await page.keyboard.press('Enter');
  source = await page.evaluate(() => window.renderHarness.source(0));
  expect(source).toMatch(/\[\[\^eq-[\w-]+\]\]/);
  if (scope === '~') expect(source).toMatch(/\$\$x=27\$\$ \^eq-/);
});

test('unrelated streaming appends keep the referenced table mounted at board zoom',async({page})=>{
  const src='| 名称 | 结果 |\n|---|---|\n| 电子 | $S_0$ |\n\n^table-test-stream';
  await page.evaluate(raw=>{
    window.renderHarness.notes({'t.md':raw});
    window.renderHarness.reset('intro\n\n![[^table-test-stream]]\n\nnext');
  },src);
  const table=page.locator('[data-slot="0"] .cm-table-embed table').first();
  await expect(table.locator('mjx-container')).toBeVisible();
  const first=await table.elementHandle();
  await table.evaluate(t=>{(t.closest('.cm-table-embed') as HTMLElement).style.transform='scale(2)'});
  const width=await table.evaluate(t=>t.offsetWidth);
  for(let i=0;i<10;i++) await page.evaluate(({src,i})=>{
    window.renderHarness.changeNote('t.md',src+'\n\nnew paragraph '+i);
    return new Promise(requestAnimationFrame);
  },{src,i});
  expect(await first!.evaluate(t=>t.isConnected)).toBe(true);
  expect(await table.evaluate(t=>t.offsetWidth)).toBeLessThanOrEqual(width+2);
  await page.evaluate(raw=>window.renderHarness.changeNote('t.md',raw.replace('电子','质子')),src);
  await expect(table).toContainText('质子');
});

test('a table transclusion occupies only its table, retaining its caption and source anchor',async({page})=>{
  const source = '| 符号 | 物理意义 |\n|---|---|\n| $S_0$ | 基态 |\n\n^table-state-notation';
  await page.evaluate(raw=>{
    window.renderHarness.notes({'t.md':raw});
    window.renderHarness.reset('intro\n\n![[^table-state-notation]]\n\nnext');
  }, source);
  for(const slot of [0,1]){
    const box=page.locator('[data-slot="'+slot+'"] .cm-note-embed');
    await expect(box.locator('table mjx-container')).toBeVisible();
    await expect(box.locator('caption')).toContainText('Table');
    const gap=await box.evaluate(el=>el.getBoundingClientRect().bottom-el.querySelector('table')!.getBoundingClientRect().bottom);
    expect(gap).toBeLessThan(2);
    expect(await page.evaluate(i=>window.renderHarness.source(i),slot)).toContain('![[^table-state-notation]]');
  }
});
