import { test, expect } from './test';
import type { Page } from '@playwright/test';

const blocks = [
  ['dollar math', '$$\nx+1\n$$', '.cm-math-rendered:not(.cm-math-edit-preview)'],
  ['TeX math', '\\[\nx+1\n\\]', '.cm-math-rendered:not(.cm-math-edit-preview)'],
  ['quoted math', '> $$\n> x+1\n> $$', '.cm-math-rendered:not(.cm-math-edit-preview)'],
  ['Mermaid', '```mermaid\ngraph TD\nA-->B\n```', '.cm-mermaid'],
  ['HTML', '<div>Rendered</div>', '.cm-html-block'],
] as const;

async function open(page: Page, source: string, vim = false) {
  await page.route('**/api/settings/**', route => route.fulfill({ json: { ui: { vimEnabled: vim, vimInputMethod: false } } }));
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness?.view(0)));
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(source);
  await page.evaluate(() => { window.renderHarness.cursor(0, 3); window.renderHarness.focus(0); });
  if (vim) await expect(page.locator('[data-slot="0"] .cm-editor')).toHaveAttribute('data-vim-mode', 'normal');
  await expect(page.locator('[data-render-pending]')).toHaveCount(0);
}

async function position(page: Page) {
  return page.evaluate(() => {
    const view = window.renderHarness.view(0)!, range = view.state.selection.main, line = view.state.doc.lineAt(range.head);
    return { line: line.number, col: range.head - line.from, anchor: range.anchor, head: range.head,
      selected: view.state.sliceDoc(range.from, range.to) };
  });
}

for (const [name, block, rendered] of blocks) {
  for (const up of [false, true]) test(`${name}: ${up ? 'up' : 'down'} follows block navigation policy`, async ({ page }) => {
    const source = `Above abc\n${block}\n\nBelow xyz`;
    await open(page, source);
    const live = page.locator('[data-slot="0"]');
    if (up) await page.evaluate(source => window.renderHarness.cursor(0, source.indexOf('\n\nBelow') + 1), source);
    await page.keyboard.press(up ? 'ArrowUp' : 'ArrowDown');
    if (name === 'Mermaid' || name === 'HTML') {
      expect((await position(page)).line).toBe(up ? 1 : block.split('\n').length + 2);
      await expect(live.locator(rendered)).toHaveCount(1);
      return;
    }
    expect((await position(page)).line).toBe(up ? block.split('\n').length + 1 : 2);
    await expect(live.locator(rendered)).toHaveCount(0);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
    // Leaving the block restores its presentation; source and history remain untouched.
    await page.evaluate(source => window.renderHarness.cursor(0, source.length), source);
    await expect(live.locator(rendered)).toHaveCount(1);
  });

  test(`${name}: Shift motion and partial selection retain source`, async ({ page }) => {
    const source = `Above abc\n${block}\n\nBelow xyz`;
    await open(page, source);
    await page.keyboard.press('Shift+ArrowDown');
    const selection = await position(page);
    expect(selection.anchor).toBe(3); expect(selection.line).toBe(2);
    await expect(page.locator('[data-slot="0"] .cm-content')).toContainText(block.split('\n')[0]);
    await expect(page.locator(`[data-slot="0"] ${rendered}`)).toHaveCount(name === 'Mermaid' || name === 'HTML' ? 1 : 0);
    const from = source.indexOf(block) + 1;
    await page.evaluate(from => window.renderHarness.cursor(0, from, from + 1), from);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(source.slice(from, from + 1));
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  });
}

