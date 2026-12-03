import { test as base, expect } from './test';
import type { Page } from '@playwright/test';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface Backend {
  directory: string;
  vault: string;
  data: string;
  url: string;
  process: ChildProcess;
}

const test = base.extend<{ backend: Backend }>({
  backend: async ({}, use, info) => {
    const temporary = path.join(os.tmpdir(), '.agents');
    await fs.mkdir(temporary, { recursive: true });
    const directory = await fs.mkdtemp(path.join(temporary, 'material-options-'));
    const vault = path.join(directory, 'vault'), data = path.join(directory, 'data');
    await fs.mkdir(vault); await fs.mkdir(data);
    await fs.mkdir(path.join(vault, '研究资料'));
    await fs.mkdir(path.join(vault, '附件'));
    await fs.writeFile(path.join(vault, '量子化学.md'), '# 量子化学\n\n## 变分原理\n\n从波函数出发，理解分子的结构与性质。\n\n#物理/量子');
    await fs.writeFile(path.join(vault, '研究资料', '研究计划.md'), '# 研究计划\n\n整理思路，记录实验，连接新的发现。');
    await fs.writeFile(path.join(vault, '附件', '未引用样本.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=', 'base64'));
    await fs.writeFile(path.join(vault, '已删除草稿.md'), '# 一份临时草稿');
    for (const args of [['init'], ['add', '.'], ['-c', 'user.name=Shale preview', '-c', 'user.email=preview@example.test', '-c', 'commit.gpgsign=false', 'commit', '-m', '添加示例笔记']]) {
      const result = spawnSync('git', args, { cwd: vault, encoding: 'utf8' });
      if (result.status !== 0) throw new Error(result.stderr);
    }
    await fs.writeFile(path.join(data, 'uistate.json'), JSON.stringify({ tabs: [{ path: '量子化学.md', title: '量子化学.md' }], activePath: '量子化学.md' }));
    const child = spawn(process.execPath, ['--import', 'tsx', 'server/src/index.ts'], {
      cwd: process.cwd(), windowsHide: true,
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: data, VAULT_PATH: vault,
        ALLOWED_ROOTS: directory, SHALE_INITIAL_VAULT: '', NODE_ENV: 'development' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    child.stdout!.on('data', chunk => { logs += chunk.toString(); });
    child.stderr!.on('data', chunk => { logs += chunk.toString(); });
    try {
      const endpoint = path.join(data, 'operations-endpoint.json');
      await expect.poll(async () => {
        if (child.exitCode !== null) throw new Error(logs);
        return fs.readFile(endpoint, 'utf8').then(text => JSON.parse(text).url, () => '');
      }, { timeout: 20000 }).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      const url = JSON.parse(await fs.readFile(endpoint, 'utf8')).url;
      await use({ directory, vault, data, url, process: child });
    } finally {
      if (child.exitCode === null) {
        const closed = new Promise<void>(resolve => child.once('close', () => resolve()));
        child.kill(); await closed;
      }
      await fs.mkdir(path.dirname(info.outputPath('server.log')), { recursive: true });
      await fs.writeFile(info.outputPath('server.log'), logs);
      const prefix = path.join(os.tmpdir(), '.agents', 'material-options-');
      if (!path.resolve(directory).startsWith(prefix)) throw new Error('Unexpected browser fixture directory');
      await fs.rm(directory, { recursive: true, force: true });
    }
  },
});

test.beforeEach(async ({ page, backend }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.addInitScript(() => {
    (window as any).systemSeed = '#a23e55';
    window.shaleDesktop = { platform: 'darwin', themeColors: async () => ({ seed: (window as any).systemSeed, label: '系统强调色' }), onBeforeClose: () => () => {},
      userscripts: { subscribe: () => () => {}, request: async (action: string) => {
        if (action === 'paths') return { store: '.shale/userscripts/config.jsonc' };
        if (action === 'menus') return [];
        return { vault: 'fixture', autoUpdate: true, intervalHours: 24, statuses: [], scripts: [{ id: 'fixture-script', revision: 1, enabled: true, autoUpdate: true,
          source: '', sourceUrl: 'https://example.test/reading.user.js', warnings: [], requires: [], resources: {},
          metadata: { name: '阅读辅助 · 示例脚本', namespace: 'fixture', version: '1.0.0', description: '用于检查权限展开项与脚本设置的预览样本', grants: ['GM_getValue'], connects: [], matches: ['https://example.test/*'], includes: [], excludes: [], excludeMatches: [], requires: [], resources: [], runAt: 'document-end', noframes: true, raw: {} },
          update: { state: '已是最新版本' } }] };
      } },
    } as never;
  });
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: backend.url + url.pathname + url.search });
    await route.fulfill({ response });
  });
  await page.routeWebSocket('**/ws', () => {});
  await page.routeWebSocket(url => url.searchParams.has('token'), socket => socket.send(JSON.stringify({ type: 'connected' })));
  await page.goto('/');
  await expect(page.locator('.main-pane .cm-content')).toContainText('波函数');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(async () => { const path = '/src/lib/api.ts'; const { api } = await import(path); await api.remove('已删除草稿.md'); });
});

