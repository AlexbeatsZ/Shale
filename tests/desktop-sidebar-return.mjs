import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, expect } from '@playwright/test';

const base = path.join(os.tmpdir(), '.agents');
await fs.mkdir(base, { recursive: true });
const root = await fs.mkdtemp(path.join(base, 'shale-return-'));
const vault = path.join(root, 'vault'), profile = path.join(root, 'profile');
const layout = path.join(profile, 'server-data', 'uistate.json');
let app;
try {
  await fs.mkdir(vault);
  await fs.mkdir(path.dirname(layout), { recursive: true });
  await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault }));
  const rightTabs = [];
  for (const [i, id] of ['A', 'B', 'C', 'D', 'E'].entries()) {
    const file = id + '.md';
    await fs.writeFile(path.join(vault, file), '# ' + id + '\n\nDraft ' + id);
    rightTabs.push({ id, side: i % 2 ? 'left' : 'right', type: 'markdown', state: { file }, groupColor: 'green', groupOrder: i });
  }
  await fs.writeFile(layout, JSON.stringify({ tabs: [{ path: 'A.md' }, { path: 'C.md' }], activePath: 'C.md',
    leftOpen: true, rightOpen: true, leftActiveId: 'B', rightActiveId: 'A', rightTabs }));
  app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: ['--user-data-dir=' + profile, '--use-mock-keychain',
    ...(process.platform === 'darwin' ? ['--shale-test-background'] : [])], env: { ...process.env, HOME: root, USERPROFILE: root } });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  await page.setViewportSize({ width: 1540, height: 850 });
  await expect(page.locator('[data-tab-id="sidebar:A"]')).toBeVisible({ timeout: 60000 });
  const drag = async (id, x, y, target) => {
    const side = page.locator('[data-tab-id="sidebar:' + id + '"]');
    await expect(side).toBeVisible();
    const start = await side.boundingBox();
    const box = await page.locator(target === 'tabs' ? '.tab-scroll' : '.workspace .editor-area').boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 25 });
    if (target !== 'tabs') await expect(page.locator('.pane-drop-indicator')).toBeVisible();
    await page.mouse.up();
    await expect(side).toHaveCount(0);
    await expect(page.locator('.tab-bar [data-tab-path="' + id + '.md"][data-tab-group="green"]')).toHaveCount(1);
    await expect(page.locator('.workspace .' + (target === 'split' ? 'split' : 'main') + '-pane .cm-content')).toContainText('Draft ' + id);
    console.log('PASS', id, target);
  };
  await drag('A', .26, .3, 'main');
  await expect(page.locator('.tab-bar [data-tab-path="A.md"]')).toHaveCount(2);
  await drag('B', .74, .25, 'split');
  await drag('C', .28, .3, 'main');
  await expect(page.locator('.split-pane .cm-content')).toContainText('Draft B');
  await drag('D', .1, .5, 'tabs');
  await expect(page.locator('.split-pane')).toHaveCount(0);
  await drag('E', .25, .77, 'split');
  const main = await page.locator('.main-pane').boundingBox(), other = await page.locator('.split-pane').boundingBox();
  assert.ok(other.y >= main.y + main.height - 1);
  assert.deepEqual(errors, []);
  await app.close();
  app = null;
  assert.equal(await fs.readFile(path.join(vault, 'A.md'), 'utf8'), '# A\n\nDraft A');
  console.log('PASS left and right tabs, groups, duplicate, existing pane, top strip and split below');
} finally {
  await app?.close();
  await fs.rm(root, { recursive: true, force: true });
}