for (const prefix of ['# ', '## ', '### ', '#### ', '##### ', '###### ', '####### ', '> ## ']) {
  test(`${prefix.trim()}: selecting heading text reveals the same markers as a caret`, async ({ page }) => {
    const source = `Above abc\n\n${prefix}Heading words\n\nBelow xyz`;
    await open(page, source);
    const live = page.locator('[data-slot="0"]'), reading = page.locator('[data-slot="1"]');
    const marker = live.locator('.cm-formatting-header');
    const start = source.indexOf('Heading'), end = start + 'Heading words'.length;
    await expect(marker).toHaveCount(0);
    for (const [anchor, head] of [[start + 2, start + 2], [start, end], [end, start], [0, end + 2]]) {
      await page.evaluate(({ anchor, head }) => window.renderHarness.cursor(0, anchor, head), { anchor, head });
      await expect(marker).toHaveText(prefix.replace(/^> /, ''));
      await expect(reading.locator('.cm-formatting-header')).toHaveCount(0);
    }
    await page.evaluate(start => { window.renderHarness.cursor(0, start + 1); window.renderHarness.focus(0); }, start);
    await page.keyboard.press('Shift+ArrowRight');
    await expect(marker).toHaveCount(1);
    expect((await position(page)).selected).toBe('e');
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('e');
    // An adjacent selection ending at the heading's start does not select that line.
    const lineFrom = source.indexOf(prefix);
    await page.evaluate(lineFrom => window.renderHarness.cursor(0, 0, lineFrom), lineFrom);
    await expect(marker).toHaveCount(0);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  });
}

test('mouse selection inside a rendered heading reveals its hashes without changing selected source', async ({ page }) => {
  const source = 'Above abc\n\n## Heading words for mouse selection\n\nBelow xyz';
  await open(page, source);
  const line = page.locator('[data-slot="0"] .cm-h2');
  const points = await line.evaluate(line => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) if (node.textContent?.includes('Heading words')) {
      const range = document.createRange();
      range.setStart(node, 9); range.setEnd(node, 9); const start = range.getBoundingClientRect();
      range.setStart(node, 22); range.setEnd(node, 22); const end = range.getBoundingClientRect();
      return { x: start.x, y: start.y + start.height / 2, toX: end.x };
    }
    throw new Error('No rendered heading text');
  });
  await page.mouse.move(points.x, points.y); await page.mouse.down();
  await page.mouse.move(points.toX, points.y, { steps: 12 }); await page.mouse.up();
  const selection = await position(page);
  expect(selection.selected.length).toBeGreaterThan(2);
  await expect(line.locator('.cm-formatting-header')).toHaveText('## ');
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(selection.selected);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('block IDs reveal on the active line in live preview and hidden in reading', async ({ page }) => {
  await page.route('**/pixel.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24"/></svg>' }));
  const ids = ['^heading-sample', '^eq-sample', '^fig-sample', '^table-sample', '^proof-sample', '^code-sample'];
  const source = `Above abc\n\n# Heading ${ids[0]}\n\n$$\nx+1\n$$ ${ids[1]}\n\n![Picture](http://render.test/pixel.svg) ${ids[2]}\n\n| Head |\n| --- |\n| row |\n\n${ids[3]}\n\n> [!proof] Title\n> body ${ids[4]}\n\n\`\`\`text\nbody\n\`\`\`\n${ids[5]}\n\nBelow xyz`;
  await open(page, source);
  const live = page.locator('[data-slot="0"]'), reading = page.locator('[data-slot="1"]');
  for (const id of ids) {
    await expect(live.locator('.cm-blockid', { hasText: id })).toHaveCount(0);
    await expect(reading.locator('.cm-content').first()).not.toContainText(id);
    const from = source.indexOf(id);
    await page.evaluate(from => { window.renderHarness.cursor(0, from); window.renderHarness.focus(0); }, from);
    await page.keyboard.press('Shift+ArrowRight');
    expect((await position(page)).selected).toBe('^');
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('^');
    await expect(live.locator('.cm-blockid', { hasText: id })).toHaveCount(1);
  }
  await page.keyboard.type('X');
  await page.evaluate(() => window.renderHarness.undo(0));
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(length => { window.renderHarness.cursor(0, length); window.renderHarness.focus(0); }, source.length);
  await page.keyboard.type('!');
  await page.evaluate(() => window.renderHarness.save(0));
  expect(await page.evaluate(() => window.renderHarness.writes.at(-1))).toBe(source + '!');
  await page.evaluate(() => window.renderHarness.undo(0));
  await page.evaluate(() => window.renderHarness.save(0));
  expect(await page.evaluate(() => window.renderHarness.writes.at(-1))).toBe(source);
  await page.evaluate(source => window.renderHarness.reset(source), source);
  for (const id of ids) await expect(live.locator('.cm-blockid', { hasText: id })).toHaveCount(0);
});