async function state(page: Page, action: string, value?: unknown) {
  await page.evaluate(async ({ action, value }) => {
    const modulePath = '/src/lib/store.ts';
    const { useStore } = await import(modulePath);
    await useStore.getState()[action](value);
  }, { action, value });
}
async function fit(page: Page, selector: string) {
  const overflow = await page.locator(selector).evaluate(root => {
    return [...root.querySelectorAll<HTMLElement>('input:not([type="hidden"]), select, textarea, button, details, .setting-row, .setting-item')]
      .filter(el => el.getClientRects().length && el.offsetWidth > 0)
      .filter(el => { const a = el.getBoundingClientRect(), b = root.getBoundingClientRect(); return a.left < b.left - 2 || a.right > b.right + 2; })
      .map(el => (el.textContent?.slice(0, 70) || el.outerHTML.slice(0, 100)));
  });
  expect(overflow, selector + ' controls stay inside the scrollable surface').toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`${theme}: every settings page and expanded options fit desktop and narrow windows`, async ({ page }, info) => {
    await page.evaluate(async theme => { const path = '/src/lib/api.ts'; const { api } = await import(path); await api.putSettings({ ui: { theme: `shale-${theme}` } }); }, theme);
    await state(page, 'setSettings', true);
    const dialog = page.locator('.settings-modal');
    const nav = dialog.locator('.settings-nav');
    await expect(nav.getByRole('button')).toHaveCount(18);
    const names = await nav.locator('.settings-category-text > span').allTextContents();
    for (const width of [1440, 840, 390, 320]) {
      await page.setViewportSize({ width, height: 960 });
      if (width <= 768) await expect(dialog).toHaveClass(/settings-mobile/); else await expect(dialog).not.toHaveClass(/settings-mobile/);
      if (width <= 768 && await dialog.getByRole('button', { name: '返回设置分类' }).isVisible()) await dialog.getByRole('button', { name: '返回设置分类' }).click();
      for (const name of names) {
        await nav.getByRole('button', { name, exact: true }).click();
        await expect(dialog.locator('.settings-content > :is(div, section)').first()).toBeVisible();
        // Expand the actual advanced configuration controls without invoking actions.
        await dialog.locator('.settings-content details').evaluateAll(details => details.forEach(detail => { (detail as HTMLDetailsElement).open = true; }));
        await fit(page, '.settings-content');
        await expect(dialog.getByRole('button', { name: '关闭设置' })).toBeVisible();
        if (width === 1440 && ['外观', '快捷键', '文档格式化', '内置浏览器脚本', '文件同步', '右键菜单'].includes(name)) {
          await dialog.locator('.settings-content').evaluate(el => el.scrollTop = 0);
          await page.screenshot({ animations: 'disabled', path: info.outputPath(`settings-${theme}-${name}.png`) });
        }
        if (width <= 768) await dialog.getByRole('button', { name: '返回设置分类' }).click();
      }
    }
    // Open a second-level shortcut recorder; Escape cancels it, leaving settings open.
    await page.setViewportSize({ width: 1440, height: 960 });
    await nav.getByRole('button', { name: '快捷键', exact: true }).click();
    await dialog.getByRole('button', { name: /为 .* 添加快捷键/ }).first().click();
    await expect(dialog.locator('.hotkey-recorder')).toBeFocused();
    await page.screenshot({ animations: 'disabled', path: info.outputPath(`hotkey-recorder-${theme}.png`) });
    await page.keyboard.press('Escape');
    await expect(dialog.locator('.hotkey-recorder')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.setViewportSize({ width: 390, height: 960 });
    await expect(dialog).toHaveClass(/settings-mobile/);
    await dialog.getByRole('button', { name: '返回设置分类' }).click();
    await nav.getByRole('button', { name: '内置浏览器脚本', exact: true }).click();
    await dialog.locator('details').first().evaluate(el => (el as HTMLDetailsElement).open = true);
    await page.screenshot({ animations: 'disabled', path: info.outputPath(`settings-${theme}-mobile.png`) });
  });
}

