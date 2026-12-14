import { expect, test } from './test';

const snippets = String.raw`[{trigger: />\s?th/, replacement: "> [!think]- ", options: "tA"}]`;
test.beforeEach(async ({ page }) => {
  await page.route('**/api/writing', route => route.fulfill({ json: {
    version: 1, latex: { loadSnippetsFromFile: false, loadSnippetVariablesFromFile: false, snippets, snippetVariables: '{}' },
    linter: {}, hotkeys: {},
  } }));
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { ensureWriting } = await import('/src/lib/writing/config.ts');
    await ensureWriting(); window.renderHarness.reset('before\n\n');
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('before\n\n');
  await page.evaluate(async () => {
    window.renderHarness.cursor(0, 8); window.renderHarness.focus(0);
    const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
    const { nativeWritingExtensions } = await import('/src/lib/writing/extensions.ts');
    window.renderHarness.view(0)!.dispatch({ effects: StateEffect.appendConfig.of(nativeWritingExtensions()) });
  });
});
for (const action of ['command', 'typing']) {
  for (const input of ['snippet', 'Chinese', 'missing-end']) {
    test(action + ' quote followed by ' + input, async ({ page }) => {
      const source = () => page.evaluate(() => window.renderHarness.source(0));
      const prefix = page.locator('[data-slot="0"] .cm-quote-prefix');
      const content = page.locator('[data-slot="0"] .cm-content').first();
      if (input === 'missing-end') {
        await content.dispatchEvent('compositionstart');
        await page.keyboard.insertText('x');
        await page.keyboard.press('Backspace');
      }
      if (action === 'command') await page.evaluate(async () => {
        const { toggleLineStyle } = await import('/src/lib/editorCommands.ts');
        toggleLineStyle(window.renderHarness.view(0)!, 'quote');
      });
      else await page.keyboard.type('> ');
      expect(await source()).toBe('before\n\n> ');
      await expect(prefix).toHaveText('> ');
      await expect(prefix).not.toHaveClass(/is-revealed/);
      if (input === 'Chinese') {
        const cdp = await page.context().newCDPSession(page);
        for (const text of ['n', 'ni', 'nihao']) {
          await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
          await page.waitForTimeout(100);
          expect(await content.evaluate(() => {
            const node = document.getSelection()?.anchorNode?.parentElement;
            return node && getComputedStyle(node).color;
          })).not.toBe('rgba(0, 0, 0, 0)');
          expect(await source()).toBe('before\n\n> ' + text);
        }
        await cdp.send('Input.insertText', { text: '你好' });
        await expect.poll(source).toBe('before\n\n> 你好');
        await expect.poll(() => prefix.textContent()).toBe('> ');
      } else {
        await page.keyboard.type('th');
        expect(await source()).toBe('before\n\n> [!think]- ');
      }
    });
  }
}

for (const line of ['> > ', '> [!tip]+ Title\n> ', '> [!tip]+ Title\n> body', '> [!tip]+ Title', '> [!think]- ', '```text\ncode\n```', '> paragraph']) {
  test('multi-step preedit stays connected in ' + line, async ({ page }) => {
    const pos = line.endsWith('```') ? line.indexOf('code') + 4 : line.length;
    await page.evaluate(({ line, pos }) => {
      const view = window.renderHarness.view(0)!;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: line }, selection: { anchor: pos } });
    }, { line, pos });
    const cdp = await page.context().newCDPSession(page);
    const source = () => page.evaluate(() => window.renderHarness.source(0));
    const expected = (text: string) => line.slice(0, pos) + text + line.slice(pos);
    for (const text of ['n', 'ni', 'nihao']) {
      await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      await page.waitForTimeout(100);
      expect(await source()).toBe(expected(text));
    }
    await cdp.send('Input.insertText', { text: '你好' });
    await expect.poll(source).toBe(expected('你好'));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+z' : 'Control+z');
    await expect.poll(source).toBe(line);
  });
}
