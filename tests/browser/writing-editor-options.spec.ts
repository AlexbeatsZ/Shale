import { test, expect } from './test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/settings/', route => route.fulfill({ json: { ui: { lineNumbers: 'off' } } }));
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
});

test('Option digits turn inline-math prose into headings, change levels, clear and undo without touching display math', async ({ page }) => {
  const source = 'Wigner 的 $2k+1$ 规则\n\n$$\nx \\tag{1}\n$$\n\nplain';
  await page.route('**/api/settings/hotkeys', route => route.fulfill({ json: { version: 1, bindings: Object.fromEntries(Array.from({ length: 8 }, (_, level) => ['editor:set-heading-' + level, [{ modifiers: ['Alt'], key: String(level) }]])), platforms: {} } }));
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const { sharedApp } = await load('/src/lib/plugins.ts');
    const { useStore } = await load('/src/lib/store.ts');
    const { refreshHotkeys } = await load('/src/lib/search.ts');
    await refreshHotkeys();
    useStore.setState(s => ({ panes: { ...s.panes, main: { ...s.panes.main, path: 'a.md', tabId: 'a.md' } } }));
    window.addEventListener('keydown', event => {
      if (sharedApp.commands.dispatchHotkey(event)) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    window.renderHarness.cursor(0, 9); window.renderHarness.focus(0);
  });
  await page.keyboard.press('Alt+2');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('## ' + source);
  await page.keyboard.press('Alt+7');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('####### ' + source);
  await page.keyboard.press('Alt+0');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('####### ' + source);
  await page.evaluate(() => {
    const text = window.renderHarness.source(0);
    window.renderHarness.cursor(0, text.indexOf('x \\tag'));
  });
  await page.keyboard.press('Alt+3');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('####### ' + source);
});

test('absolute and relative gutters follow the cursor, edits, view modes and saved settings', async ({ page }) => {
  const source = 'first\nsecond\nthird\nfourth\nfifth';
  await page.evaluate(source => window.renderHarness.reset(source), source);
  const gutter = page.locator('[data-slot="0"] .cm-lineNumbers');
  const numbers = () => gutter.locator('.cm-gutterElement').evaluateAll(elements => elements
    .filter(element => !(element as HTMLElement).style.visibility.includes('hidden')).map(element => element.textContent));
  await expect(gutter).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { lineNumbers: 'absolute' } } })));
  await expect.poll(numbers).toEqual(['1', '2', '3', '4', '5']);
  await expect(page.locator('[data-slot="1"] .cm-lineNumbers')).toHaveCount(0);
  await page.evaluate(() => {
    window.renderHarness.cursor(0, 'first\nsecond\n'.length);
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { lineNumbers: 'relative' } } }));
  });
  await expect.poll(numbers).toEqual(['−2', '−1', '0', '+1', '+2']);
  await page.evaluate(() => window.renderHarness.cursor(0, 0));
  await expect.poll(numbers).toEqual(['0', '+1', '+2', '+3', '+4']);
  await page.evaluate(() => window.renderHarness.edit(0, [{ from: 0, insert: 'new\n' }]));
  await expect.poll(numbers).toEqual(['0', '+1', '+2', '+3', '+4', '+5']);
  await page.evaluate(() => window.renderHarness.cursor(0, 4));
  await expect.poll(numbers).toEqual(['−1', '0', '+1', '+2', '+3', '+4']);
  await page.evaluate(() => window.renderHarness.mode(0, 'reading'));
  await expect(gutter).toHaveCount(0);
  await page.evaluate(() => window.renderHarness.mode(0, 'source'));
  await expect.poll(numbers).toEqual(['−1', '0', '+1', '+2', '+3', '+4']);
  expect(await page.evaluate(() => window.renderHarness.source(0))).toBe('new\n' + source);
  await page.screenshot({ path: test.info().outputPath('relative-line-numbers.png') });
});

test('numbers stay beside the body in wide and narrow panes, including wrapped lines', async ({ page }) => {
  const note = ['正文', '这是一段会自动折行的正文。'.repeat(12), '第三行', '第四行', '第五行'].join('\n');
  await page.evaluate(note => window.renderHarness.reset(note), note);
  const pane = page.locator('[data-slot="0"]');
  await expect(pane.locator('.cm-line').first()).toHaveText('正文');
  await page.evaluate(() => window.renderHarness.closeSecondary());
  for (const width of [1200, 360]) {
    await pane.evaluate((el, value) => { el.style.width = value + 'px'; }, width);
    for (const style of ['absolute', 'relative']) {
      await page.evaluate(style => {
        window.renderHarness.cursor(0, 0, window.renderHarness.source(0).indexOf('第三行'));
        window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { lineNumbers: style } } }));
      }, style);
      await expect.poll(() => pane.evaluate(el => {
        const lines = el.querySelectorAll('.cm-line');
        const range = document.createRange();
        return [...el.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')]
          .filter(n => n.style.visibility !== 'hidden').map((n, i) => {
            range.selectNodeContents(n);
            const num = range.getBoundingClientRect();
            range.selectNodeContents(lines[i]);
            const row = range.getClientRects()[0];
            return [n.textContent, Math.round(row.left - num.right), Math.abs(row.top - num.top) < 4];
          });
      })).toEqual((style === 'absolute' ? ['1', '2', '3', '4', '5'] : ['−2', '−1', '0', '+1', '+2']).map(n => [n, 42, true]));
    }
  }
});