test('nested confirmation and prompt preserve cancel, focus, IME and parent dialog', async ({ page }, info) => {
  await state(page, 'setTrash', true);
  const trash = page.getByRole('dialog', { name: '回收站', exact: true });
  const opener = trash.getByRole('button', { name: '刷新', exact: true });
  await opener.focus();
  await page.evaluate(async () => {
    const path = '/src/lib/shale/ui.ts'; const { confirmAction } = await import(path);
    (window as any).confirmation = undefined;
    void confirmAction('永久删除“研究资料/量子化学笔记.md”？此操作无法撤销。', { title: '永久删除', confirmText: '永久删除', warning: true })
      .then((result: boolean) => (window as any).confirmation = result);
  });
  const confirm = page.getByRole('dialog', { name: '永久删除', exact: true });
  await expect(confirm.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(confirm.getByRole('button', { name: '永久删除', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm.getByRole('button', { name: '取消', exact: true })).toBeFocused();
  await confirm.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  await expect(confirm).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('confirmation-light.png') });
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0); await expect(trash).toBeVisible(); await expect(opener).toBeFocused();
  expect(await page.evaluate(() => (window as any).confirmation)).toBe(false);
  await page.evaluate(async () => {
    const path = '/src/lib/shale/ui.ts'; const { promptInput } = await import(path);
    void promptInput(undefined, '重命名 / 移动至（仓库相对路径）', '研究资料/量子化学.md')
      .then((result: string) => (window as any).promptResult = result).catch((error: Error) => (window as any).promptResult = error.name);
  });
  const prompt = page.getByRole('dialog', { name: '重命名 / 移动至（仓库相对路径）' });
  await expect(prompt.getByRole('textbox')).toBeFocused();
  await prompt.getByRole('textbox').fill('研究资料/新的笔记.md');
  await prompt.getByRole('textbox').dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(prompt).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).promptResult)).toBe('研究资料/新的笔记.md');
});

