import { test, expect } from './test';
import type { Page } from '@playwright/test';
import { installFramePresentation } from '../../packages/markdown-core/src/framePresentation';

async function start(page: Page, source: string) {
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
}

test('Enter at the visual end of bold keeps the closing delimiter on the original line', async ({ page }) => {
  const source = '**a**\n\nend';
  await start(page, source);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  const bold = page.locator('[data-slot="0"] .cm-strong');
  const box = await bold.boundingBox(); expect(box).not.toBeNull();
  await page.mouse.click(box!.x + box!.width + 2, box!.y + box!.height / 2);
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('**a**\n\n\nend');
});

test('table actions share the caption row and add-column is on the right edge', async ({ page }, info) => {
  await start(page, '# Chapter\n\n[|]\n| 类型 | 判断依据 | 实例 |\n| --- | --- | --- |\n| 总电子数等电子 | 原子数,总电子数相同 | CO,N₂ |\n\nend');
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  const wrap = page.locator('[data-slot="0"] .cm-table-wrap'); await wrap.hover();
  const boxes = await wrap.evaluate(wrap => {
    const rect = (selector: string) => { const r = wrap.querySelector(selector)!.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
    return { head: rect('thead'), caption: rect('caption'), controls: rect('.cm-block-controls'), table: rect('table'), column: rect('.cm-table-addcol'), row: rect('.cm-table-addrow') };
  });
  expect(boxes.controls.top).toBeGreaterThanOrEqual(boxes.caption.top - 1);
  expect(boxes.controls.bottom).toBeLessThanOrEqual(boxes.caption.bottom + 2);
  expect(Math.abs(boxes.controls.right - boxes.table.right)).toBeLessThan(2);
  expect(boxes.column.left).toBeGreaterThanOrEqual(boxes.table.right);
  expect(Math.abs(boxes.column.top - boxes.head.top)).toBeLessThan(2);
  expect(Math.abs(boxes.column.bottom - boxes.table.bottom)).toBeLessThan(2);
  expect(boxes.row.top).toBeGreaterThanOrEqual(boxes.table.bottom);
  await page.screenshot({ path: info.outputPath('table-controls.png') });
});

test('repeated undo through syntax and length changes keeps both document views alive', async ({ page }) => {
  const sources = ['sentinel', '**sentinel**', '# Chapter\n\nsentinel', '# Chapter\n\nsentinel\n\n$$x+1$$', '# Chapter\n\nsentinel\n\n| a | b |\n|---|---|\n| x | y |', 'sentinel\n\n```html\n<div>body</div>\n```', 'sentinel\n\n> [!note]\n> **body**\n', 'sentinel final'];
  await start(page, sources[0]);
  for (const source of sources.slice(1)) {
    await page.evaluate(source => window.renderHarness.edit(0, [{ from: 0, to: window.renderHarness.source(0).length, insert: source }]), source);
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  }
  await page.evaluate(() => window.renderHarness.focus(0));
  for (const source of [...sources].reverse().slice(1)) {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
    await expect(page.locator('[data-slot="0"] .cm-editor').first()).toBeVisible();
    await expect(page.locator('[data-slot="1"] .cm-editor').first()).toBeVisible();
  }
});

test('formula mode command replaces the removed buttons and preserves history', async ({ page }) => {
  await start(page, 'start\n\n$x+1$\n\n$$y$$ ^eq-protected\n\nend');
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="0"] .math-inline button')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '切换为行内公式' })).toHaveCount(0);
  await page.evaluate(async () => {
    window.renderHarness.cursor(0, window.renderHarness.source(0).indexOf('x+1'));
    window.renderHarness.focus(0);
    const { writingCommands } = await import('/src/lib/writing/commands.ts');
    writingCommands.find(command => command.id === 'formula-toggle-display')!.run();
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('$$x+1$$');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('$x+1$');
});

test('HTML attachments resize by reflow, stay alongside each other, and retain the frame and HTML identity', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('**/preview.html?*', route => {
    const token = new URL(route.request().url()).searchParams.get('resizeToken');
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><html><body><h1>Title</h1><p>${'正文内容 '.repeat(35)}</p><button onclick="this.textContent='changed'">change</button><script>(${installFramePresentation.toString()})(${JSON.stringify(token)});</script></body></html>` });
  });
  const source = '# Chapter\n\n![[/preview.html|First#width=300]] ![[/preview.html|Second#width=280]]\n\nend';
  await start(page, source);
  await page.evaluate(async () => {
    const { StateEffect, Prec } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { renderContext, contextOf } = await import('/src/lib/renderContext.ts');
    const view = window.renderHarness.view(0)!;
    view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(renderContext.of({ ...contextOf(view), allowHtmlExecution: true, allowScriptExecution: true }))) });
    window.renderHarness.cursor(0, window.renderHarness.source(0).length);
  });
  const attachments = page.locator('[data-slot="0"] .cm-html-attachment');
  await expect(attachments).toHaveCount(2);
  await expect(attachments.first().locator('.cm-image-caption')).toHaveText('HTML 1-1 First');
  const first = attachments.first(), second = attachments.nth(1);
  await first.evaluate(element => {
    (window as any).originalHtml = element; (window as any).originalHtmlFrame = element.querySelector('iframe');
  });
  const frame = first.frameLocator('iframe');
  await frame.getByRole('button', { name: 'change', exact: true }).click();
  const boxes = await attachments.evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right }; }));
  expect(Math.abs(boxes[0].top - boxes[1].top), JSON.stringify(await attachments.evaluateAll(nodes => nodes.map(node => ({
    parent: node.parentElement?.className, grandparent: node.parentElement?.parentElement?.className,
    display: getComputedStyle(node).display, align: getComputedStyle(node).verticalAlign,
    parentDisplay: getComputedStyle(node.parentElement!).display, parentAlign: getComputedStyle(node.parentElement!).alignItems,
  }))))).toBeLessThan(2);
  expect(boxes[1].left).toBeGreaterThanOrEqual(boxes[0].right);
  const font = await frame.locator('p').evaluate(node => getComputedStyle(node).fontSize);
  await first.hover(); const handle = first.locator('.cm-image-resize-right');
  const box = await handle.boundingBox(); expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2); await page.mouse.down();
  await page.mouse.move(box!.x - 70, box!.y + box!.height / 2, { steps: 5 }); await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).not.toContain('First#width=300');
  expect(await first.evaluate(element => ({ same: element === (window as any).originalHtml, sameFrame: element.querySelector('iframe') === (window as any).originalHtmlFrame }))).toEqual({ same: true, sameFrame: true });
  await expect(frame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
  expect(await frame.locator('p').evaluate(node => getComputedStyle(node).fontSize)).toBe(font);
  await second.hover(); await second.getByRole('button', { name: '复制隐式引用' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/^\[\[\^html-/);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toContain('^html-');
  expect(await first.evaluate(element => ({
    same: element === (window as any).originalHtml,
    sameFrame: element.querySelector('iframe') === (window as any).originalHtmlFrame,
    rowClasses: element.closest('.cm-line')?.className.match(/\bcm-image-row\b/g)?.length,
  }))).toEqual({ same: true, sameFrame: true, rowClasses: 1 });
  await expect(frame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
});

test('HTML fence preview shares attachment presentation, controls and body sizing', async ({ page }) => {
  const source = '# Chapter\n\n```html\n<!doctype html><html><body style="color:black;background:black;font-size:9px"><h1>Title</h1><p>Body</p><button onclick="this.textContent=\'changed\'">change</button></body></html>\n```\n\nend';
  await start(page, source);
  await page.evaluate(async () => {
    const { StateEffect, Prec } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { renderContext, contextOf } = await import('/src/lib/renderContext.ts');
    const view = window.renderHarness.view(0)!;
    view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(renderContext.of({ ...contextOf(view), allowHtmlExecution: true, allowScriptExecution: true }))) });
    window.renderHarness.cursor(0, window.renderHarness.source(0).length);
  });
  await page.getByRole('button', { name: 'Render HTML', exact: true }).click();
  const preview = page.locator('[data-slot="0"] .cm-html-preview.is-rendered');
  const frame = preview.frameLocator('iframe');
  await expect(frame.getByRole('button', { name: 'change', exact: true })).toBeVisible();
  expect(await frame.locator('body').evaluate(body => getComputedStyle(body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  expect(await frame.locator('p').evaluate(body => getComputedStyle(body).fontSize)).toBe(await page.locator('[data-slot="0"] .cm-content').evaluate(body => getComputedStyle(body).fontSize));
  await frame.getByRole('button', { name: 'change', exact: true }).click();
  await expect(frame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
  await expect(preview.locator('.cm-html-caption')).toHaveText('HTML 1-1');
  await expect(preview.locator(':scope > .cm-block-controls button')).toHaveCount(4);
  const measured = await frame.locator('body').evaluate(body => Math.ceil(body.getBoundingClientRect().height));
  await expect.poll(() => preview.locator('iframe').evaluate(frame => Math.ceil(frame.getBoundingClientRect().height))).toBe(measured);
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, to: 2, insert: '  ' }]));
  await expect(preview.locator('.cm-html-caption')).toHaveText('HTML 0-1');
  await expect(frame.getByRole('button', { name: 'changed', exact: true })).toBeVisible();
});