test('selecting inline hidden syntax keeps it visible and copies the same source', async ({ page }) => {
  const snippets = ['**bold**', '[label](https://example.com)', '[[Note|alias]]', '%%comment%%', '<u>text</u>', '&amp;'];
  const source = 'Above abc\n\n' + snippets.join(' and ') + '\n\nBelow xyz';
  await open(page, source);
  for (const snippet of snippets) {
    const from = source.indexOf(snippet) + 1;
    await page.evaluate(from => { window.renderHarness.cursor(0, from); window.renderHarness.focus(0); }, from);
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.locator('[data-slot="0"] .cm-content')).toContainText(snippet);
    const result = await page.evaluate(() => {
      const view = window.renderHarness.view(0)!, data = new DataTransfer();
      view.contentDOM.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }));
      return { dom: window.getSelection()?.toString(), copied: data.getData('text/plain') };
    });
    expect(result).toEqual({ dom: source.slice(from, from + 1), copied: source.slice(from, from + 1) });
  }
});

test('mouse dragging selects visible block ID text without concealing it', async ({ page }) => {
  const source = 'Above abc\n\nContent ^eq-example\n\nBelow xyz';
  await open(page, source);
  const id = page.locator('[data-slot="0"] .cm-blockid');
  await page.evaluate(pos => window.renderHarness.cursor(0, pos), source.indexOf('Content'));
  const box = await id.boundingBox(); expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 1, box!.y + box!.height / 2);
  await page.mouse.down(); await page.mouse.move(box!.x + box!.width - 1, box!.y + box!.height / 2, { steps: 10 }); await page.mouse.up();
  expect((await position(page)).selected.length).toBeGreaterThan(4);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe((await position(page)).selected);
  await expect(id).toHaveText('^eq-example');
});

test('wrapped prose retains CodeMirror visual-line motion before the following formula', async ({ page }) => {
  const source = 'Above ' + 'wrapped words '.repeat(80) + '\n$$\nx+1\n$$\nBelow';
  await open(page, source);
  await page.locator('[data-slot="0"]').evaluate(element => (element as HTMLElement).style.width = '320px');
  for (let i = 0; i < 3; i++) {
    const expected = await page.evaluate(() => { const view = window.renderHarness.view(0)!; return view.moveVertically(view.state.selection.main, true).head; });
    await page.keyboard.press('ArrowDown');
    expect((await position(page)).head).toBe(expected); expect((await position(page)).line).toBe(1);
  }
});

for (const key of ['j', 'gj', 'ArrowDown', 'Shift+ArrowDown']) test(`Vim ${key} enters source using the shared navigation rule`, async ({ page }) => {
  const source = 'Above abc\n$$\nx+1\n$$\n\nBelow xyz';
  await open(page, source, true);
  if (key === 'gj') await page.keyboard.type(key); else await page.keyboard.press(key);
  expect((await position(page)).line).toBe(2);
  await expect(page.locator('[data-slot="0"] .cm-tex-delimiter')).toHaveCount(2);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('Vim Visual selection keeps touched source visible; disabling Vim restores ordinary navigation', async ({ page }) => {
  const source = 'Above abc\n```mermaid\ngraph TD\nA-->B\n```\n\nBelow xyz';
  await open(page, source, true);
  await page.keyboard.press('v'); await page.keyboard.press('j');
  await expect(page.locator('[data-slot="0"] .cm-content')).toContainText('```mermaid');
  expect((await position(page)).selected.length).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { vimEnabled: false } } })));
  await expect(page.locator('[data-slot="0"] .cm-editor')).not.toHaveAttribute('data-vim-mode');
  await page.evaluate(() => { window.renderHarness.cursor(0, 3); window.renderHarness.focus(0); });
  await page.keyboard.press('ArrowDown'); expect((await position(page)).line).toBe(6);
});