test('numbers form one column left of the heading label and clickable folds', async ({ page }) => {
  await page.evaluate(() => window.renderHarness.reset('# Section\n\n- parent\n  - child\n\nlast line'));
  const pane = page.locator('[data-slot="0"]');
  await expect(pane.locator('.cm-heading-label')).toBeVisible();
  await pane.evaluate(el => { el.style.width = '360px'; });
  await page.evaluate(() => {
    window.renderHarness.cursor(0, window.renderHarness.source(0).length);
    window.dispatchEvent(new CustomEvent('settings-changed', { detail: { ui: { lineNumbers: 'relative' } } }));
  });
  await expect(pane.locator('.cm-lineNumbers')).toBeVisible();
  await expect.poll(() => pane.evaluate(el => {
    const gutter = el.querySelector('.cm-gutters')!.getBoundingClientRect();
    const body = el.querySelector('.cm-line')!.getBoundingClientRect().left;
    const items = [...el.querySelectorAll('.cm-heading-label, .cm-list-fold')];
    const number = el.querySelector('.cm-heading-number');
    if (!number) return false;
    const label = el.querySelector('.cm-heading-label')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(number);
    const num = range.getBoundingClientRect();
    if (Math.abs(label.top + label.height / 2 - num.top - num.height / 2) > 4) return false;
    const rows = [...el.querySelectorAll<HTMLElement>('.cm-lineNumbers .cm-gutterElement')];
    if (!rows.filter(row => row.style.visibility !== 'hidden').every(row => {
      range.selectNodeContents(row);
      return Math.abs(range.getBoundingClientRect().right - num.right) < 1;
    })) return false;
    const button = el.querySelector('.cm-heading-controls .cm-list-fold')!.getBoundingClientRect();
    if (label.right > button.left || body - button.right > 5) return false;
    return items.length === 3 && items.every(item => {
      const box = item.getBoundingClientRect();
      return box.left >= gutter.right && box.right <= body;
    });
  })).toBe(true);
  await pane.locator('.cm-line').first().hover();
  await pane.screenshot({ path: test.info().outputPath('numbered-folds.png') });
  for (const target of ['列表项', '标题章节']) {
    await pane.getByRole('button', { name: '折叠' + target }).click();
    await pane.getByRole('button', { name: '展开' + target }).click();
    await expect(pane.locator('.cm-content')).toContainText('child');
  }
});

test('pasting formula source into code stays literal and the paste cleanup has an independent opt-out', async ({ page }) => {
  const paste = () => page.evaluate(() => {
    const data = new DataTransfer(); data.setData('text/plain', String.raw`$$x \tag{1}$$`);
    document.querySelector('[data-slot="0"] .cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return window.renderHarness.source(0);
  });
  await page.evaluate(() => window.renderHarness.reset('```tex\n\n```'));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('```tex\n\n```');
  await page.evaluate(() => window.renderHarness.cursor(0, 7));
  expect(await paste()).toBe('```tex\n$$x \\tag{1}$$\n```');
  await page.route('**/api/writing', route => route.fulfill({ json: {
    version: 1, latex: { snippets: '[]', snippetVariables: '{}', loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false },
    linter: { ruleConfigs: { 'remove-math-tags-on-paste': { enabled: false } } }, hotkeys: {},
  } }));
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    await (await load('/src/lib/writing/config.ts')).refreshWriting(true);
    window.renderHarness.reset('');
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  expect(await paste()).toBe(String.raw`$$x \tag{1}$$`);
});

test('native and menu paste clean tags once, preserve copy output and support one-step undo', async ({ page }) => {
  const source = String.raw`$$x \tag{1} \label{eq:x}$$`;
  await page.evaluate(source => window.renderHarness.reset(source, false), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  const result = await page.evaluate(() => {
    window.renderHarness.cursor(0, 0, window.renderHarness.source(0).length);
    const data = new DataTransfer();
    document.querySelector('[data-slot="0"] .cm-content')!.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    window.renderHarness.cursor(0, window.renderHarness.source(0).length);
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    document.querySelector('[data-slot="0"] .cm-content')!.dispatchEvent(event);
    return { copied: data.getData('text/plain'), after: window.renderHarness.source(0), prevented: event.defaultPrevented };
  });
  expect(result).toEqual({ copied: source, after: source + String.raw`$$x \label{eq:x}$$`, prevented: true });
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(async () => {
    await navigator.clipboard.writeText(String.raw`\[y \tag*{\text{A {B}}}\]`);
    window.renderHarness.cursor(0, window.renderHarness.source(0).length);
    window.renderHarness.focus(0);
  });
  await page.keyboard.press('Control+v');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source + String.raw`\[y\]`);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
});


test('heading and list commands replace each other including task markers and retain one-step undo', async ({ page }) => {
  const source = '- bullet\n1. ordered\n  - [x] task\n####### body\n\n```md\n- literal\n```\n\n$$\n- formula\n$$';
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  const converted = '####### bullet\n####### ordered\n  ####### task\n####### body\n####### \n```md\n- literal\n```\n####### \n$$\n- formula\n$$';
  await page.evaluate(async () => {
    const { toggleLineStyle } = await import('/src/lib/editorCommands.ts');
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    window.renderHarness.cursor(0, 0, window.renderHarness.source(0).length); window.renderHarness.focus(0);
    toggleLineStyle(getActiveEditor()!, 7);
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(converted);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  for (const [input, style, result] of [
    ['####### title', 'bullet', '- title'],
    ['## title', 'ordered', '1. title'],
    ['> - [ ] item', 7, '> ####### item'],
    ['- ## stacked', 2, '## stacked'],
  ] as const) {
    await page.evaluate(input => window.renderHarness.reset(input), input);
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(input);
    await page.evaluate(async style => {
      const { toggleLineStyle } = await import('/src/lib/editorCommands.ts');
      const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
      window.renderHarness.focus(0); toggleLineStyle(getActiveEditor()!, style);
    }, style);
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(result);
  }
});