test('tag operations, folder picker, history, trash, cleanup and review use themed dialogs', async ({ page }, info) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    await state(page, 'setVersionHistory', '量子化学.md');
    const history = page.getByRole('dialog', { name: '版本历史' });
    await expect(history).toContainText('添加示例笔记');
    await expect(history.locator('.vh-preview')).toContainText('波函数');
    await history.getByRole('button', { name: '还原此版本' }).click();
    const restore = page.getByRole('dialog', { name: '还原历史版本', exact: true });
    await expect(restore).toBeVisible(); await page.keyboard.press('Escape');
    await expect(history).toBeVisible();
    if (width === 1440) await page.screenshot({ animations: 'disabled', path: info.outputPath('history-light.png') });
    await fit(page, '.version-history');
    await page.keyboard.press('Escape');
    await state(page, 'setTrash', true);
    const trash = page.getByRole('dialog', { name: '回收站', exact: true });
    await expect(trash).toContainText('已删除草稿');
    await fit(page, '.trash-view');
    const deletionRequests: string[] = [];
    const watch = (request: import('@playwright/test').Request) => { if (request.method() === 'DELETE') deletionRequests.push(request.url()); };
    page.on('request', watch);
    await trash.getByRole('button', { name: /永久删除 已删除草稿/ }).click();
    const confirmation = page.getByRole('dialog', { name: '永久删除', exact: true });
    await expect(confirmation).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(confirmation).toHaveCount(0); await expect(trash).toContainText('已删除草稿');
    expect(deletionRequests).toEqual([]); page.off('request', watch);
    await page.keyboard.press('Escape');
    await state(page, 'setMovePath', '量子化学.md');
    await expect(page.getByRole('dialog', { name: '移动到文件夹' })).toContainText('研究资料');
    await fit(page, '.folder-picker-modal');
    await page.keyboard.press('Escape');
    await page.evaluate(async () => { const path = '/src/lib/tags/actions.ts'; const { openTagOperation } = await import(path); openTagOperation({ scope: { kind: 'vault' } }); });
    const tags = page.getByRole('dialog', { name: '批量修改标签' });
    await expect(tags).toBeVisible();
    await tags.getByRole('combobox').selectOption('rename');
    await tags.getByRole('textbox', { name: '原标签', exact: true }).fill('物理');
    await tags.getByRole('textbox', { name: '新标签', exact: true }).fill('量子物理');
    await tags.getByRole('button', { name: '预览改动' }).click();
    await expect(tags).toContainText('将修改 1 个文件');
    await tags.locator('details').evaluateAll(details => details.forEach(detail => (detail as HTMLDetailsElement).open = true));
    await fit(page, '.native-tags-dialog');
    await expect(tags.getByRole('checkbox')).toHaveCSS('width', '16px');
    if (width === 1440) await page.screenshot({ animations: 'disabled', path: info.outputPath('tags-light.png') });
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.dispatchEvent(new Event('shale:open-attachment-cleanup')));
    const cleanup = page.getByRole('dialog', { name: /清理.*附件/ });
    await expect(cleanup).toBeVisible();
    await fit(page, '.attachment-cleanup');
    await cleanup.getByRole('button', { name: /扫描/ }).click();
    await expect(cleanup.locator('.attachment-cleanup-list').first()).toContainText('未引用样本.png');
    await fit(page, '.attachment-cleanup');
    if (width === 1440) await page.screenshot({ animations: 'disabled', path: info.outputPath('cleanup-light.png') });
    await cleanup.getByRole('button', { name: '关闭', exact: true }).click();
    await page.route('**/api/operations/reviews/style-fixture', route => route.fulfill({ json: {
      id: 'style-fixture', path: '研究资料/新建笔记.md', title: '新建研究笔记 · 预览提案', hunks: [], applied: [],
      fileOperation: { kind: 'create', content: '# 研究笔记\n\n记录观察、整理证据。', decision: 'pending', applying: false },
    } }));
    await page.evaluate(async () => { const path = '/src/lib/review/client.ts'; const { selectReview } = await import(path); await selectReview('style-fixture'); });
    const review = page.getByRole('dialog', { name: '笔记操作审阅' });
    await expect(review).toContainText('记录观察');
    await fit(page, '.native-review-list');
    if (width === 1440) await page.screenshot({ animations: 'disabled', path: info.outputPath('review-light.png') });
    await review.getByRole('button', { name: '关闭', exact: true }).click();
  }
});