test('Vim counted and upward motions traverse source without getting stuck', async ({ page }) => {
  const source = 'Above abc\n$$\nx+1\n$$\n\nBelow xyz';
  await open(page, source, true);
  await page.keyboard.type('2j'); expect((await position(page)).line).toBe(3);
  await page.evaluate(source => window.renderHarness.cursor(0, source.indexOf('\n\nBelow') + 1), source);
  await page.keyboard.press('k'); expect((await position(page)).line).toBe(4);
  await page.keyboard.type('gk'); expect((await position(page)).line).toBe(3);
  await page.keyboard.type('gg'); await page.keyboard.press('k'); expect((await position(page)).head).toBe(0);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('reading mode, composition and explicitly folded bodies retain their own navigation', async ({ page }) => {
  const source = 'Above abc\n$$\nx+1\n$$\n\nBelow xyz';
  await open(page, source);
  const status = await page.evaluate(async () => {
    const { sourceBlockCursor } = await import('/src/lib/sourceNavigation.ts');
    const view = window.renderHarness.view(0)!;
    const start = view.state.selection.main, visual = view.moveVertically(start, true);
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    const during = sourceBlockCursor(view, start, true, visual).head;
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    return { during, visual: visual.head };
  });
  expect(status.during).toBe(status.visual);
  await page.evaluate(() => window.renderHarness.mode(0, 'reading'));
  await expect(page.locator('[data-slot="0"] .cm-content').first()).toHaveAttribute('contenteditable', 'false');
  expect(await page.evaluate(async () => {
    const { sourceBlockCursor } = await import('/src/lib/sourceNavigation.ts');
    const view = window.renderHarness.view(0)!, start = view.state.selection.main, visual = view.moveVertically(start, true);
    return sourceBlockCursor(view, start, true, visual).head === visual.head;
  })).toBe(true);
  const folded = 'Above abc\n\n> [!tip]- Folded\n> hidden body\n\nBelow xyz';
  await page.evaluate(source => window.renderHarness.reset(source), folded);
  await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(folded);
  await page.evaluate(() => { window.renderHarness.cursor(0, 3); window.renderHarness.focus(0); });
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await expect(page.locator('[data-slot="0"] .cm-content')).not.toContainText('hidden body');
  await expect(page.locator('[data-slot="0"] .cm-callout-fold')).toHaveAttribute('aria-expanded', 'false');
});

test('registered code renderers enter source through the same keyboard and selection rules', async ({ page }) => {
  const source = 'Above abc\n```navigation-fixture\nraw body\n```\n\nBelow xyz';
  await open(page, source);
  await page.evaluate(async () => {
    const { Component } = await import('/src/lib/shale/events.ts');
    const { registerCodeProcessor } = await import('/src/lib/shale/markdown.ts');
    const { renderContext } = await import('/src/lib/renderContext.ts');
    const { Prec, StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const owner = new Component(); await owner.load();
    registerCodeProcessor(owner, 'navigation-fixture', (_source: string, host: HTMLElement) => { host.textContent = 'Rendered code output'; });
    const view = window.renderHarness.view(0)!;
    view.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(renderContext.of({ ...view.state.facet(renderContext), allowPlugins: true }))) });
    (window as any).stopCodeNavigation = () => owner.unload();
  });
  const host = page.locator('[data-slot="0"]');
  await expect(host).toContainText('Rendered code output');
  await page.keyboard.press('Shift+ArrowDown');
  await expect(host).toContainText('```navigation-fixture');
  await expect(host).not.toContainText('Rendered code output');
  await page.evaluate(() => (window as any).stopCodeNavigation());
});

test('multiline hidden comments also reveal when entered from the adjacent line', async ({ page }) => {
  const source = 'Above abc\n%%\nhidden comment\n%%\n\nBelow xyz';
  await open(page, source);
  const content = page.locator('[data-slot="0"] .cm-content');
  await expect(content).not.toContainText('hidden comment');
  await page.keyboard.press('ArrowDown'); expect((await position(page)).line).toBe(2);
  await expect(content).toContainText('hidden comment');
  await page.evaluate(() => { window.renderHarness.cursor(0, 3); window.renderHarness.focus(0); });
  await page.keyboard.press('Shift+ArrowDown'); expect((await position(page)).line).toBe(2);
  await expect(content).toContainText('hidden comment');
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});

