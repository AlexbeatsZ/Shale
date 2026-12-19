import { test, expect } from './test';

const q = 'msg-u-' + '1'.repeat(32), a = 'msg-a-' + '2'.repeat(32);
const doc = ['---', 'shale-page: agent', 'agent-format: 3', 'agent-id: 11111111-2222-3333-4444-555555555555', '---', '',
  '@我{} ^' + q, '', '什么是反应商？', '',
  '@Codex/GPT-6.3 Astra{modelId=example;effort=high;verbosity=high} ^' + a, '', '反应商描述体系在某一时刻的组成。', '',
  '$$Q = 1$$', '', '~~~python', 'print(1)', '~~~', '',
  '@我{} ^msg-u-' + '3'.repeat(32), '', '如何用 [[^' + a + ']] 判断反应方向？', '',
  '@Codex/GPT-6.3 Astra{effort=low;verbosity=medium} ^msg-a-' + '4'.repeat(32), '', '比较反应商与平衡常数。'].join('\n');

test.beforeEach(async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
});

test('reading frames share question numbers without changing live and source modes', async ({page}) => {
  await page.evaluate(source => window.renderHarness.reset(source), doc);
  const reader = page.locator('[data-slot="1"]');
  const frames = reader.locator('.cm-message-frame');
  await expect(frames.locator('.cm-message-heading')).toHaveText([
    'Question 1-1', 'Answer 1-1 Codex/GPT-6.3 Astra High (High)', 'Question 2-1', 'Answer 2-1 Codex/GPT-6.3 Astra Low (Medium)',
  ]);
  await expect(frames).toHaveCount(4);
  await expect(frames.first().locator('.cm-message-heading')).toHaveCSS('font-weight','600');
  await expect(frames.nth(1).locator('.cm-message-heading')).toHaveCSS('font-weight','600');
  await expect(frames.nth(1).locator('strong')).toHaveText('GPT-6.3 Astra');
  await expect(frames.nth(1).locator('.math-block')).toHaveCount(1);
  await expect(frames.nth(1).locator('.md-code')).toHaveCount(1);
  await expect(frames.nth(2).locator('.cm-wikilink')).toHaveText('Msg. (A-1-1)');
  await expect(frames.first()).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(reader).not.toContainText('modelId=');
  await expect(page.locator('[data-slot="0"] .cm-message-frame')).toHaveCount(0);
  await page.evaluate(() => window.renderHarness.mode(1, 'source'));
  await expect(frames).toHaveCount(0);
  await expect(reader.locator('.cm-agent-header, .cm-agent-author, .cm-agent-id')).toHaveCount(0);
  expect(await page.evaluate(() => window.renderHarness.source(1))).toBe(doc);
});

test('explicit message and links use source numbering and preserve aliases', async ({page}) => {
  await page.evaluate(({doc,src}) => {
    window.renderHarness.notes({'folder/平衡.md':doc});
    window.renderHarness.reset(src);
  }, {doc,src:'[[^' + q + ']] 和 [[^' + a + '|上文]]\n\n![[^' + a + ']]'});
  const reader = page.locator('[data-slot="1"]');
  await expect(reader.locator('.cm-wikilink')).toHaveText(['平衡/Msg. (Q-1-1)', '上文']);
  await expect(reader.locator('.cm-note-embed .cm-message-heading')).toHaveText('Answer 1-1 Codex/GPT-6.3 Astra High (High)');
  await expect(reader.locator('.cm-note-embed .math-block')).toHaveCount(1);
});
