import {test,expect} from './test';
const original='> [!proof] Title\n> body\n>\n> ^proof-energy\n\nend';
for(const type of ['tip','custom-proof'])for(const commit of ['selection','save'])test(`${commit}/${type}: real type input synchronizes source and cross-note references once stable and reverses on Undo`,async({page})=>{
 const files=new Map([['refs.md','User text\n[[^proof-energy|Alias]] ![[^proof-energy]]']]);
 const writes:string[]=[],lookups:string[]=[];
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(url.pathname==='/api/vault-identity'||url.pathname==='/api/writing')return route.fallback();
  if(url.pathname==='/api/content-reference-files'){lookups.push(String(url.searchParams.get('ids')));return route.fulfill({json:{paths:['refs.md']}});}
  if(url.pathname==='/api/resolve')return route.fulfill({json:{status:'missing',path:null,targetOccurrences:[]}});
  if(url.pathname==='/api/files/content'){
   const path=url.searchParams.get('path')!;
   if(method==='GET')return route.fulfill({json:{path,content:files.get(path)??'',revision:'r0',vault:'browser-fixture'}});
   const body=route.request().postDataJSON();files.set(body.path,body.content);writes.push(body.content);return route.fulfill({json:{revision:'r1'}});
  }
  if(url.pathname==='/api/native-features')return route.fulfill({json:{tags:{folderTags:{enabled:false}},lint:{}}});
  return route.fulfill({json:{}});
 });
 await page.goto('/__render-test');await page.waitForFunction(()=>!!window.renderHarness);
 await page.evaluate(source=>window.renderHarness.reset(source),original);
 await expect(page.locator('[data-slot="0"] .cm-content')).toContainText('end');
 await page.evaluate(()=>window.renderHarness.mode(0,'source'));
 await expect(page.locator('[data-slot="0"] .cm-content')).toContainText('[!proof]');
 await page.evaluate(()=>{window.renderHarness.focus(0);window.renderHarness.cursor(0,4,9);});
 await page.keyboard.type(type);
 expect(lookups).toHaveLength(0);
 if(commit==='save')await page.evaluate(()=>window.renderHarness.save(0));
 else await page.evaluate(()=>window.renderHarness.cursor(0,window.renderHarness.source(0).length));
 await expect.poll(()=>page.evaluate(()=>window.renderHarness.source(0))).toContain(`^${type}-energy`);
 await expect.poll(()=>files.get('refs.md')).toBe(`User text\n[[^${type}-energy|Alias]] ![[^${type}-energy]]`);
 expect(lookups).toHaveLength(1);
 await page.evaluate(()=>window.renderHarness.focus(0));
 await page.keyboard.press('Meta+z');
 await expect.poll(()=>page.evaluate(()=>window.renderHarness.source(0))).toBe(original);
 await expect.poll(()=>files.get('refs.md')).toBe('User text\n[[^proof-energy|Alias]] ![[^proof-energy]]');
 await page.evaluate(()=>window.renderHarness.focus(0));
 await page.keyboard.press('Meta+Shift+Z');
 await expect.poll(()=>page.evaluate(()=>window.renderHarness.source(0))).toContain(`^${type}-energy`);
 await expect.poll(()=>files.get('refs.md')).toContain(`[[^${type}-energy|Alias]]`);
 expect(writes.length).toBeGreaterThanOrEqual(3);
});
