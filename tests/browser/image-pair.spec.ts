import { test, expect } from './test';
import {readFileSync} from 'node:fs';

test('adjacent wiki images share one row in both views',async ({page})=>{
  const image = readFileSync('tests/fixtures/presentation-image.svg', 'utf8');
  await page.route('**/pair/**', route => route.fulfill({contentType:'image/svg+xml',body:image}));
  await page.goto('/__render-test');
  await page.waitForFunction(()=>!!window.renderHarness);
  await page.evaluate(()=>{
    window.renderHarness.notes({'album.md':'![[/pair/a.png|#width=120]] ^fig-a\n\n![[/pair/b.png|#width=120]] ^fig-b'});
    window.renderHarness.reset('start\n\n![[/pair/a.png|#width=120]]![[/pair/b.png|#width=120]]\n\n![[^fig-a]]![[^fig-b]]\n\nend');
  });
  await expect(page.locator('[data-slot="1"] img.cm-embed-image')).toHaveCount(4);
  await page.evaluate(()=>window.renderHarness.cursor(0,window.renderHarness.source(0).length));
  for (const slot of [0,1]){
    const pane = page.locator('[data-slot="'+slot+'"]');
    const pictures = pane.locator('img.cm-embed-image');
    await expect(pictures).toHaveCount(4);
    await pictures.evaluateAll(images=>Promise.all(images.map(img=>(img as HTMLImageElement).decode())));
    const geometry = await pictures.evaluateAll(images=>images.map(img=>{
      const {x,y,width}=img.getBoundingClientRect();return {x,y,width};
    }));
    expect(geometry[2].y).toBe(geometry[3].y);
    expect(geometry[3].x).toBeGreaterThanOrEqual(geometry[2].x+geometry[2].width);
    await expect(pane.locator('.cm-image-caption')).toHaveText(['Fig. 0-1','Fig. 0-2','Fig. 0-3','Fig. 0-4']);
    expect(geometry[0].y).toBe(geometry[1].y);
    expect(geometry[1].x).toBeGreaterThanOrEqual(geometry[0].x+geometry[0].width);
  }
});

test('mixed SVG, HTML and Mermaid references wrap at the available width', async ({page}) => {
  await page.goto('/__render-test');
  await page.waitForFunction(()=>!!window.renderHarness);
  await page.evaluate(()=>{
    const h=window.renderHarness;
    h.notes({'source.md':['# Source','~~~svg','<svg viewBox="0 0 320 100"><text x="5" y="40">SVG</text></svg>','~~~','^svg-a',
      '','<div>HTML</div>','','^html-b','','~~~mermaid','flowchart LR',' A-->B','~~~','^mermaid-c'].join('\n')});
    h.reset('start\n\n![[^svg-a]]![[^html-b]]![[^mermaid-c]]\n\nend');
  });
  const pane = page.locator('[data-slot="1"]');
  const group = pane.locator('.cm-image-row > .cm-visual-embed');
  await expect(group.locator('.cm-mermaid > div > svg')).toBeVisible();
  await expect(group.locator('.cm-svg-diagram iframe')).toBeVisible();
  await expect(group.locator('.cm-html-block')).toBeVisible();
  await expect(group.locator('.cm-image-caption, .cm-html-caption')).toHaveText(['SVG 0-1','HTML 0-1','Mermaid 0-1']);
  const boxes = () => group.evaluateAll(items=>items.map(item=>{
    const {left,right,top,width}=item.getBoundingClientRect();return {left,right,top,width};
  }));
  const [a,b,c]=await boxes();
  expect(a.top).toBe(b.top);
  expect(c.top).toBe(a.top);
  expect(a.right).toBeLessThanOrEqual(b.left);
  expect(b.right).toBeLessThanOrEqual(c.left);
  expect(a.width).toBeGreaterThan(100);
  await pane.screenshot({path:test.info().outputPath('mixed.png')});
  await page.setViewportSize({width:700,height:800});
  await expect.poll(async()=>{const [a,b]=await boxes(); return b.top>a.top;}).toBe(true);
});
