import { expect, test } from '@playwright/test';

function buildAgentSource() {
  const userId = 'msg-u-11111111111111111111111111111111';
  const answerId = 'msg-a-22222222222222222222222222222222';
  const pins = [
    { path: '笔记/微积分.md', label: '微积分.md · 第 3 段', text: '牛顿-莱布尼茨公式用于计算定积分。', selection: true, version: 1 },
  ];
  const encodedPins = Buffer.from(JSON.stringify(pins), 'utf8').toString('base64');
  return [
    '---',
    'shale-page: agent',
    'agent-format: 3',
    'agent-id: 11111111-2222-3333-4444-555555555555',
    '---',
    '',
    `@我{createdAt=2026-12-25T08%3A00%3A00.000Z} ^${userId}`,
    '',
    '帮我结合 [[微积分]] 总结一下定积分和导数的关系？',
    '',
    `<!--shale-pins:${userId} ${encodedPins}-->`,
    '',
    `@GPT-5.4{effort=high} ^${answerId}`,
    '',
    '根据 [[微积分]]，微积分基本定理给出：',
    '',
    '$$\\int_a^b f(x)\\,dx = F(b) - F(a)$$',
    '^eq-ftc',
    '',
    '其中 [[^eq-ftc]] 连接了原函数与定积分。',
    '',
    '> [!tip] 记忆要点',
    '> 微分与积分互为逆运算。',
    '',
  ].join('\n');
}

test('Agent Page exports in dialogue mode, follows theme, and renders references as blue links', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  const source = buildAgentSource();

  await page.evaluate(text => {
    window.renderHarness.notes({ '微积分.md': '# 微积分\n\n基础内容。' });
    window.renderHarness.reset(text, true);
  }, source);

  for (const mode of ['dark', 'light'] as const) {
    await page.evaluate(mode => {
      for (const el of [document.body, ...document.querySelectorAll('.theme-light, .theme-dark')]) {
        el.classList.remove('theme-light', 'theme-dark');
        el.classList.add('theme-' + mode);
      }
      document.querySelectorAll('iframe.note-print-frame').forEach(el => el.remove());
    }, mode);

    const prepared = await page.evaluate(async () => {
      await window.renderHarness.preparePrint();
      const frame = document.querySelector<HTMLIFrameElement>('iframe.note-print-frame');
      const doc = frame?.contentDocument;
      if (!doc) return null;
      return {
        exportTheme: doc.documentElement.dataset.exportTheme,
        bodyBg: getComputedStyle(doc.body).backgroundColor,
        hasAgentPage: Boolean(doc.querySelector('.agent-print-page')),
        hasReadingHeading: Boolean(doc.querySelector('.cm-message-heading')),
        userBubbles: doc.querySelectorAll('.agent-message.user .agent-bubble').length,
        assistantBylines: [...doc.querySelectorAll('.agent-message.assistant .agent-byline')].map(el => el.textContent?.trim() ?? ''),
        pinLinks: [...doc.querySelectorAll('.agent-print-ref-link')].map(el => ({
          text: el.textContent?.trim() ?? '',
          color: getComputedStyle(el).color,
        })),
        inlineLinks: [...doc.querySelectorAll('a.internal-link, a.cm-wikilink')].map(el => ({
          text: el.textContent?.trim() ?? '',
          color: getComputedStyle(el).color,
          href: el.getAttribute('href'),
        })),
        formulas: doc.querySelectorAll('mjx-container[jax="SVG"]').length,
      };
    });

    expect(prepared).not.toBeNull();
    expect(prepared!.exportTheme).toBe(mode);
    expect(prepared!.bodyBg).toBe(mode === 'dark' ? 'rgb(30, 30, 30)' : 'rgb(255, 255, 255)');
    expect(prepared!.hasAgentPage).toBe(true);
    expect(prepared!.hasReadingHeading).toBe(false);
    expect(prepared!.userBubbles).toBe(1);
    expect(prepared!.assistantBylines[0]).toContain('GPT-5.4');
    expect(prepared!.formulas).toBeGreaterThanOrEqual(1);

    const expectedBlue = mode === 'dark' ? 'rgb(88, 166, 255)' : 'rgb(8, 109, 221)';
    expect(prepared!.pinLinks).toHaveLength(1);
    expect(prepared!.pinLinks[0].text).toBe('微积分.md · 第 3 段');
    expect(prepared!.pinLinks[0].color).toBe(expectedBlue);

    expect(prepared!.inlineLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of prepared!.inlineLinks) {
      expect(link.color).toBe(expectedBlue);
      expect(link.href).toBeNull();
    }
  }
});