test('phone settings use category/detail navigation and preference dialogs with real persistence', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await expect(settings.locator('.settings-nav')).toBeVisible();
  await expect(settings.locator('.settings-content')).toBeHidden();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-settings-home.png') });
  await settings.getByRole('button', { name: '外观', exact: true }).click();
  await expect(settings.locator('.settings-nav')).toBeHidden();
  await expect(settings.getByRole('button', { name: '返回设置分类' })).toBeFocused();
  await expect(settings.locator('.settings-content')).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-appearance.png') });
  await settings.getByRole('button', { name: '基础颜色', exact: true }).click();
  const choices = page.getByRole('dialog', { name: '基础颜色', exact: true });
  await expect(choices.getByRole('radio')).toHaveCount(2);
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-theme-choice.png') });
  await choices.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(choices).toHaveCount(0);
  await expect(settings.getByRole('button', { name: '基础颜色', exact: true })).toContainText('深色');
  await expect(page.locator('body')).toHaveClass(/theme-dark/);
  await settings.getByRole('checkbox', { name: 'Ctrl＋滚轮调整正文字号', exact: true }).check();
  await expect.poll(() => page.evaluate(async () => { const path = '/src/lib/api.ts'; return (await (await import(path)).api.getSettings()).ui.ctrlWheelFontSize; })).toBe(true);
  await page.keyboard.press('Escape');
  await expect(settings.locator('.settings-nav')).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-settings-home-dark.png') });
  await page.keyboard.press('Escape'); await expect(settings).toHaveCount(0);
});

test('internal asynchronous states use the real shape-morphing loader', async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/git/log?**', async route => { await gate; await route.fulfill({ json: { commits: [] } }); });
  await state(page, 'setVersionHistory', '量子化学.md');
  const history = page.getByRole('dialog', { name: '版本历史' });
  const indicator = history.getByRole('progressbar', { name: '正在加载版本历史' });
  await expect(indicator).toBeVisible();
  await expect(history.locator('.loading-state')).toHaveText('');
  const before = await indicator.locator('path').getAttribute('d');
  await expect.poll(() => indicator.locator('path').getAttribute('d')).not.toBe(before);
  release(); await expect(indicator).toHaveCount(0);
});

test('custom, image-derived and system colours generate full themes and persist across reloads', async ({ page }, info) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: '外观', exact: true }).click();
  const surface = () => settings.locator('.settings-content').evaluate(el => getComputedStyle(el).backgroundColor);
  const originalSurface = await surface();
  await settings.getByRole('button', { name: '使用主题色 #7855a4', exact: true }).click();
  await expect.poll(surface).not.toBe(originalSurface);
  await expect(settings.getByRole('combobox', { name: '颜色来源', exact: true })).toHaveValue('custom');
  const purpleSurface = await surface();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('custom-purple-desktop.png') });
  const picture = await page.evaluate(() => { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#e44a20'; ctx.fillRect(0, 0, 32, 32); return canvas.toDataURL('image/png').split(',')[1]; });
  await settings.getByLabel('选择取色图片').setInputFiles({ name: 'palette.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') });
  await expect.poll(surface).not.toBe(purpleSurface);
  await settings.getByRole('combobox', { name: '颜色来源', exact: true }).selectOption('system');
  await expect(settings).toContainText('系统强调色');
  const systemSurface = await surface();
  await page.evaluate(() => (window as any).systemSeed = '#267a83');
  await settings.getByRole('button', { name: '刷新系统配色', exact: true }).click();
  await expect.poll(surface).not.toBe(systemSurface);
  await page.reload();
  await expect(page.locator('.main-pane .cm-content')).toContainText('波函数');
  await state(page, 'setSettings', true);
  await page.locator('.settings-nav').getByRole('button', { name: '外观', exact: true }).click();
  await expect(settings.getByRole('combobox', { name: '颜色来源', exact: true })).toHaveValue('system');
  await page.evaluate(() => { (window as any).systemSeed = undefined; });
  await settings.getByRole('button', { name: '刷新系统配色', exact: true }).click();
  await expect(settings).toContainText('暂用已保存的备用主题色');
  await settings.getByLabel('自定义主题色', { exact: true }).fill('#267a83');
  await expect(settings.getByRole('combobox', { name: '颜色来源', exact: true })).toHaveValue('system');
});
