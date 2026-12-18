import { expect, test } from './test';

test('AgentModelPicker supports effort/verbosity sliders, model search, keyboard navigation, and adapts to light/dark themes', async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));

  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const [React, DOM, { default: AgentModelPicker }, { default: Icon }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'),
      load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/AgentModelPicker.tsx'),
      load('/src/components/Icon.tsx'),
      load('/src/styles/agent-page.css'),
      load('/src/styles/agent-usage.css'),
    ]);

    const h = (React.default ?? React).createElement;
    const useState = (React.default ?? React).useState;

    const groups = [
      {
        account: { id: 'codex-plus-pool', label: 'codex-plus · 自动', kind: 'plus', enabled: true },
        models: [
          { id: 'gpt-5.4', label: 'GPT-5.4', verbosity: true, efforts: ['low', 'medium', 'high', 'xhigh'] },
          { id: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', verbosity: true, efforts: ['low', 'medium', 'high'] },
          { id: 'o4-mini', label: 'o4-mini', verbosity: false, efforts: ['low', 'medium', 'high'] },
        ],
      },
      {
        account: { id: 'codex-plus-api', label: '外部服务 · Claude', kind: 'compatible', enabled: true },
        models: [
          { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', verbosity: false, efforts: ['minimal', 'low', 'medium', 'high', 'max'] },
          { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', verbosity: false, efforts: ['low', 'medium', 'high', 'max'] },
          { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', verbosity: false, efforts: [] },
        ],
      },
      {
        account: { id: 'local-ollama', label: '本机兼容服务', kind: 'compatible', enabled: true },
        models: [
          { id: 'qwen3-32b', label: 'Qwen3 32B', verbosity: false, efforts: [] },
          { id: 'deepseek-r1', label: 'DeepSeek R1', verbosity: false, efforts: [] },
        ],
      },
      {
        account: { id: 'broken-provider', label: '离线服务', kind: 'compatible', enabled: true },
        models: [],
        error: '连接超时：无法读取模型列表',
      },
    ];

    function Harness() {
      const [account, setAccount] = useState('codex-plus-pool');
      const [modelId, setModelId] = useState('gpt-5.4');
      const [effort, setEffort] = useState('high');
      const [verbosity, setVerbosity] = useState('high');
      const current = groups.find(g => g.account.id === account)?.models.find(m => m.id === modelId);

      return h('div', { className: 'app', style: { position: 'fixed', inset: 0, display: 'flex', flexDirection: 'column' } },
        h('div', { className: 'agent-page', style: { flex: 1, justifyContent: 'flex-end', paddingBottom: 24 } },
          h('div', { className: 'agent-column agent-bottom' },
            h('div', { className: 'agent-box' },
              h('div', { style: { minHeight: 54, padding: '8px 6px', color: 'var(--md-sys-color-on-surface-variant)' } }, '推导氢原子径向波函数的节点数规律…'),
              h('div', { className: 'agent-tools' },
                h('button', { type: 'button', className: 'agent-icon-btn', title: '选择学习技能' }, h(Icon, { name: 'plus', size: 20 })),
                h('span', { className: 'agent-access', 'data-mode': 'vault' }, '仓库只读'),
                h('button', { type: 'button', className: 'agent-context-button', 'aria-label': '上下文用量' },
                  h('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5 },
                    h('circle', { cx: 8, cy: 8, r: 6, opacity: 0.25 }),
                    h('circle', { cx: 8, cy: 8, r: 6, pathLength: 100, strokeDasharray: '42 100', transform: 'rotate(-90 8 8)' }),
                  ),
                ),
                h(AgentModelPicker, {
                  groups,
                  account,
                  current,
                  effort,
                  verbosity,
                  disabled: false,
                  adjust: setEffort,
                  detail: setVerbosity,
                  choose: (nextAcc: string, m: any) => {
                    setAccount(nextAcc);
                    setModelId(m.id);
                    setEffort(m.efforts.includes(effort) ? effort : '');
                  },
                }),
                h('button', { type: 'button', className: 'agent-send', title: '发送' }, h(Icon, { name: 'arrow-up', size: 18 })),
              ),
            ),
          ),
        ),
      );
    }

    document.getElementById('root')!.hidden = true;
    document.body.classList.remove('theme-dark');
    document.body.classList.add('theme-light');
    const host = document.createElement('div');
    document.body.append(host);
    (DOM.createRoot ?? DOM.default.createRoot)(host).render(h(Harness));
  });

  await page.setViewportSize({ width: 920, height: 640 });

  const trigger = page.locator('.agent-model');
  await expect(trigger).toBeVisible();
  await expect(trigger).toContainText('GPT-5.4');
  await expect(trigger).toContainText('高');

  // Open effort & verbosity view
  await trigger.click();
  const picker = page.locator('.agent-picker');
  await expect(picker).toBeVisible();

  // Verify send button is not covered
  const send = page.locator('.agent-send');
  const sendAccessible = await send.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return el.contains(hit);
  });
  expect(sendAccessible).toBe(true);

  // Screenshot effort panel in light & dark themes
  await page.screenshot({ animations: 'disabled', path: info.outputPath('picker-effort-light.png') });
  await page.evaluate(() => {
    document.body.classList.remove('theme-light');
    document.body.classList.add('theme-dark');
  });
  await page.screenshot({ animations: 'disabled', path: info.outputPath('picker-effort-dark.png') });
  await page.evaluate(() => {
    document.body.classList.remove('theme-dark');
    document.body.classList.add('theme-light');
  });

  // Keyboard slider interactions matching desktop-agent-plus.mjs contract
  const effortSlider = page.getByLabel('推理强度', { exact: true });
  await expect(effortSlider).toHaveAttribute('aria-valuetext', '高');
  await effortSlider.press('Home');
  await expect(effortSlider).toHaveAttribute('aria-valuetext', '默认');
  await effortSlider.press('ArrowRight');
  await expect(effortSlider).toHaveAttribute('aria-valuetext', '低');
  await effortSlider.press('End');
  await expect(effortSlider).toHaveAttribute('aria-valuetext', '极高');

  const verbositySlider = page.getByLabel('回答详略', { exact: true });
  await expect(verbositySlider).toHaveAttribute('aria-valuetext', '详细');
  await verbositySlider.press('ArrowLeft');
  await expect(verbositySlider).toHaveAttribute('aria-valuetext', '适中');

  // Clicking tick label directly sets value
  await picker.locator('.agent-slider-tick', { hasText: '简洁' }).click();
  await expect(verbositySlider).toHaveAttribute('aria-valuetext', '简洁');

  // Reset restores defaults and disables reset button
  const reset = picker.getByTitle('恢复默认');
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(effortSlider).toHaveAttribute('aria-valuetext', '默认');
  await expect(verbositySlider).toHaveAttribute('aria-valuetext', '详细');
  await expect(reset).toBeDisabled();

  // Drill into models list
  await picker.locator('.agent-show-models').click();
  await expect(picker.locator('[data-service="codex-plus-pool"]')).toBeVisible();
  await expect(picker.locator('[data-service="broken-provider"] .agent-picker-group-error')).toContainText('连接超时');

  // Screenshot models list in light & dark themes
  await page.screenshot({ animations: 'disabled', path: info.outputPath('picker-models-light.png') });
  await page.evaluate(() => {
    document.body.classList.remove('theme-light');
    document.body.classList.add('theme-dark');
  });
  await page.screenshot({ animations: 'disabled', path: info.outputPath('picker-models-dark.png') });
  await page.evaluate(() => {
    document.body.classList.remove('theme-dark');
    document.body.classList.add('theme-light');
  });

  // Back button returns to effort view
  await picker.getByLabel('返回参数设置').click();
  await expect(page.getByLabel('推理强度', { exact: true })).toBeVisible();

  // Filter and select a model with no effort/verbosity controls
  await picker.locator('.agent-show-models').click();
  const search = picker.getByLabel('筛选模型');
  await search.fill('qwen');
  await expect(picker.locator('[data-service="local-ollama"]')).toBeVisible();
  await expect(picker.locator('[data-service="codex-plus-pool"]')).toHaveCount(0);
  await picker.locator('[data-service="local-ollama"]').getByRole('radio', { name: 'Qwen3 32B', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(trigger).toContainText('Qwen3 32B');

  // Re-opening a model without controls opens directly to models list
  await trigger.click();
  await expect(picker.locator('[data-service="local-ollama"] [aria-checked="true"]')).toContainText('Qwen3 32B');
  await expect(picker.getByLabel('返回参数设置')).toHaveCount(0);

  // Escape closes and returns focus to trigger
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