test('counted Vim motions and signed numbers agree across wraps, folds, tables and formula source', async ({ page }) => {
  await open(page, 'test\nsecond', true);
  const long = '自动换行'.repeat(70);
  for (const [block, target] of [
    ['plain\n\ntext', 8], [long, 8], ['$$\nx+1\n$$', 8], ['%%\nhidden\n%%', 8],
    [long + '\n\n> [!note]- hello\n> body\n> body', 10],
    [long + '\n\n| a | b |\n| -- | -- |\n| 1 | 2 |', 11],
  ] as const) {
    const text = ['start', '', block, '', ...Array.from({ length: 15 }, (_, i) => 'more data ' + i)].join('\n');
    await page.evaluate(text => {
      window.renderHarness.reset(text);
      window.dispatchEvent(new CustomEvent('settings-changed', {
        detail: { ui: { lineNumbers: 'relative', vimEnabled: true, vimInputMethod: false } },
      }));
    }, text);
    await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(text);
    const view = page.locator('[data-slot="0"] .cm-editor').first();
    await expect(view).toHaveAttribute('data-vim-mode', 'normal');
    await page.evaluate(() => { window.renderHarness.cursor(0, 0); window.renderHarness.focus(0); });
    await expect(page.locator('[data-render-pending]')).toHaveCount(0);
    const targetText = text.split('\n')[target - 1];
    const gutter = view.locator('.cm-lineNumbers .cm-gutterElement');
    await expect(gutter.filter({ hasText: /^\+7$/ })).toHaveCount(1);
    await page.keyboard.type('7j');
    expect((await position(page)).line).toBe(target);
    await expect(view.locator('.cm-activeLineGutter')).toHaveText(String(target));
    await expect(view.locator('.cm-line').filter({ hasText: targetText }).first()).toBeVisible();
    await page.keyboard.type('7k');
    expect((await position(page)).line).toBe(1);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(text);
  }
});

test('Vim display motions follow screen rows and :normal runs a counted motion', async ({ page }) => {
  const text = ['first', '正文'.repeat(300), ...Array(14).fill('short')].join('\n');
  await open(page, text, true);
  await page.keyboard.type('7gj');
  expect((await position(page)).line).toBe(2);
  await page.keyboard.type('7gk');
  expect((await position(page)).line).toBe(1);
  await page.keyboard.type('10G');
  await page.keyboard.press(':');
  const panel = page.locator('[data-slot="0"] .cm-vim-panel input');
  await expect(panel).toBeFocused();
  await panel.fill('normal 7k'); await panel.press('Enter');
  expect((await position(page)).line).toBe(3);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(text);
});

test('a folded heading is one Vim line and its nested folds never count twice', async ({ page }) => {
  const text = ['first', 'wrapped '.repeat(96), '# Outer', '> [!note]- inner', '> hidden', '# Next',
    'line 7', 'line 8', 'line 9', 'line 10', 'line 11', 'line 12'].join('\n');
  await open(page, text, true);
  const pane = page.locator('[data-slot="0"]');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', {
    detail: { ui: { lineNumbers: 'relative', vimEnabled: true, vimInputMethod: false } },
  })));
  await pane.getByRole('button', { name: '折叠标题章节' }).first().click();
  await page.evaluate(() => { window.renderHarness.cursor(0, 0); window.renderHarness.focus(0); });
  const label = pane.locator('.cm-lineNumbers .cm-gutterElement');
  const numbers = () => label.evaluateAll(els => els.filter(el => (el as HTMLElement).style.visibility !== 'hidden').map(el => el.textContent));
  await expect.poll(numbers).toEqual(['1', '+1', '+2', '+3', '+4', '+5', '+6', '+7', '+8', '+9']);
  await page.keyboard.type('7j');
  expect((await position(page)).line).toBe(10);
  await expect.poll(numbers).toEqual(['−7', '−6', '−5', '−4', '−3', '−2', '−1', '10', '+1', '+2']);
  await page.keyboard.type('7k');
  expect((await position(page)).line).toBe(1);
  await pane.getByRole('button', { name: '展开标题章节' }).first().click();
  await expect.poll(numbers).toHaveLength(11);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(text);
});

