import { test, expect } from './test';

for (const size of [16, 18, 24, 32]) test(`formula Chinese matches painted body Chinese at ${size}px in both views`, async ({ page }, info) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  const source = '电流总是溶液 → 电极 $电极$ $\\text{电极}$ $\\mathrm{电极}$ $\\ce{电极}$\n\nEnd';
  await page.evaluate(({source,size}) => {
    document.querySelector<HTMLElement>('.theme-light')!.style.setProperty('--font-text-size', `${size}px`);
    window.renderHarness.reset(source);
  }, {source,size});
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="0"] .math-inline svg')).toHaveCount(4);
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  for (const slot of [0,1]) {
  const chinese = await page.locator(`[data-slot="${slot}"] .cm-content`).evaluate(content => {
    const line = content.querySelector('.cm-line')!;
    const text = [...line.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent?.includes('电极'))!;
    const start = text.textContent!.indexOf('电极'), range = document.createRange(); range.setStart(text, start); range.setEnd(text, start + 2);
    const outer = range.getBoundingClientRect();
    return { bodyWidth: outer.width, bodyHeight: outer.height, formulas: [...line.querySelectorAll('.math-inline svg')].map(svg => {
      const text = [...svg.querySelectorAll('text')];
      if(text.map(node => node.textContent).join('') !== '电极') throw new Error('Missing Chinese formula glyphs');
      const rectangles = text.map(node=>node.getBoundingClientRect());
      return {width:Math.max(...rectangles.map(r=>r.right))-Math.min(...rectangles.map(r=>r.left)),
        height:Math.max(...rectangles.map(r=>r.bottom))-Math.min(...rectangles.map(r=>r.top))};
    }) };
  });
  expect(chinese.formulas).toHaveLength(4);
  for(const formula of chinese.formulas){
    expect(Math.abs(formula.width-chinese.bodyWidth)).toBeLessThan(.25);
    expect(Math.abs(formula.height-chinese.bodyHeight)).toBeLessThan(1);
  }
  await info.attach(`font-sizes-${slot}`, { body: JSON.stringify(chinese), contentType: 'application/json' });
  }
  await page.screenshot({path:info.outputPath('chinese-size.png')});
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('Roman English formula glyphs keep body size, family and baseline', async ({page},info)=>{
  await page.goto('/__render-test'); await page.waitForFunction(()=>Boolean(window.renderHarness));
  const source = '$E$E $\\mathrm{E}$E $\\text{E}$E\n\nEnd';
  await page.evaluate(source=>window.renderHarness.reset(source),source);
  await expect.poll(()=>page.evaluate(()=>window.renderHarness.source(0))).toBe(source);
  await page.evaluate(()=>window.renderHarness.cursor(0,window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="0"] .math-inline svg')).toHaveCount(3);
  await expect(page.locator('[data-render-pending]')).toHaveCount(0); await page.evaluate(()=>document.fonts.ready);
  const metrics=await page.locator('[data-slot="0"] .cm-content').evaluate(content=>{
    const line=content.querySelector('.cm-line')!, rect=(node:Element|Range)=>{const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom,width:r.width,height:r.height};};
    const items=[...line.querySelectorAll('.math-inline')].map(host=>({host:rect(host),svg:rect(host.querySelector('svg')!),ink:rect(host.querySelector('svg use,svg text')!),
      glyph:host.querySelector('svg use')?.getAttribute('xlink:href')}));
    const text=[...line.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE && node.textContent!.includes('E')).map(node=>{
      const i=node.textContent!.indexOf('E'),range=document.createRange();range.setStart(node,i);range.setEnd(node,i+1);return rect(range);
    });
    const baseline=document.createElement('span'); baseline.style.cssText='display:inline-block;width:0;height:0;vertical-align:baseline';
    line.append(baseline); const y=baseline.getBoundingClientRect().top; baseline.remove();
    const style=getComputedStyle(line), context=document.createElement('canvas').getContext('2d')!;
    context.font=`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const actual=context.measureText('E');
    return {items,text,bodyInk:{top:y-actual.actualBoundingBoxAscent,bottom:y+actual.actualBoundingBoxDescent}};
  });
  expect(metrics.items[1].glyph).toContain('TEX-N-45');
  expect(Math.abs(metrics.items[1].svg.width-metrics.text[1].width)).toBeLessThan(.15);
  expect(Math.abs(metrics.items[1].ink.top-metrics.bodyInk.top)).toBeLessThan(.6);
  expect(Math.abs(metrics.items[1].ink.bottom-metrics.bodyInk.bottom)).toBeLessThan(.15);
  expect(Math.abs(metrics.items[2].ink.top-metrics.text[2].top)).toBeLessThan(.15);
  expect(Math.abs(metrics.items[2].ink.height-metrics.text[2].height)).toBeLessThan(.15);
  await info.attach('English geometry',{body:JSON.stringify(metrics),contentType:'application/json'});
  await page.screenshot({path:info.outputPath('english-size.png')});
});
