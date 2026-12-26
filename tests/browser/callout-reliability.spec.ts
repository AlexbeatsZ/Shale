import { expect, test } from './test';
import type { Page } from '@playwright/test';

async function reset(page: Page, source: string) {
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(source);
  await page.evaluate(length => window.renderHarness.cursor(0, length), source.length);
}
async function select(page: Page, from: number, to = from) {
  await page.evaluate(({ from, to }) => { window.renderHarness.cursor(0, from, to); window.renderHarness.focus(0); }, { from, to });
}
const head = (page: Page, type: string, slot = 0) => page.locator(`[data-slot="${slot}"] .md-callout[data-callout="${type}"] > .md-callout-title`);
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const redoKey = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
});

test('custom titles always retain the exact semantic type in live and reading views', async ({ page }) => {
  const source = '> [!proof]+ 关于等式的证明\n> body\n\n> [!my-result] 自定义标题\n> body\n\nend';
  await reset(page, source);
  for (const slot of [0, 1]) {
    await expect(head(page, 'proof', slot).locator('.cm-callout-type')).toHaveText('Proof 0-1');
    await expect(head(page, 'proof', slot).locator('.cm-callout-title').last()).toHaveText('关于等式的证明');
    await expect(head(page, 'my-result', slot).locator('.cm-callout-type')).toHaveText('My result 0-1');
  }
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('Callout formula source tools stay in one header button and select the correct equation', async ({ page }) => {
  const source = '# Chapter\n\n> [!proof]+ Four equations\n> $$a=1$$\n>\n> $$b=2$$\n>\n> $$c=3$$\n>\n> $$d=4$$\n\nend';
  await reset(page, source);
  const title = head(page, 'proof'), sourceToggle = title.locator('.cm-source-toggle');
  await expect(sourceToggle).toHaveCount(1);
  await expect(sourceToggle).toHaveAttribute('aria-haspopup', 'menu');
  await expect(title.locator('.cm-reference-button')).toHaveCount(2);
  await expect(head(page, 'proof', 1).locator('.cm-source-toggle')).toHaveCount(0);
  await expect(page.locator('[data-slot="0"] .math-block .cm-source-toggle')).toHaveCount(0);
  await title.hover();
  await sourceToggle.click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText(['公式 (1-1)', '公式 (1-2)', '公式 (1-3)', '公式 (1-4)']);
  await menu.getByRole('menuitem', { name: '公式 (1-4)', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const state = window.renderHarness.view(0)!.state;
    return state.sliceDoc(state.selection.main.from, state.selection.main.to);
  })).toBe('d=4');
  await page.keyboard.press('Escape');
  await expect(sourceToggle).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await title.locator('.cm-callout-fold').click();
  await expect(sourceToggle).toHaveCount(0);
  await title.locator('.cm-callout-fold').click();
  await expect(sourceToggle).toHaveCount(1);
});

test('a long Callout formula picker scrolls to any equation', async ({ page }) => {
  const source = '> [!proof]+ Many\n' + Array.from({ length: 30 }, (_, i) => `> $$x_${i + 1}=${i + 1}$$`).join('\n>\n') + '\n\nend';
  await reset(page, source);
  await page.evaluate(() => { window.renderHarness.cursor(0, 0); window.renderHarness.scroll(0, 0); });
  const title = head(page, 'proof');
  await title.hover();
  await title.locator('.cm-source-toggle').click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveCount(30);
  await expect.poll(() => menu.evaluate(node => node.scrollHeight > node.clientHeight && getComputedStyle(node).overflowY === 'auto')).toBe(true);
  await menu.getByRole('menuitem', { name: '公式 (0-30)', exact: true }).click();
  await expect.poll(() => page.evaluate(() => {
    const state = window.renderHarness.view(0)!.state;
    return state.sliceDoc(state.selection.main.from, state.selection.main.to);
  })).toBe('x_30=30');
});

test('one Callout equation keeps direct source editing, with no empty picker', async ({ page }) => {
  const source = '> [!proof]+ Single\n> $$x=1$$\n\nend';
  await reset(page, source);
  const title = head(page, 'proof'), sourceToggle = title.locator('.cm-source-toggle');
  await expect(sourceToggle).toHaveCount(1);
  await title.hover();
  await sourceToggle.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const state = window.renderHarness.view(0)!.state;
    return state.sliceDoc(state.selection.main.from, state.selection.main.to);
  })).toBe('x=1');
});

