import { test, expect } from './test';

for (const vim of [false, true]) test(`typing keeps the caret and viewport stable in a long note with rendered math: Vim=${vim}`, async ({ page }) => {
  const source = '# 晶体场\n\n' + Array.from({ length: 80 }, (_, i) =>
    `## 段落 ${i}\n\n正文与行内公式 \\(E_g\\), 接着继续解释.\n\n\\[\\boxed{E_i=\\frac{${i}+1}{2}\\Delta}\\]\n\n> [!proof] 证明\n> 推导正文, 包含 $x^2$.\n\n继续写作位置 ${i} sentinel.\n\n`).join('');
  let raw = source;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const { pathname: path } = url;
    if (path === '/api/vault-identity' || path === '/api/writing') return route.fallback();
    if (path === '/api/settings/' || path === '/api/settings') return route.fulfill({ json: { ui: { vimEnabled: vim, vimInputMethod: false } } });
    if (path === '/api/files/content') {
      if (route.request().method() === 'PUT') raw = route.request().postDataJSON().content;
      return route.fulfill({ json: { path: url.searchParams.get('path'), content: raw, revision: 'fixture', vault: 'browser-fixture' } });
    }
    return route.fulfill({ json: { backlinks: [], links: [], types: {}, entries: [], hits: [], matches: [] } });
  });
  await page.goto('/__render-test'); await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { ensureVimSettings } = await import('/src/lib/vimSettings.ts'); await ensureVimSettings();
    await window.renderHarness.workspace('scroll.md');
  });
  const editor = page.locator('.workspace .cm-editor');
  await expect(editor).toHaveCount(1);
  if (vim) await expect(editor).toHaveAttribute('data-vim-mode', 'normal');
  await page.evaluate(async () => {
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts');
    const { EditorView } = await import('/node_modules/.vite/deps/@codemirror_view.js');
    const view = getActiveEditor()!, at = view.state.doc.toString().indexOf('sentinel.', view.state.doc.toString().indexOf('继续写作位置 45'));
    view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) }); view.focus();
  });
  if (vim) { await page.keyboard.press('i'); await expect(editor).toHaveAttribute('data-vim-mode', 'insert'); }
  const snapshot = () => page.evaluate(async () => {
    const { getActiveEditor } = await import('/src/lib/activeEditor.ts'); const view = getActiveEditor()!;
    const caret = view.coordsAtPos(view.state.selection.main.head)!, viewport = view.scrollDOM.getBoundingClientRect();
    return { top: view.scrollDOM.scrollTop, caret: caret.top, viewportTop: viewport.top, viewportBottom: viewport.bottom };
  });
  await expect.poll(async () => { const s = await snapshot(); return s.caret >= s.viewportTop && s.caret < s.viewportBottom; }).toBe(true);
  // Settle async SVG/line measurements before measuring user input displacement.
  await page.waitForTimeout(300);
  const before = await snapshot();
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    await page.keyboard.type(key, { delay: 30 });
    const after = await snapshot();
    expect(after.caret).toBeGreaterThanOrEqual(after.viewportTop);
    expect(after.caret).toBeLessThan(after.viewportBottom);
    expect(Math.abs(after.top - before.top), 'short typing must not push the page down on each key').toBeLessThan(40);
  }
});
