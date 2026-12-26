import { expect, test } from './test';

test('account model assignment distinguishes first-open all, explicit empty, and individual account selections', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const [React, DOM, { AgentAccountManagerModal }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'),
      load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/AgentAccountManager.tsx'),
    ]);
    const accounts = [
      { recordId: 'a'.repeat(64), name: 'Alpha' },
      { recordId: 'b'.repeat(64), name: 'Beta' },
    ];
    const config = { enabled: true, models: [{ modelId: 'mock-model', visible: true }] };
    let saves = 0;
    Object.defineProperty(window, 'shaleDesktop', { configurable: true, value: { agent: {
      accountManage: async (request: { action: string; config?: unknown }) => {
        if (request.action === 'list') return { status: 'ok', accounts, subscription: { config } };
        if (request.action === 'usage') return { status: 'ok', usage: {} };
        if (request.action === 'saveSubscription') { saves++; return { status: 'ok', config: request.config }; }
        throw new Error(`Unexpected action ${request.action}`);
      },
      accounts: async () => [],
    } } });
    Object.defineProperty(window, 'accountModelTargetSaves', { get: () => saves });
    const h = (React.default ?? React).createElement;
    const host = document.createElement('div');
    document.body.append(host);
    (DOM.createRoot ?? DOM.default.createRoot)(host).render(h(AgentAccountManagerModal, { open: true, onClose: () => {} }));
  });

  const dialog = page.getByRole('dialog', { name: '账户管理' });
  const picker = dialog.getByRole('button', { name: '模型', exact: true });
  const alpha = dialog.getByRole('checkbox', { name: 'Alpha', exact: true });
  const beta = dialog.getByRole('checkbox', { name: 'Beta', exact: true });
  const model = dialog.getByRole('checkbox', { name: '切换模型 mock-model' });
  const restrict = dialog.getByRole('button', { name: '仅限所选' });
  const count = dialog.locator('.aam-subpanel-head');

  await picker.click();
  await expect(count).toContainText('已选 2 / 2');
  await expect(alpha).toBeChecked();
  await expect(beta).toBeChecked();
  await expect(model).toBeChecked();

  await dialog.getByRole('button', { name: '清空选择' }).click();
  await expect(count).toContainText('已选 0 / 2');
  await expect(alpha).not.toBeChecked();
  await expect(beta).not.toBeChecked();
  await expect(model).toBeDisabled();
  await expect(restrict).toBeDisabled();
  await dialog.locator('.aam-model-info').click();
  expect(await page.evaluate(() => Reflect.get(window, 'accountModelTargetSaves'))).toBe(0);

  await picker.click();
  await picker.click();
  await expect(count).toContainText('已选 0 / 2');
  await alpha.check();
  await expect(count).toContainText('已选 1 / 2');
  await expect(beta).not.toBeChecked();
  await expect(model).toBeEnabled();
  await alpha.uncheck();
  await expect(count).toContainText('已选 0 / 2');
  await dialog.getByRole('button', { name: '全选', exact: true }).click();
  await expect(count).toContainText('已选 2 / 2');
  await expect(alpha).toBeChecked();
  await expect(beta).toBeChecked();
  expect(await page.evaluate(() => Reflect.get(window, 'accountModelTargetSaves'))).toBe(0);
});