test('deleting a folded callout cannot transfer its fold override to the surviving block', async ({ page }) => {
  const source = '> [!tip]+ First\n> first body\n\n> [!proof]+ Surviving\n> surviving body\n\nend';
  await reset(page, source);
  await head(page, 'tip').locator('.cm-callout-fold').click();
  await expect(head(page, 'tip').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'false');
  const next = source.indexOf('> [!proof]');
  await select(page, 0, next);
  await page.keyboard.press('Backspace');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.slice(next));
  await expect(head(page, 'proof').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-slot="0"] .md-callout-body')).toContainText('surviving body');
  await page.keyboard.press(undoKey);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.keyboard.press(redoKey);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source.slice(next));
  await expect(head(page, 'proof').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'true');
});

test('removing and retyping a type marker drops the old block fold override', async ({ page }) => {
  const source = '> [!tip]+ Title\n> body\n\nend';
  await reset(page, source);
  await head(page, 'tip').locator('.cm-callout-fold').click();
  await select(page, 2, source.indexOf('Title'));
  await page.keyboard.press('Backspace');
  await expect(page.locator('[data-slot="0"] .md-callout')).toHaveCount(0);
  await page.keyboard.insertText('[!tip]+ ');
  await select(page, source.length);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await expect(head(page, 'tip').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-slot="0"] .md-callout-body')).toContainText('body');
});

test('surviving callout fold overrides follow preceding edits and native title edits', async ({ page }) => {
  const source = 'intro\n\n> [!proof]+ Title\n> body\n\nend';
  await reset(page, source);
  await head(page, 'proof').locator('.cm-callout-fold').click();
  await select(page, 0);
  await page.keyboard.insertText('new ');
  await expect(head(page, 'proof').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'false');
  await select(page, source.indexOf('Title') + 4 + 2);
  await page.keyboard.insertText('X');
  await expect(head(page, 'proof').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'false');
  await head(page, 'proof').locator('.cm-callout-fold').click();
  await page.evaluate(() => { const h = window.renderHarness; h.cursor(0, h.source(0).indexOf('body') + 1); });
  await head(page, 'proof').locator('.cm-callout-fold').click();
  const caret = await page.evaluate(() => { const state = window.renderHarness.view(0)!.state; return { head: state.selection.main.head, titleEnd: state.doc.line(3).to }; });
  expect(caret.head).toBe(caret.titleEnd);
  await expect(head(page, 'proof').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'false');
});

test('Backspace merging folded quotes reveals the caret instead of concealing the surviving body', async ({ page }) => {
  const source = '> [!proof]- First\n> first body\n\n> [!tip]- Second\n> second body\n\nend';
  await reset(page, source);
  const next = source.indexOf('> [!tip]');
  await select(page, next);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  const merged = source.slice(0, next - 2) + source.slice(next);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(merged);
  await expect(head(page, 'proof').locator('.cm-callout-fold')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('[data-slot="0"] .md-callout-body')).toContainText('second body');
});

test('marker deletion, partial body edits and undo redo restore nested math rendering and saved source', async ({ page }) => {
  const source = '> [!note]+ Outer\n> outer body\n> > [!proof]+ Inner\n> > body text\n> > $$\n> > x^2 + y^2\n> > $$\n\nend';
  await reset(page, source);
  const markerEnd = source.indexOf('[!proof]') + '[!proof]'.length;
  await select(page, markerEnd);
  await page.keyboard.press('Backspace');
  await expect(head(page, 'proof')).toHaveCount(0);
  await expect(head(page, 'note')).toHaveCount(1);
  await page.keyboard.press(undoKey);
  await select(page, source.length);
  await expect(head(page, 'proof').locator('.cm-callout-head')).toBeVisible();
  const body = source.indexOf('body text');
  await select(page, body, body + 5);
  await page.keyboard.press('Delete');
  const edited = source.slice(0, body) + source.slice(body + 5);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(edited);
  await page.keyboard.press(undoKey);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.keyboard.press(redoKey);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(edited);
  await select(page, edited.indexOf('[!proof]') + 3);
  await expect(head(page, 'proof').locator('.cm-callout-source')).toHaveCount(1);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.selection.main.head)).toBe(edited.length);
  await expect(head(page, 'proof').locator('.cm-callout-source')).toHaveCount(0);
  await expect(page.locator('[data-slot="0"] .md-callout[data-callout="proof"] mjx-container[display="true"]')).toHaveCount(1);
  await page.evaluate(() => window.renderHarness.save(0));
  const saved = await page.evaluate(() => window.renderHarness.writes.at(-1));
  expect(saved).toBe(edited);
  await reset(page, saved!);
  await expect(head(page, 'proof').locator('.cm-callout-head')).toBeVisible();
  await expect(page.locator('[data-slot="0"] .md-callout[data-callout="proof"] mjx-container[display="true"]')).toHaveCount(1);
});

