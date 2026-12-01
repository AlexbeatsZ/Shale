import { expect, test } from './test';
import { splitMatrix, oneLineMatrix } from '../fixtures/split-display-matrix.json';

const tex = String.raw`\begin{aligned}
\Delta G=t_-\big[
&\mu_{\ce{H+},1}+\mu_{\ce{Cl-},1}\\
&-\mu_{\ce{H+},2}-\mu_{\ce{Cl-},2}\big]
\end{aligned}`;

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
});

test('quoting prose and aligned formulas then typing a tip header retains every prefix through undo and reopen', async ({ page }) => {
  const original = 'before\n\n$$' + tex + '$$\n\nafter';
  await page.evaluate(source => window.renderHarness.reset(source), original);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(original);
  await page.evaluate(async () => {
    const { toggleLineStyle } = await import('/src/lib/editorCommands.ts');
    const view = window.renderHarness.view(0)!;
    window.renderHarness.cursor(0, 0, window.renderHarness.source(0).length);
    toggleLineStyle(view, 'quote');
  });
  const quoted = original.split('\n').map(line => '> ' + line).join('\n');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(quoted);
  await page.evaluate(() => { window.renderHarness.cursor(0, 0); window.renderHarness.focus(0); });
  await page.keyboard.insertText('> \n');
  await page.evaluate(() => window.renderHarness.cursor(0, 2));
  await page.keyboard.type('[!tip]');
  const callout = '> [!tip]\n' + quoted;
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(callout);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  await expect(page.locator('[data-slot="0"] .md-callout[data-callout="tip"]')).toHaveCount(1);
  await expect(page.locator('[data-slot="0"] .math-block .cm-math-body > mjx-container > svg')).toHaveCount(1);
  for (const mode of ['source', 'live', 'reading', 'live'] as const) {
    await page.evaluate(mode => window.renderHarness.mode(0, mode), mode);
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(callout);
  }
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(quoted);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(original);
});

test('actual clipboard paste normalizes quoted aligned math, caret ends after insertion, one undo restores source', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => window.renderHarness.reset('> > '));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('> > ');
  await page.evaluate(async tex => {
    await navigator.clipboard.writeText('$$' + tex + '$$');
    window.renderHarness.cursor(0, 4); window.renderHarness.focus(0);
  }, tex);
  await page.keyboard.press('Control+v');
  const expected = '> > $$' + tex.replaceAll('\n', ' ') + '$$';
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(expected);
  expect(await page.evaluate(() => window.renderHarness.view(0)!.state.selection.main.head)).toBe(expected.length);
  await page.evaluate(() => window.renderHarness.save(0));
  expect(await page.evaluate(() => window.renderHarness.writes.at(-1))).toBe(expected);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('> > ');
  await page.keyboard.press('Control+Shift+Z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(expected);
  await page.evaluate(source => window.renderHarness.reset(source), expected);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(expected);
  await expect(page.locator('[data-slot="1"] .math-block .cm-math-body > mjx-container > svg')).toHaveCount(1);
});

