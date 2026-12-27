import { expect, test } from './test';
import type { Page } from '@playwright/test';

async function openManager(page: Page) {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const [React, DOM, { AgentAccountManagerModal }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'),
      load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/AgentAccountManager.tsx'),
    ]);
    const ids = ['a', 'b', 'c'].map(id => id.repeat(64));
    const accounts = ids.map((recordId, index) => ({ recordId, name: ['Alpha', 'Beta', 'Gamma'][index] }));
    const fixture = {
      persisted: {
        enabled: true,
        accountOrder: ids,
        accountPriority: ids,
        poolSlots: ids.map(recordId => ({ kind: 'account', recordId })),
        models: [{ modelId: 'mock-model', visible: true }],
        modelAccounts: {},
      },
      saves: [] as unknown[],
      lists: 0,
      hold: false,
      fail: false,
      holdList: false,
      releases: [] as (() => void)[],
      listReleases: [] as (() => void)[],
    };
    Object.defineProperty(window, 'accountSaveFixture', { value: fixture });
    Object.defineProperty(window, 'shaleDesktop', { configurable: true, value: { agent: {
      accountManage: async (request: { action: string; config?: typeof fixture.persisted }) => {
        if (request.action === 'list') {
          fixture.lists++;
          const config = structuredClone(fixture.persisted);
          if (fixture.holdList) await new Promise<void>(resolve => fixture.listReleases.push(resolve));
          return { status: 'ok', accounts, subscription: { config } };
        }
        if (request.action === 'usage') return { status: 'ok', usage: {} };
        if (request.action === 'saveSubscription' && request.config) {
          const config = structuredClone(request.config);
          fixture.saves.push(config);
          if (fixture.hold) await new Promise<void>(resolve => fixture.releases.push(resolve));
          if (fixture.fail) throw new Error('模拟保存失败');
          fixture.persisted = config;
          return { status: 'ok', config };
        }
        throw new Error('Unexpected action ' + request.action);
      },
      accounts: async () => [],
    } } });
    const R = React.default ?? React;
    const h = R.createElement;
    function App() {
      const [open, setOpen] = R.useState(true);
      return h(R.Fragment, null,
        h('button', { id: 'reopen-account-manager', onClick: () => setOpen(true) }, '重新打开账户管理'),
        h(AgentAccountManagerModal, { open, onClose: () => setOpen(false) }),
      );
    }
    const host = document.createElement('div');
    document.body.append(host);
    (DOM.createRoot ?? DOM.default.createRoot)(host).render(h(App));
  });
  const dialog = page.getByRole('dialog', { name: '账户管理' });
  const rows = dialog.locator('.aam-slot-card .aam-acc-row');
  await expect(rows).toHaveCount(3);
  return { dialog, rows };
}

const snapshot = (page: Page) => page.evaluate(() => {
  const fixture = Reflect.get(window, 'accountSaveFixture');
  return {
    orders: fixture.saves.map((c: { accountOrder: string[] }) => c.accountOrder.map(id => id[0]).join('')),
    persisted: fixture.persisted.accountOrder.map((id: string) => id[0]).join(''),
    priority: fixture.persisted.accountPriority.map((id: string) => id[0]).join(''),
    slots: fixture.persisted.poolSlots.map((slot: { recordId: string }) => slot.recordId[0]).join(''),
    models: fixture.persisted.models,
    modelAccounts: fixture.persisted.modelAccounts,
    lists: fixture.lists,
    waiting: fixture.releases.length,
    listWaiting: fixture.listReleases.length,
  };
});

async function moveFirst(page: Page, name: string) {
  await page.locator('.aam-acc-row').filter({ hasText: name }).getByRole('button', { name: '移动', exact: true }).click();
  await page.getByRole('button', { name: '单独排在最前' }).click();
}

test('dragging and moving account priority saves the visible order and survives reopening', async ({ page }) => {
  const { dialog, rows } = await openManager(page);
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await rows.filter({ hasText: 'Gamma' }).dispatchEvent('dragstart', { dataTransfer });
  const gap = dialog.locator('.aam-insert-gap').first();
  await gap.dispatchEvent('dragover', { dataTransfer });
  await gap.dispatchEvent('drop', { dataTransfer });
  await expect(rows.first()).toContainText('Gamma');
  await expect(dialog.locator('.aam-save-pill')).toHaveText('已自动保存');
  expect(await snapshot(page)).toMatchObject({ orders: ['cab'], persisted: 'cab', priority: 'cab', slots: 'cab' });
  await moveFirst(page, 'Beta');
  await expect(rows.first()).toContainText('Beta');
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('#reopen-account-manager').click();
  await expect(rows.first()).toContainText('Beta');
  expect(await snapshot(page)).toMatchObject({ orders: ['cab', 'bca'], persisted: 'bca', priority: 'bca', slots: 'bca' });
});

