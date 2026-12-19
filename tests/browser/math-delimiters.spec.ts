import { test, expect } from './test';
import { resolve } from 'node:path';

const formula = String.raw`\(\boxed{x}\) 与 \[x+1\]、$\boxed{x}$ 与 $$x+1$$`;
test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
});

for (const prefix of ['', '> ', '- ', '> [!tip] ', '> [!tip] Title\n> ', '![[note]]']) {
  test('TeX and dollar pairs render identically in ' + (prefix || 'prose'), async ({ page }) => {
    const embedded = prefix === '![[note]]';
    const raw = prefix + (embedded ? '' : formula) + '\n\nend';
    await page.evaluate(({ raw, formula }) => {
      window.renderHarness.notes({ 'note.md': formula });
      window.renderHarness.reset(raw);
    }, { raw, formula });
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(raw);
    await page.evaluate(pos => window.renderHarness.cursor(0, pos), raw.length);
    for (const slot of [0, 1]) {
      const root = page.locator('[data-slot="' + slot + '"]');
      await expect(root.locator('.math-inline [data-mathjax-version]')).toHaveCount(2);
      await expect(root.locator('.math-block [data-mathjax-version]')).toHaveCount(2);
      await expect(root.locator('[data-mml-node="merror"]')).toHaveCount(0);
    }
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(raw);
    if (embedded) expect(await page.evaluate(() => window.renderHarness.noteSource('note.md'))).toBe(formula);
  });
}

test('Agent Page saved and streaming answer fragments render TeX with original delimiters', async ({ page }) => {
  const result = await page.evaluate(async ({ formula, core }) => {
    const { mountMarkdownFragment } = await import('/src/components/MarkdownFragment.tsx');
    const { contextOf, nonExecutingContext } = await import('/src/lib/renderContext.ts');
    const { DocumentSession, newAgentPage, appendAgentMessage, agentPage, equationContext, streamingAnswer } = await import(core);
    const doc = new DocumentSession('Agent.md', newAgentPage(), '', async () => ({}));
    doc.edit(doc.snapshot.version, [appendAgentMessage(doc.analysis, 'assistant', formula)]);
    const message = agentPage(doc.analysis).messages[0];
    const context = nonExecutingContext(contextOf(window.renderHarness.view(0)!));
    for (const answerMode of ['saved', 'preview'] as const) {
      const node = document.createElement('div');
      node.id = answerMode; document.body.prepend(node);
      mountMarkdownFragment(node, answerMode === 'saved' ? message.text : streamingAnswer(formula), {
        id: message.id, mode: 'reading', context: { ...context, answerMode, agentHtmlPreview: true, allowBlockEffects: false },
        ...(answerMode === 'saved' ? { equations: equationContext(doc.analysis, message.from),
          mathSource: { model: doc.analysis, from: message.from }, sourceFrom: message.from } : {}),
      });
    }
    return message.text;
  }, { formula, core: '/@fs/' + resolve('packages/markdown-core/dist/index.js') });
  expect(result.trim()).toBe(formula);
  for (const id of ['saved', 'preview']) {
    await expect(page.locator('#' + id + ' .math-inline [data-mathjax-version]')).toHaveCount(2);
    await expect(page.locator('#' + id + ' .math-block [data-mathjax-version]')).toHaveCount(2);
  }
});