test('HTML MathML and enhanced-renderer fallback paste preserves source once; glyph-only HTML keeps plain text', async ({ page }) => {
  await page.evaluate(() => window.renderHarness.reset(''));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  const source = await page.evaluate(tex => {
    const html = document.createElement('div');
    const hidden = document.createElement('span'); hidden.dataset.alrHidden = ''; hidden.textContent = 'OLD';
    const host = document.createElement('alr-math'); host.setAttribute('data-alr-tex', tex); host.setAttribute('data-alr-display', 'block');
    host.innerHTML = '<mjx-container><svg><g data-latex="partial"></g></svg></mjx-container><span class="alr-copy">DUPLICATE</span>';
    html.append(hidden, host);
    const data = new DataTransfer(); data.setData('text/plain', 'broken glyphs'); data.setData('text/html', html.innerHTML);
    document.querySelector('[data-slot="0"] .cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return window.renderHarness.source(0);
  }, tex);
  expect(source).toBe('$$' + tex.replaceAll('\n', ' ') + '$$');
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  await page.evaluate(() => {
    const data = new DataTransfer(); data.setData('text/plain', 'fallback'); data.setData('text/html', '<math><mi>x</mi></math>');
    document.querySelector('[data-slot="0"] .cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('fallback');
  await page.evaluate(() => {
    window.renderHarness.cursor(0, 0, window.renderHarness.source(0).length);
    const data = new DataTransfer(); data.setData('text/html', '<b>no formula source</b>');
    document.querySelector('[data-slot="0"] .cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('fallback');
});

test('Markdown formulas keep native controls without browser-userscript copy UI', async ({ page }) => {
  const source = 'intro\n\n> [!tip]\n> $$\n> ' + tex.split('\n').join('\n> ') + '\n> $$\n\nTail';
  await page.evaluate(source => window.renderHarness.reset(source), source);
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(source);
  await page.evaluate(() => window.renderHarness.cursor(0, window.renderHarness.source(0).length));
  const formula = page.locator('[data-slot="1"] .cm-math-rendered.math-block');
  await expect(formula.locator('.cm-math-body > mjx-container > svg')).toHaveCount(1);
  await formula.hover();
  await expect(page.getByRole('button', { name: '复制公式 TeX' })).toHaveCount(0);
  await expect(page.locator('alr-math, [data-alr-runtime]')).toHaveCount(0);
  await page.evaluate(() => {
    const source = window.renderHarness.source(1);
    window.renderHarness.cursor(1, source.indexOf('$$'), source.lastIndexOf('$$') + 2);
  });
  await expect(formula).not.toHaveClass(/cm-math-selected/);
  expect(await page.evaluate(() => window.renderHarness.source(1))).toBe(source);
});

test('actual HTML clipboard uses MathML annotation once and code paste remains literal', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => window.renderHarness.reset(''));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  await page.evaluate(async () => {
    const html = '<p>Value <span class="katex"><span class="katex-mathml"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x_{1}+x_{2}</annotation></semantics></math></span><span class="katex-html">DUPLICATED VISIBLE</span></span>.</p>';
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob(['BROKEN'], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
    window.renderHarness.focus(0);
  });
  await page.keyboard.press('Control+v');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('Value $x_{1}+x_{2}$.');
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  await page.evaluate(() => window.renderHarness.reset('```tex\n\n```'));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('```tex\n\n```');
  await page.evaluate(() => { window.renderHarness.cursor(0, 7); window.renderHarness.focus(0); });
  await page.keyboard.press('Control+v');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('```tex\nBROKEN\n```');
  const fallback = await page.evaluate(async () => {
    const { mathClipboardText } = await import('/src/lib/mathClipboard.ts');
    return [
      mathClipboardText('bad', '<script type="math/tex; mode=display">a_{1}+a_{2}</script>'),
      mathClipboardText('bad', '<math display="block"><semantics><mi>x</mi><annotation encoding="application/x-latex">\\ce{H+}</annotation></semantics></math>'),
      mathClipboardText('unchanged', '<math><mi>x</mi></math>'),
    ];
  });
  expect(fallback).toEqual(['$$a_{1}+a_{2}$$', '$$\\ce{H+}$$', 'unchanged']);
});

test('pasting the reported matrix writes exactly one source line and renders two rows', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => window.renderHarness.reset(''));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
  await page.evaluate(async source => {
    await navigator.clipboard.writeText(source);
    window.renderHarness.focus(0);
  }, splitMatrix);
  await page.keyboard.press('Control+v');
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(oneLineMatrix);
  await page.evaluate(() => window.renderHarness.save(0));
  expect(await page.evaluate(() => window.renderHarness.writes.at(-1))).toBe(oneLineMatrix);
  await expect(page.locator('[data-slot="1"] .math-block mjx-container svg [data-mml-node="mtr"]')).toHaveCount(2);
  await page.evaluate(() => window.renderHarness.undo(0));
  await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe('');
});