const grid = 'Top\n\n| A | B | C |\n| --- | :---: | ---: |\n| X | Y | Z |\n| M | N | O |\n\nEnd';
const cell = (page: Page, slot: number, r: number, c: number) => page.locator('[data-slot="' + slot + '"] .cm-table tr')
  .nth(r).locator('.cm-cell-edit').nth(c);
async function openGrid(page: Page, vim: boolean, text = grid) {
  await open(page, 'first\nsecond', vim);
  await page.evaluate(text => window.renderHarness.reset(text), text);
  await expect(cell(page, 0, 2, 2).locator('.cm-content')).toHaveText('O');
  await page.evaluate(() => { window.renderHarness.cursor(0, 4); window.renderHarness.focus(0); });
}
const typing = (page: Page, r: number, c: number) => expect(cell(page, 0, r, c).locator('.cm-content[contenteditable=true]')).toBeFocused();
async function readerAt(page: Page, slot: number, r: number, c: number) {
  await expect.poll(() => cell(page, slot, r, c).evaluate(el => {
    const root = el.closest('.cm-scroller')!, rect = root.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const x = parseFloat((root as HTMLElement).style.getPropertyValue('--reader-x')) + rect.left - root.scrollLeft;
    const y = parseFloat((root as HTMLElement).style.getPropertyValue('--reader-y')) + rect.top - root.scrollTop;
    return root.hasAttribute('data-reader-cursor') && x >= box.left && x < box.right && y >= box.top && y < box.bottom;
  })).toBe(true);
}
for (const vim of [false, true]) test('table arrows preserve draft and exit in Insert, Vim=' + vim, async ({page}) => {
  await openGrid(page, vim);
  if (vim) await page.keyboard.press('i');
  await page.keyboard.press('ArrowDown'); await typing(page, 0, 0);
  await page.keyboard.type('jk');
  await page.keyboard.press('ArrowDown'); await typing(page, 1, 0);
  await expect(cell(page, 0, 0, 0).locator('.cm-content')).toHaveText('jkA');
  await page.keyboard.press('ArrowRight'); await typing(page, 1, 0);
  await page.keyboard.press('ArrowRight'); await typing(page, 1, 1);
  await page.keyboard.press('ArrowLeft'); await typing(page, 1, 0);
  await page.keyboard.press('ArrowDown'); await typing(page, 2, 0);
  await page.keyboard.type('abc');
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await position(page)).line).toBe(7);
  await page.keyboard.press('ArrowUp'); await typing(page, 2, 0);
  await page.keyboard.press('ArrowUp'); await typing(page, 1, 0);
  await page.keyboard.press('ArrowUp'); await typing(page, 0, 0);
  await page.keyboard.press('ArrowUp'); await expect.poll(async () => (await position(page)).line).toBe(2);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toContain('abcM');
});
for (const slot of [0, 1]) test('Vim cell and wrapped screen rows in slot ' + slot, async ({page}) => {
  await openGrid(page, true, grid.replace(' X ', ' ' + '测试'.repeat(65) + ' '));
  await page.evaluate(slot => { window.renderHarness.cursor(slot, 4); window.renderHarness.focus(slot); }, slot);
  await page.keyboard.press('j'); await readerAt(page, slot, 0, 0);
  await page.keyboard.press('l'); await readerAt(page, slot, 0, 1);
  await page.keyboard.press('j'); await readerAt(page, slot, 1, 1);
  await page.keyboard.press('h'); await readerAt(page, slot, 1, 0);
  await page.keyboard.press('0');
  const y = () => page.locator('[data-slot="' + slot + '"] .cm-scroller').first().evaluate(el => parseFloat(el.style.getPropertyValue('--reader-y')));
  const start = await y();
  await page.keyboard.press('j'); await readerAt(page, slot, 1, 0);
  expect(await y()).toBeGreaterThan(start);
  await page.keyboard.press('k'); await readerAt(page, slot, 1, 0);
  expect(await y()).toBeCloseTo(start, 0);
  if (slot === 0) {
    await page.keyboard.press('i'); await typing(page, 1, 0);
    await page.keyboard.press('ArrowDown'); await typing(page, 1, 0);
    await page.keyboard.press('Escape'); await readerAt(page, slot, 1, 0);
  } else {
    await page.keyboard.type('idpx');
    await expect(page.locator('[data-slot="1"] [contenteditable=true]')).toHaveCount(0);
  }
});
for (const [key, r, c, rr, cc, expected] of [
  ['Backspace',1,0,1,2,grid.replace('| X | Y | Z |','|  |  |  |')],
  ['Delete',1,2,1,0,grid.replace('| X | Y | Z |\n','')],
  ['Delete',0,1,2,2,'Top\n\n| A |\n| --- |\n| X |\n| M |\n\nEnd'],
  ['Delete',0,0,0,2,grid.replace('| A | B | C |','| X | Y | Z |').replace('| X | Y | Z |\n| M','| M')],
  ['Delete',0,0,2,2,'Top\n\n\n\nEnd'],
  ['Delete',1,1,2,2,grid.replace(' Y | Z ', '  |  ').replace(' N | O ', '  |  ')],
] as const) test('table ' + key + ' selection ' + [r,c,rr,cc], async ({page}) => {
  await openGrid(page, false);
  const box = await cell(page,0,r,c).boundingBox(), end = await cell(page,0,rr,cc).boundingBox();
  await page.mouse.move(box!.x + box!.width/2, box!.y + box!.height/2); await page.mouse.down();
  await page.mouse.move(end!.x + end!.width/2, end!.y + end!.height/2,{steps:5}); await page.mouse.up();
  await expect(page.locator('.cm-cell-selected')).toHaveCount((Math.abs(rr-r)+1)*(Math.abs(cc-c)+1));
  await page.keyboard.press(key);
  const source = () => page.evaluate(() => window.renderHarness.source(0));
  await expect.poll(source).toBe(expected);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(source).toBe(grid);
});

