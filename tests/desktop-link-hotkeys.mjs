import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-links-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const layout = path.join(profile, 'server-data', 'uistate.json');
const mac = process.platform === 'darwin';
let app;
try {
  await fs.mkdir(path.join(vault, '.shale'), { recursive: true });
  await fs.mkdir(path.dirname(layout), { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  const body = '# Source\n\n[[#End]] and [Other](B.md#Other)\n\n' + 'padding\n\n'.repeat(65) + '# End\n';
  await fs.writeFile(path.join(vault, 'A.md'), body);
  await fs.writeFile(path.join(vault, 'B.md'), '# Other\n\nBody');
  await fs.writeFile(path.join(vault, 'C.md'), '# Second pane');
  await fs.writeFile(path.join(vault, '.shale', 'hotkeys.jsonc'), JSON.stringify({ version: 1, bindings: {
    'pointer:splitLink:background': [{ key: 'F8', modifiers: [] }],
  } }));
  await fs.writeFile(layout, JSON.stringify({ tabs: [{ path: 'A.md' }, { path: 'C.md' }],
    activePath: 'A.md', splitPath: 'C.md', leftOpen: false, rightOpen: false }));
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + profile, '--use-mock-keychain',
    ...(mac ? ['--shale-test-background'] : [])], env: { ...process.env, HOME: root, USERPROFILE: root } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.setViewportSize({ width: 1480, height: 1210 });
  const main = page.locator('.workspace .main-pane'), split = page.locator('.workspace .split-pane');
  const end = main.locator('[data-preview-link="#End"]'), other = main.locator('[data-preview-link="B.md#Other"]');
  const tabs = page.locator('.tab-bar [data-tab-path]');
  const paths = () => tabs.evaluateAll(nodes => nodes.map(n => n.dataset.tabPath));
  await expect(end).toBeVisible({ timeout: 60000 });
  await expect(split).toContainText('Second pane');
  await main.locator('.cm-content').first().focus();
  await end.click({ modifiers: [mac ? 'Meta' : 'Control'] });
  await other.click({ button: 'middle' });
  await expect.poll(paths).toEqual(['A.md', 'C.md', 'A.md', 'B.md']);
  await expect(main.locator('.cm-content').first()).toBeFocused();
  await expect(main.locator('.cm-navigation-target')).toHaveCount(0);
  await expect(split).toContainText('Second pane');
  await expect(page.locator('[data-sidebar-tab] .cm-content')).toHaveCount(0);
  await end.hover();
  await page.keyboard.press('F8');
  await expect.poll(paths).toEqual(['A.md', 'C.md', 'A.md', 'B.md', 'A.md']);
  console.log('PASS background order, same file, focus, split and hover override');
  await page.keyboard.press(mac ? 'Meta+p' : 'Control+p');
  await page.locator('.palette-input').fill('快捷键设置');
  await page.keyboard.press('Enter');
  await page.getByLabel('使用场景', { exact: true }).selectOption('link');
  const platform = mac ? 'mac' : 'windows';
  const cell = page.getByRole('group', { name: /在新侧栏标签页打开/ }).locator('[data-hotkey-platform="' + platform + '"]');
  await expect(cell.locator('.hotkey-empty')).toHaveText('未分配');
  if (process.env.SHALE_LINK_SCREENSHOT) await page.screenshot({ path: process.env.SHALE_LINK_SCREENSHOT, animations: 'disabled' });
  await cell.getByRole('button', { name: /添加快捷键/ }).click();
  await cell.getByText('在此按左键或中键', { exact: false }).click({ modifiers: ['Alt'] });
  await expect(cell.locator('kbd')).toHaveText(mac ? 'Option + 左键' : 'Alt + 左键');
  await page.keyboard.press('Escape');
  await other.click({ modifiers: ['Alt'] });
  await expect(page.locator('[data-sidebar-tab] .cm-content')).toContainText('Other');
  await tabs.nth(2).click();
  await expect(main.locator('.cm-navigation-target')).toContainText('End');
  await tabs.first().click();
  await expect(split).toContainText('Second pane');
  await expect(end).toBeVisible();
  await expect(main.locator('.cm-navigation-target')).toHaveCount(0);
  await other.click({ modifiers: ['Shift'] });
  await expect(split).toContainText('Other');
  await expect(main).toContainText('Source');
  assert.deepEqual(errors, []);
  assert.equal(await fs.readFile(path.join(vault, 'A.md'), 'utf8'), body);
  console.log('PASS sidebar recording, opening, deferred jump and unchanged source');
} finally {
  await app?.close();
  await fs.rm(root, { recursive: true, force: true });
}