test('Escape restores an empty final callout title after deletion without adding a body line', async ({ page }) => {
  for (const prefix of ['> [!tip] ', '> [!note] Outer\n> > [!tip] ']) {
    const source = prefix + 'Title';
    await reset(page, source);
    await select(page, prefix.length, source.length);
    await page.keyboard.press('Backspace');
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(prefix);
    await expect(head(page, 'tip').locator('.cm-callout-source')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(head(page, 'tip').locator('.cm-callout-source')).toHaveCount(0);
    await expect(head(page, 'tip').locator('.cm-callout-type')).toHaveText('Tip 0-1');
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(prefix);
    await page.keyboard.insertText('New title');
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(prefix + 'New title');
    await expect(head(page, 'tip').locator('.cm-callout-title').last()).toHaveText('New title');
    await page.keyboard.press(undoKey);
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(prefix);
    await page.keyboard.press(undoKey);
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
    await expect(head(page, 'tip').locator('.cm-callout-title').last()).toHaveText('Title');
  }
});

test('leaving a revealed callout marker restores rendering and returning to edit reveals it again', async ({ page }) => {
  const source = '> [!proof]';
  await reset(page, source);
  await select(page, source.length);
  await expect(head(page, 'proof').locator('.cm-callout-source')).toHaveCount(1);
  await page.locator('[data-slot="1"] .cm-content').click();
  await expect(head(page, 'proof').locator('.cm-callout-source')).toHaveCount(0);
  await expect(head(page, 'proof').locator('.cm-callout-type')).toHaveText('Proof 0-1');
  await select(page, source.length - 1);
  await expect(head(page, 'proof').locator('.cm-callout-source')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(head(page, 'proof').locator('.cm-callout-type')).toHaveText('Proof 0-1');
  await select(page, 0, source.length);
  await page.keyboard.press('Backspace');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  await expect(page.locator('[data-slot="0"] .md-callout')).toHaveCount(0);
  await page.keyboard.press(undoKey);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await select(page, 0);
  await expect(head(page, 'proof').locator('.cm-callout-type')).toHaveText('Proof 0-1');
});

test('source recovery yields to composition and leaves explicit source mode unchanged', async ({ page }) => {
  const source = '> [!proof]';
  await reset(page, source);
  await select(page, source.length);
  const content = page.locator('[data-slot="0"] .cm-content');
  await content.dispatchEvent('compositionstart', { data: '' });
  await page.keyboard.press('Escape');
  await expect(head(page, 'proof').locator('.cm-callout-source')).toHaveCount(1);
  await content.dispatchEvent('compositionend', { data: '' });
  await page.keyboard.press('Escape');
  await expect(head(page, 'proof').locator('.cm-callout-type')).toHaveText('Proof 0-1');
  await page.evaluate(() => window.renderHarness.mode(0, 'source'));
  await page.keyboard.press('Escape');
  await expect(content).toHaveText(source);
  await expect(content.locator('.cm-callout-head')).toHaveCount(0);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('Chinese preedit at the title end stays before the fold arrow', async ({page}) => {
  const title = '> [!warning]+ 这里是显示的';
  await reset(page, title + '\n> body');
  await select(page,title.length);
  const session = await page.context().newCDPSession(page);
  for (const text of ['s', 'sh', 'shi', 'sh']) {
    await session.send('Input.imeSetComposition', {text,selectionStart:text.length,selectionEnd:text.length});
    await expect(head(page,'warning').locator('.cm-callout-title')).toHaveText('这里是显示的'+text);
    const beforeFold = await head(page,'warning').evaluate(el => {
      const range = getSelection()!.getRangeAt(0).cloneRange();
      range.collapse(false);
      const caret = range.getBoundingClientRect();
      return caret.height > 0 && caret.left < el.querySelector('.cm-callout-fold')!.getBoundingClientRect().left;
    });
    expect(beforeFold).toBe(true);
  }
  await session.send('Input.insertText', {text:'是'});
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(title+'是\n> body');
});