test('source mode keeps pipe and delimiter lines for Vim and Insert', async ({page}) => {
  await openGrid(page, true);
  await page.evaluate(() => window.renderHarness.mode(0, 'source'));
  await expect(page.locator('[data-slot="0"] .cm-table')).toHaveCount(0);
  await page.keyboard.press('j'); expect((await position(page)).line).toBe(3);
  await page.keyboard.press('i'); await page.keyboard.press('ArrowDown'); expect((await position(page)).line).toBe(4);
});

test('ordinary text editing in a cell keeps directional deletion', async ({page}) => {
  await openGrid(page, true, grid.replace(' X ', ' abc '));
  await page.keyboard.press('i'); await page.keyboard.press('ArrowDown'); await typing(page,0,0);
  await page.keyboard.press('ArrowDown'); await typing(page,1,0);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Backspace');
  await expect(cell(page,0,1,0).locator('.cm-content')).toHaveText('bc');
  await page.keyboard.press('Delete');
  await expect(cell(page,0,1,0).locator('.cm-content')).toHaveText('c');
});

test('rendered line break inside a cell precedes the next row', async ({page}) => {
  await openGrid(page, true, grid.replace(' X ', ' one<br>two '));
  for (const key of ['j','j','j']) await page.keyboard.press(key);
  await readerAt(page,0,1,0);
  await page.keyboard.press('j'); await readerAt(page,0,2,0);
  await page.keyboard.press('k'); await readerAt(page,0,1,0);
  await page.keyboard.press('k'); await readerAt(page,0,1,0);
  await page.keyboard.press('k'); await readerAt(page,0,0,0);
});

test('standalone block IDs consume zero height until the caret enters the line', async ({page}) => {
  const source = 'above\n^block-id\nbelow';
  await open(page, source);
  const height = (slot:number) => page.evaluate(slot => window.renderHarness.view(slot)!.lineBlockAt(7).height, slot);
  for (const slot of [0,1]) await expect.poll(() => height(slot)).toBe(0);
  await page.evaluate(() => window.renderHarness.cursor(0, 8));
  await expect.poll(() => height(0)).toBeGreaterThan(0);
  await expect(page.locator('[data-slot="0"] .cm-blockid')).toHaveText('^block-id');
  await page.evaluate(() => window.renderHarness.cursor(0, 0));
  await expect.poll(() => height(0)).toBe(0);
});
