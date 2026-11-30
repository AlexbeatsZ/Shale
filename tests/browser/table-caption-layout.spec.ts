import { test, expect } from './test';
for (const context of ['body','quote','callout']) test(`caption uses available source width rather than a one-cell column: ${context}`,async({page},info)=>{
 await page.goto('/__render-test');await page.waitForFunction(()=>!!window.renderHarness);
 const prefix=context==='body'?'':'> ';
 const source=(context==='callout'?'> [!note] Table\n':'')+['[|Measurements energy-balance]','| A |','|---|','| B |'].map(s=>prefix+s).join('\n')+'\n\nend';
 await page.evaluate(source=>window.renderHarness.reset(source),source);
 await expect.poll(()=>page.evaluate(()=>window.renderHarness.source(0))).toBe(source);
 await page.evaluate(()=>window.renderHarness.cursor(0,window.renderHarness.source(0).length));
 for(const slot of [0,1]){
  const caption=page.locator(`[data-slot="${slot}"] caption`);await expect(caption).toContainText('Table 0-1');
  await expect.poll(()=>caption.evaluate(e=>e.getBoundingClientRect().height/parseFloat(getComputedStyle(e).lineHeight))).toBeLessThanOrEqual(2);
  const width=await caption.evaluate(e=>e.getBoundingClientRect().width);expect(width).toBeGreaterThan(200);
 }
 await page.screenshot({path:info.outputPath('caption.png')});
 expect(await page.evaluate(()=>window.renderHarness.source(0))).toBe(source);expect(await page.evaluate(()=>window.renderHarness.writes)).toEqual([]);
});
test('long captions wrap within the current pane and remeasure when it narrows',async({page})=>{
 await page.goto('/__render-test');await page.waitForFunction(()=>!!window.renderHarness);
 const source='[|'+ 'Measurements energy-balance '.repeat(12)+']\n| A |\n|---|\n| B |\n\nend';
 await page.evaluate(source=>window.renderHarness.reset(source),source);
 await expect.poll(()=>page.evaluate(()=>window.renderHarness.source(0))).toBe(source);
 await page.evaluate(()=>window.renderHarness.cursor(0,window.renderHarness.source(0).length));
 for(const width of [1480,820,1480]){
  await page.setViewportSize({width,height:900});
  for(const slot of [0,1]){
   const caption=page.locator(`[data-slot="${slot}"] caption`);
   await expect.poll(()=>caption.evaluate(e=>{const a=e.getBoundingClientRect(),s=e.closest('.cm-scroller')!;return a.right-s.getBoundingClientRect().left-s.clientWidth})).toBeLessThanOrEqual(1);
   await expect.poll(()=>caption.evaluate(e=>e.getBoundingClientRect().width)).toBeGreaterThan(200);
   expect(await caption.evaluate(e=>e.getBoundingClientRect().height/parseFloat(getComputedStyle(e).lineHeight))).toBeLessThan(30);
  }
 }
 expect(await page.evaluate(()=>window.renderHarness.writes)).toEqual([]);
});