test('close waits for the running save and drains edits made meanwhile', async ({ page }) => {
  const { dialog, rows } = await openManager(page);
  await page.evaluate(() => { Reflect.get(window, 'accountSaveFixture').hold = true; });
  await moveFirst(page, 'Gamma');
  await expect.poll(async () => (await snapshot(page)).waiting).toBe(1);
  await moveFirst(page, 'Beta');
  await expect(rows.first()).toContainText('Beta');
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect(dialog).toBeVisible();
  expect((await snapshot(page)).orders).toEqual(['cab']);
  await page.evaluate(() => Reflect.get(window, 'accountSaveFixture').releases.shift()());
  await expect.poll(async () => (await snapshot(page)).orders).toEqual(['cab', 'bca']);
  await expect(dialog).toBeVisible();
  await page.evaluate(() => Reflect.get(window, 'accountSaveFixture').releases.shift()());
  await expect(dialog).toHaveCount(0);
  await page.locator('#reopen-account-manager').click();
  await expect(rows.first()).toContainText('Beta');
  expect((await snapshot(page)).persisted).toBe('bca');
});

test('failed saves keep changes visible and recover on explicit retry without a retry loop', async ({ page }) => {
  const { dialog, rows } = await openManager(page);
  await page.evaluate(() => { Reflect.get(window, 'accountSaveFixture').fail = true; });
  await moveFirst(page, 'Gamma');
  await expect(dialog.locator('.aam-save-pill')).toContainText('模拟保存失败');
  await expect(rows.first()).toContainText('Gamma');
  await page.waitForTimeout(200);
  expect(await snapshot(page)).toMatchObject({ orders: ['cab'], persisted: 'abc' });
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect(dialog.locator('.aam-save-pill')).toContainText('模拟保存失败');
  await expect(dialog).toBeVisible();
  expect(await snapshot(page)).toMatchObject({ orders: ['cab', 'cab'], persisted: 'abc' });
  await page.evaluate(() => { Reflect.get(window, 'accountSaveFixture').fail = false; });
  await dialog.getByRole('button', { name: '重试保存' }).click();
  await expect(dialog.locator('.aam-save-pill')).toHaveText('已自动保存');
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect(dialog).toHaveCount(0);
  await page.locator('#reopen-account-manager').click();
  await expect(rows.first()).toContainText('Gamma');
  expect((await snapshot(page)).persisted).toBe('cab');
});

test('model assignment and debounced alias edits are saved before close', async ({ page }) => {
  const { dialog, rows } = await openManager(page);
  await rows.filter({ hasText: 'Beta' }).getByRole('button', { name: '模型 1' }).click();
  await dialog.getByRole('button', { name: '仅限所选' }).click();
  await expect(dialog.locator('.aam-save-pill')).toHaveText('已自动保存');
  expect((await snapshot(page)).modelAccounts).toEqual({ 'mock-model': ['b'.repeat(64)] });
  await dialog.getByPlaceholder('全局别名（可选）').fill('My model');
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect(dialog).toHaveCount(0);
  expect((await snapshot(page)).models).toEqual([{ modelId: 'mock-model', displayName: 'My model', visible: true }]);
});

test('refresh waits for a pending write instead of replacing the unsaved order', async ({ page }) => {
  const { dialog, rows } = await openManager(page);
  await page.evaluate(() => { Reflect.get(window, 'accountSaveFixture').hold = true; });
  await moveFirst(page, 'Gamma');
  await expect.poll(async () => (await snapshot(page)).waiting).toBe(1);
  await dialog.locator('.aam-header-actions').getByRole('button', { name: '刷新额度' }).click();
  expect((await snapshot(page)).lists).toBe(1);
  await page.evaluate(() => Reflect.get(window, 'accountSaveFixture').releases.shift()());
  await expect.poll(async () => (await snapshot(page)).lists).toBe(2);
  await expect(rows.first()).toContainText('Gamma');
  expect((await snapshot(page)).persisted).toBe('cab');
});

test('a delayed refresh response cannot replace an edit saved after the read started', async ({ page }) => {
  const { dialog, rows } = await openManager(page);
  await page.evaluate(() => { Reflect.get(window, 'accountSaveFixture').holdList = true; });
  const refresh = dialog.locator('.aam-header-actions').getByRole('button', { name: '刷新额度' });
  await refresh.click();
  await expect.poll(async () => (await snapshot(page)).listWaiting).toBe(1);
  await rows.filter({ hasText: 'Gamma' }).press('Alt+ArrowUp');
  await expect(rows.nth(1)).toContainText('Gamma');
  await expect(dialog.locator('.aam-save-pill')).toHaveText('已自动保存');
  expect((await snapshot(page)).persisted).toBe('acb');
  await page.evaluate(() => Reflect.get(window, 'accountSaveFixture').listReleases.shift()());
  await expect(refresh).toBeEnabled();
  await expect(rows.nth(1)).toContainText('Gamma');
  expect((await snapshot(page)).persisted).toBe('acb');
});
