import { test as base, expect } from './test';
import { clickChoiceGap, expectPeerChoices } from './review-choice';
import type { Locator, Page } from '@playwright/test';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type MaintenanceFrame = { type: string; phase?: string; token?: string; check?: string; blockers?: string[] };

interface Backend {
  directory: string;
  vault: string;
  data: string;
  url: string;
  process: ChildProcess;
  received: MaintenanceFrame[];
  sent: MaintenanceFrame[];
}

const test = base.extend<{ backend: Backend; emptyVault: boolean }>({
  emptyVault: [false, { option: true }],
  backend: async ({ page, emptyVault }, use, info) => {
    const temporary = path.join(os.tmpdir(), '.agents');
    await fs.mkdir(temporary, { recursive: true });
    const directory = await fs.mkdtemp(path.join(temporary, 'material-options-'));
    const vault = path.join(directory, 'vault'), data = path.join(directory, 'data');
    await fs.mkdir(vault); await fs.mkdir(data);
    if (!emptyVault) {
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
    }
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
      await use({ directory, vault, data, url, process: child, received: [], sent: [] });
    } finally {
      // The real application socket can enqueue configuration rereads after a
      // successful save. Stop its page while the backend still answers, then
      // drain the proxy callbacks before shutting down the server.
      if (!page.isClosed()) { await page.goto('about:blank'); await page.unrouteAll({ behavior: 'wait' }); }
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

test.beforeEach(async ({ page, backend, emptyVault }) => {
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
  await page.routeWebSocket('**/ws', socket => {
    const upstream = new WebSocket(backend.url.replace('http:', 'ws:') + '/ws');
    const pending: (string | Buffer)[] = [];
    socket.onMessage(message => {
      if (emptyVault) backend.sent.push(JSON.parse(message.toString()));
      if (upstream.readyState === WebSocket.OPEN) upstream.send(message); else pending.push(message);
    });
    upstream.addEventListener('open', () => { for (const message of pending.splice(0)) upstream.send(message); });
    upstream.addEventListener('message', event => {
      const message = String(event.data);
      if (emptyVault) backend.received.push(JSON.parse(message));
      socket.send(message);
    });
    socket.onClose(() => upstream.close());
    upstream.addEventListener('close', () => socket.close());
  });
  await page.routeWebSocket(url => url.searchParams.has('token'), socket => socket.send(JSON.stringify({ type: 'connected' })));
  await page.goto('/');
  if (emptyVault) {
    await expect(page.locator('.workspace-launcher')).toBeVisible();
    return;
  }
  await expect(page.locator('.main-pane .cm-content')).toContainText('波函数', { timeout: 30000 });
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

const interfaceTypography = {
  body: ['14px', '20px', '400'],
  label: ['14px', '20px', '500'],
  support: ['12px', '16px', '400'],
  section: ['16px', '24px', '500'],
  title: ['22px', '28px', '400'],
};

async function expectTypography(element: Locator, role: keyof typeof interfaceTypography) {
  await expect(element).toBeVisible();
  await expect.poll(() => element.evaluate(el => {
    const { fontSize, lineHeight, fontWeight } = getComputedStyle(el);
    return [fontSize, lineHeight, fontWeight];
  }), `${role} typography for ${element}`).toEqual(interfaceTypography[role]);
}

test('application surfaces use the same typography roles at desktop and phone widths', async ({ page }, info) => {
  await state(page, 'openFile', '量子化学.md');
  await state(page, 'openHomepage');
  const launcher = page.locator('.workspace .workspace-launcher');
  await expectTypography(launcher.getByRole('button', { name: /新建笔记/ }), 'label');
  await expectTypography(launcher.locator('.launch-recent h2'), 'section');
  await expectTypography(launcher.locator('.launch-recent button > span').first(), 'body');
  await expectTypography(launcher.locator('.launch-recent small').first(), 'support');
  await expectTypography(page.locator('.status-bar'), 'support');

  await state(page, 'setLeftPanel', 'files');
  const left = page.getByRole('complementary', { name: '左侧栏' });
  await expectTypography(left.locator('.nav-title'), 'section');
  const file = left.locator('.tree-row[data-path="量子化学.md"]');
  await expectTypography(file, 'body');
  await file.click({ button: 'right' });
  await expectTypography(page.getByRole('menuitem', { name: '创建副本', exact: true }), 'body');
  await page.screenshot({ animations: 'disabled', path: info.outputPath('typography-home-menu.png') });
  await page.keyboard.press('Escape');

  await state(page, 'setRightPanel', 'tags');
  const right = page.getByRole('complementary', { name: '右侧栏' });
  await expectTypography(right.locator('.nav-title'), 'section');
  await expectTypography(right.locator('.native-tags-count').first(), 'support');

  await page.evaluate(async () => {
    const path = '/src/lib/shale/ui.ts';
    const { confirmAction } = await import(path);
    void confirmAction('请确认这个操作。');
  });
  const confirmation = page.getByRole('dialog', { name: '确认操作' });
  await expectTypography(confirmation.getByRole('heading'), 'title');
  await expectTypography(confirmation.getByRole('button', { name: '取消' }), 'label');
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);

  await page.evaluate(async () => {
    const path = '/src/lib/tags/actions.ts';
    const { openTagOperation } = await import(path);
    openTagOperation({ scope: { kind: 'vault' } });
  });
  const tags = page.getByRole('dialog', { name: '批量修改标签' });
  await expectTypography(tags.getByRole('heading'), 'title');
  await expectTypography(tags.locator('.native-tags-hint').first(), 'support');
  await page.keyboard.press('Escape');

  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await expectTypography(settings.getByRole('searchbox', { name: '搜索设置' }), 'body');
  const appearance = settings.locator('.settings-nav').getByRole('button', { name: '外观', exact: true });
  await expectTypography(appearance, 'label');
  await appearance.click();
  await expectTypography(settings.getByRole('heading', { name: '外观', exact: true }), 'title');
  await expectTypography(settings.getByRole('heading', { name: '正文', exact: true }), 'section');
  const sizeRow = settings.locator('.setting-row').filter({ has: page.getByRole('spinbutton', { name: '正文字号', exact: true }) });
  await expectTypography(sizeRow.locator('.name'), 'body');
  await expectTypography(sizeRow.locator('.desc'), 'support');
  await page.screenshot({ animations: 'disabled', path: info.outputPath('typography-settings-desktop.png') });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(settings).toHaveClass(/settings-mobile/);
  await expectTypography(settings.locator('.settings-header #settings-title'), 'title');
  if (await appearance.isVisible()) await appearance.click();
  await expectTypography(sizeRow.locator('.name'), 'body');
  await expectTypography(sizeRow.locator('.desc'), 'support');
  await page.screenshot({ animations: 'disabled', path: info.outputPath('typography-settings-phone.png') });
});

test('inline review controls follow interface typography while compared text follows the reading size', async ({ page, backend }, info) => {
  const note = '量子化学.md';
  await page.evaluate(async note => {
    const path = '/src/lib/documents.ts';
    const { documents } = await import(path);
    const session = documents.get(note);
    session.setText(session.snapshot.raw.replace('从波函数出发', '这里保留本机修改'));
  }, note);
  const file = path.join(backend.vault, note);
  const original = await fs.readFile(file, 'utf8');
  expect(original).toContain('理解分子的结构与性质');
  const diskVersion = original.replace('理解分子的结构与性质', '保留磁盘侧的修改');
  await fs.writeFile(file, diskVersion);
  await page.evaluate(async note => {
    const path = '/src/lib/documents.ts';
    const { documents } = await import(path);
    await documents.refresh(note);
  }, note);
  const review = page.getByRole('region', { name: '磁盘版本审阅' });
  const hunkActions = page.locator('.review-hunk-actions').first();
  const source = hunkActions.getByRole('button', { name: '查看源码', exact: true });
  const sample = page.locator('.review-hunk-body .cm-content').filter({ hasText: '保留磁盘侧的修改' });
  for (const theme of ['light', 'dark']) for (const [width, size] of [[1440, 26], [390, 18], [320, 18]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(async ({ fontTextSize, theme }) => {
      const path = '/src/lib/api.ts';
      const { api } = await import(path);
      await api.putSettings({ ui: { fontTextSize, theme: 'shale-' + theme } });
    }, { fontTextSize: size, theme });
    await expect(page.locator('body')).toHaveClass(new RegExp('theme-' + theme));
    await expectPeerChoices(review, ['保留本机', '采用磁盘'], width);
    await expectPeerChoices(hunkActions, ['拒绝', '接受'], width);
    await expectTypography(review.locator('.review-status-title').first(), 'label');
    await expectTypography(review.locator('.review-status-detail').first(), 'support');
    await expectTypography(review.getByRole('button', { name: '采用磁盘', exact: true }), 'label');
    await expectTypography(hunkActions.getByRole('button', { name: '接受', exact: true }), 'label');
    await expectTypography(source, 'label');
    await expect(hunkActions.locator('.review-choices').getByRole('button', { name: '查看源码' })).toHaveCount(0);
    await expect(sample).toHaveCSS('font-size', `${size}px`);
    const families = await page.evaluate(() => {
      const type = (selector: string) => getComputedStyle(document.querySelector(selector)!).fontFamily;
      return [type('.review-status-title') === type('.status-bar'),
        type('.review-hunk-body .cm-content') === type('.main-pane .cm-content')];
    });
    expect(families).toEqual([true, true]);
    await page.screenshot({ animations: 'disabled', path: info.outputPath(`typography-review-${theme}-${width}.png`) });
  }
  await source.click();
  await expect(page.locator('.review-hunk-body pre')).toContainText('保留磁盘侧的修改');
  await expect(review).toContainText('剩余 1 块');
  await hunkActions.getByRole('button', { name: '查看预览', exact: true }).click();
  await expect(sample).toBeVisible();
  expect(await fs.readFile(file, 'utf8')).toBe(diskVersion);
});

test('opens related text conflicts in the file-level panel and applies the whole group together', async ({ page, backend }, info) => {
  const note = '量子化学.md', related = '研究资料/研究计划.md';
  const originals = await Promise.all([note, related].map(name => fs.readFile(path.join(backend.vault, name), 'utf8')));
  const updated = '这里是同步服务返回的段落。';
  const resolved: unknown[] = [], writes: unknown[] = [];
  const originalParagraphs = ['从波函数出发，理解分子的结构与性质。', '整理思路，记录实验，连接新的发现。'];
  const files = [note, related].map((name, index) => {
    const localText = originals[index];
    const original = originalParagraphs[index];
    const remoteText = localText.replace(original, updated);
    return {
      path: name, conflictId: 'grouped', action: 'modify', hasBase: true, localChanged: true, remoteChanged: true,
      localText, remoteText, localSize: localText.length, remoteSize: remoteText.length,
      text: true, image: false, relatedPaths: [index === 0 ? related : note], truncated: false,
      diff: [{ type: 'del', lines: [original] }, { type: 'add', lines: [updated] }],
    };
  });
  await page.route('**/api/file-sync/conflict', route =>
    route.fulfill({ json: { conflict: resolved.length ? null : { id: 'grouped', files } } }));
  await page.route('**/api/file-sync/resolve', route => {
    resolved.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.route('**/api/files/content', route => {
    if (route.request().method() !== 'GET') writes.push(route.request().postDataJSON());
    return route.fallback();
  });
  await page.evaluate(async () => {
    const { refreshSyncConflicts } = await import('/src/lib/syncConflicts.ts');
    await refreshSyncConflicts();
  });
  const slot = page.locator('.workspace');
  const panel = slot.getByRole('region', { name: '整组同步冲突', exact: true });
  await expect(panel).toContainText(`同时影响关联文件：${related}`);
  const addition = panel.locator('.sync-diff-line.is-add');
  await expect(addition).toContainText(updated);
  await expect(slot.getByRole('region', { name: '同步冲突审阅' })).toHaveCount(0);
  for (const theme of ['light', 'dark']) {
    await page.evaluate(async theme => {
      const { api } = await import('/src/lib/api.ts');
      await api.putSettings({ ui: { theme: `shale-${theme}` } });
    }, theme);
    await expect(page.locator('body')).toHaveClass(new RegExp(`theme-${theme}`));
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      if (width <= 768) await expect(page.locator('.app')).toHaveClass(/mobile/);
      await expectPeerChoices(panel, ['保留本机', '采用服务器'], width);
      await expect(addition).toBeInViewport({ ratio: 1 });
      await page.screenshot({ animations: 'disabled', path: info.outputPath(`sync-file-review-${theme}-${width}.png`) });
    }
  }
  await clickChoiceGap(panel);
  expect(resolved).toEqual([]);
  expect(writes).toEqual([]);
  await panel.getByRole('button', { name: '采用服务器', exact: true }).click();
  await expect(panel).toHaveCount(0);
  expect(resolved).toEqual([{ choice: 'files', files: { [note]: 'remote', [related]: 'remote' } }]);
  expect(writes).toEqual([]);
  expect(await Promise.all([note, related].map(name => fs.readFile(path.join(backend.vault, name), 'utf8')))).toEqual(originals);
});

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
        if (name === '外观' && width !== 840) {
          await dialog.locator('.settings-content').evaluate(el => el.scrollTop = 0);
          await page.screenshot({ animations: 'disabled', path: info.outputPath(`settings-general-${theme}-${width}.png`) });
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

test('tag operations, folder picker, history, trash and review use themed dialogs', async ({ page, backend }, info) => {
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
    await page.route('**/api/operations/reviews/style-fixture', route => route.fulfill({ json: {
      id: 'style-fixture', path: '研究资料/新建笔记.md', title: '新建研究笔记 · 预览提案', hunks: [], applied: [],
      fileOperation: { kind: 'create', content: '# 研究笔记\n\n记录观察、整理证据。', decision: 'pending', applying: false },
    } }));
    await page.evaluate(async () => { const path = '/src/lib/review/client.ts'; const { selectReview } = await import(path); await selectReview('style-fixture'); });
    const review = page.getByRole('dialog', { name: '笔记操作审阅' });
    await expect(review).toContainText('记录观察');
    // The dialog scales up from 96%; measure touch targets after it settles.
    await expect(review).toHaveCSS('transform', 'none');
    await expectPeerChoices(review, ['拒绝', '接受'], width);
    await expect(review.getByRole('button', { name: '返回列表' })).toHaveCSS('border-top-width', '0px');
    await fit(page, '.native-review-list');
    if (width === 1440) await page.screenshot({ animations: 'disabled', path: info.outputPath('review-light.png') });
    await review.getByRole('button', { name: '关闭', exact: true }).click();
  }
  await page.evaluate(async () => {
    const modulePath = '/src/lib/attachments/commands.ts';
    const { cleanUnusedImages } = await import(modulePath);
    await cleanUnusedImages();
  });
  await expect(page.getByText('已将 1 个未引用附件移入回收站，可随时恢复')).toBeVisible();
  await expect(fs.stat(path.join(backend.vault, '附件', '未引用样本.png'))).rejects.toMatchObject({ code: 'ENOENT' });
});

test('phone settings use category/detail navigation and preference dialogs with real persistence', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await expect(settings.locator('.settings-nav')).toBeVisible();
  await expect(settings.locator('.settings-content')).toBeHidden();
  await expect(settings.locator('.settings-home-intro')).not.toContainText('工作方式');
  await expect(settings.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-settings-home.png') });
  await settings.getByRole('button', { name: '外观', exact: true }).click();
  await expect(settings.locator('.settings-nav')).toBeHidden();
  await expect(settings).toHaveAttribute('data-axis', 'forward');
  await expect(settings.getByRole('button', { name: '返回设置分类' })).toBeFocused();
  await expect(settings.locator('.settings-content')).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-appearance.png') });
  await settings.getByRole('button', { name: '基础颜色', exact: true }).click();
  const choices = page.getByRole('dialog', { name: '基础颜色', exact: true });
  await expect(choices.getByRole('radio')).toHaveCount(3);
  await expect(choices.getByRole('radio', { name: '跟随系统', exact: true })).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('phone-theme-choice.png') });
  await choices.getByRole('radio', { name: '深色', exact: true }).click();
  await expect(choices).toHaveCount(0);
  await expect(settings.getByRole('button', { name: '基础颜色', exact: true })).toContainText('深色');
  await expect(page.locator('body')).toHaveClass(/theme-dark/);
  await settings.getByRole('checkbox', { name: 'Ctrl＋滚轮调整正文字号', exact: true }).check();
  await expect.poll(() => page.evaluate(async () => { const path = '/src/lib/api.ts'; return (await (await import(path)).api.getSettings()).ui.ctrlWheelFontSize; })).toBe(true);
  await page.keyboard.press('Escape');
  await expect(settings.locator('.settings-nav')).toBeVisible();
  await expect(settings).toHaveAttribute('data-axis', 'backward');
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
  // Progressive disclosure: the default source shows no picker, presets or actions.
  await expect(settings.getByRole('group', { name: '预设主题色' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: '从图片取色' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: '刷新系统配色' })).toHaveCount(0);
  await expect(settings.locator('.theme-preview')).not.toContainText('Shale');
  await settings.getByRole('combobox', { name: '颜色来源', exact: true }).selectOption('custom');
  await settings.getByRole('button', { name: '使用主题色 #7855a4', exact: true }).click();
  await expect.poll(surface).not.toBe(originalSurface);
  await expect(settings.getByRole('combobox', { name: '颜色来源', exact: true })).toHaveValue('custom');
  const purpleSurface = await surface();
  await page.screenshot({ animations: 'disabled', path: info.outputPath('custom-purple-desktop.png') });
  await expect(settings.getByRole('button', { name: '从图片取色' })).toHaveCount(0);
  await settings.getByRole('combobox', { name: '颜色来源', exact: true }).selectOption('system');
  await expect(settings).toContainText('系统强调色');
  await expect(settings.getByRole('group', { name: '预设主题色' })).toHaveCount(0);
  await expect(settings.getByRole('button', { name: '从图片取色' })).toHaveCount(0);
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
  await settings.locator('input[type=color][aria-label="备用主题色"]').fill('#267a83');
  await expect(settings.getByRole('combobox', { name: '颜色来源', exact: true })).toHaveValue('system');
});

test('settings open on the first page, remember the last one and search individual rows', async ({ page }) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  const nav = settings.locator('.settings-nav');
  // Task groups; 关于 is last and the first item is the default page.
  await expect(nav.locator('.settings-nav-label')).toHaveText(['常规', '文件与内容', '自动化与扩展', '同步与备份', '系统']);
  await expect(nav.locator('.settings-category-text > span').last()).toHaveText('关于');
  await expect(settings.getByRole('heading', { name: '外观', exact: true })).toHaveCSS('font-size', '22px');
  await nav.getByRole('button', { name: '调试', exact: true }).click();
  await page.keyboard.press('Escape'); await expect(settings).toHaveCount(0);
  await state(page, 'setSettings', true);
  await expect(settings.getByRole('heading', { name: '调试', exact: true })).toBeVisible();
  // A row match shows page › name › description in the content area and jumps to the row.
  const search = settings.getByRole('searchbox', { name: '搜索设置' });
  await expect(search).toHaveAttribute('placeholder', '搜索设置');
  await search.fill('删除文件');
  const results = settings.getByRole('region', { name: '设置搜索结果' });
  const result = results.getByRole('button', { name: /删除文件时/ });
  await expect(result).toContainText('文件与链接');
  await expect(result).toContainText('移入回收站可恢复');
  await result.click();
  await expect(results).toHaveCount(0);
  const row = settings.locator('.setting-row[data-setting-name="删除文件时"]');
  await expect(row).toHaveClass(/is-located/);
  await expect(row.getByRole('combobox')).toBeFocused();
  await search.fill('完全不存在的设置');
  await expect(settings.getByText('没有匹配的设置项')).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(settings).toBeVisible();
  // Phones use the same index from the category list.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(settings).toHaveClass(/settings-mobile/);
  if (await settings.getByRole('button', { name: '返回设置分类' }).isVisible()) await settings.getByRole('button', { name: '返回设置分类' }).click();
  await search.fill('同步地址');
  await results.getByRole('button', { name: /同步地址/ }).click();
  await expect(nav).toBeHidden();
  await expect(settings.locator('.setting-row[data-setting-name="同步地址"]')).toBeVisible();
  await page.screenshot({ animations: 'disabled', path: test.info().outputPath('phone-search-result.png') });
});

test('the base colour can follow the system appearance live', async ({ page }) => {
  await page.evaluate(async () => { const path = '/src/lib/api.ts'; const { api } = await import(path); await api.putSettings({ ui: { theme: 'system' } }); });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('body')).toHaveClass(/theme-dark/);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('body')).toHaveClass(/theme-light/);
  await page.evaluate(async () => { const path = '/src/lib/api.ts'; const { api } = await import(path); await api.putSettings({ ui: { theme: 'shale-light' } }); });
});

test.describe('empty Vault', () => {
  test.use({ emptyVault: true });

  test('Git clone from settings persists the connection and completes the live maintenance handshake', async ({ page, backend }) => {
    const { vault, received, sent } = backend;
    const peer = path.join(backend.directory, 'clone-peer');
    const remote = path.join(backend.directory, 'clone-origin.git');
    const branch = 'clone-review-fixture';
    const note = '量子化学.md';
    const expected = '# 量子化学\n\n从波函数出发。\n';
    await fs.mkdir(peer);
    await fs.writeFile(path.join(peer, note), expected);
    for (const args of [
      ['init', '--initial-branch=' + branch], ['add', '--', note],
      ['-c', 'user.name=Shale fixture', '-c', 'user.email=preview@example.test', '-c', 'commit.gpgsign=false', 'commit', '-m', '克隆样本'],
    ]) execFileSync('git', args, { cwd: peer, stdio: 'pipe' });
    execFileSync('git', ['clone', '--bare', '--', peer, remote], { stdio: 'pipe' });
    await expect.poll(() => received.some(frame => frame.type === 'operations-client')).toBe(true);
    const rightDock = page.getByRole('complementary', { name: '右侧栏', exact: true });
    if (await rightDock.isVisible()) {
      await page.getByRole('button', { name: '折叠/展开右侧边栏', exact: true }).click();
      await expect(rightDock).toBeHidden();
    }
    await page.getByTitle('打开 Git 设置').click();
    const settings = page.locator('.settings-modal');
    await expect(settings.getByRole('heading', { name: 'Git 备份与版本', exact: true })).toBeVisible();
    await settings.getByRole('textbox', { name: '分支', exact: true }).fill(branch);
    await settings.getByPlaceholder('https://github.com/owner/repo.git').fill(remote);
    const result = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/git/clone');
    await settings.getByRole('button', { name: '克隆', exact: true }).click();
    const response = await result;
    expect(response.status(), await response.text()).toBe(200);
    expect(await response.json()).toMatchObject({ isRepo: true, branch, remote });

    const prepare = received.find(frame => frame.type === 'maintenance' && frame.phase === 'prepare');
    expect(prepare).toMatchObject({ token: expect.any(String), check: expect.any(String) });
    expect(sent).toContainEqual({ type: 'maintenance-ack', token: prepare?.token, check: prepare?.check, blockers: [] });
    await expect.poll(() => received.some(frame => frame.type === 'maintenance' && frame.phase === 'release' && frame.token === prepare?.token)).toBe(true);
    await expect(page.locator('body')).not.toHaveAttribute('inert', '');
    expect(JSON.parse(await fs.readFile(path.join(vault, '.shale/git.jsonc'), 'utf8'))).toMatchObject({ remote, branch });
    expect(await fs.readFile(path.join(vault, note), 'utf8')).toBe(expected);
    await settings.getByRole('button', { name: '关闭设置', exact: true }).click();
    await state(page, 'setLeftPanel', 'files');
    const file = page.locator(`.tree-row[data-path="${note}"]`);
    await expect(file).toBeVisible();
    await file.click();
    await expect(page.locator('.main-pane .cm-content')).toContainText('波函数');
  });
});

test('Git actions stay available with native file sync enabled', async ({ page }) => {
  await page.route('**/api/file-sync', route => route.fulfill({ json: { status: { enabled: true } } }));
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: 'Git 备份与版本', exact: true }).click();
  await expect(settings.getByRole('button', { name: '立即备份', exact: true })).toBeVisible();
  await expect(settings.getByRole('button', { name: '克隆', exact: true })).toBeEnabled();
  await expect(settings.getByRole('button', { name: '拉取', exact: true })).toBeEnabled();
  await expect(settings.getByText('保存时自动提交', { exact: true })).toBeVisible();
});

test('Git actions stop on failed autosave and a failed draft survives page navigation for retry', async ({ page }) => {
  await page.evaluate(async () => {
    const modulePath = '/src/lib/api.ts'; const { api } = await import(modulePath);
    const original = api.putSettings;
    (window as any).failGitSave = true; (window as any).gitActionCalls = 0;
    api.putSettings = patch => patch.git && (window as any).failGitSave ? Promise.reject(new Error('保存连接失败')) : original(patch);
    api.gitSync = async () => { (window as any).gitActionCalls++; return { ok: true, log: [] }; };
  });
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: 'Git 备份与版本', exact: true }).click();
  const branch = settings.getByRole('textbox', { name: '分支', exact: true });
  await branch.fill('feature/md3');
  await expect(settings.getByRole('alert')).toContainText('保存连接失败');
  await settings.getByRole('button', { name: '立即同步', exact: true }).click();
  await expect(settings.getByText('请先修正并保存设置，再执行操作。')).toBeVisible();
  expect(await page.evaluate(() => (window as any).gitActionCalls)).toBe(0);
  await settings.getByRole('button', { name: '外观', exact: true }).click();
  await settings.getByRole('button', { name: 'Git 备份与版本', exact: true }).click();
  await expect(branch).toHaveValue('feature/md3');
  await expect(settings.getByText('保存失败：保存连接失败', { exact: true })).toBeVisible();
  await page.evaluate(() => { (window as any).failGitSave = false; });
  await settings.getByRole('button', { name: '重试保存', exact: true }).click();
  await expect(settings.getByRole('button', { name: '重试保存', exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => { const modulePath = '/src/lib/api.ts'; return (await (await import(modulePath)).api.getSettings()).git.branch; })).toBe('feature/md3');
  await settings.getByRole('button', { name: '立即同步', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).gitActionCalls)).toBe(1);
});

test('closing settings with Escape saves an edited token without waiting for blur or the typing pause', async ({ page, backend }) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: 'Git 备份与版本', exact: true }).click();
  await settings.getByRole('textbox', { name: '访问令牌 (PAT)', exact: true }).fill('fixture-token-on-close');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect.poll(async () => JSON.parse(await fs.readFile(path.join(backend.vault, '.shale/git.jsonc'), 'utf8')).token).toBe('fixture-token-on-close');
});

test('formatter inputs debounce together by rule and keep focus after persistence', async ({ page, backend }) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: '文档格式化', exact: true }).click();
  const created = settings.getByRole('textbox', { name: '创建日期键名', exact: true });
  const modified = settings.getByRole('textbox', { name: '修改日期键名', exact: true });
  await expect(created).toHaveCount(0);
  await settings.getByRole('checkbox', { name: 'YAML 时间戳', exact: true }).click();
  await expect(created).toBeVisible();
  await expect.poll(async () => (await (await fetch(backend.url + '/api/writing')).json()).linter?.ruleConfigs?.['yaml-timestamp']?.enabled).toBe(true);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  const updates: { linter?: { ruleConfigs?: Record<string, Record<string, unknown>> } }[] = [];
  await page.route('**/api/writing', async route => {
    if (route.request().method() === 'PUT') updates.push(route.request().postDataJSON());
    await route.fallback();
  });
  await created.fill('date-made');
  await modified.fill('date-updated');
  await page.clock.runFor(599);
  expect(updates).toHaveLength(0);
  await page.clock.runFor(1);
  await expect.poll(() => updates.length).toBe(1);
  expect(updates[0].linter?.ruleConfigs).toEqual({ 'yaml-timestamp': { 'date-created-key': 'date-made', 'date-modified-key': 'date-updated' } });
  const saved = async () => (await (await fetch(backend.url + '/api/writing')).json()).linter.ruleConfigs['yaml-timestamp'];
  await expect.poll(saved).toMatchObject({ 'date-created-key': 'date-made', 'date-modified-key': 'date-updated' });
  await expect(modified).toBeFocused();
  await expect(modified).toHaveValue('date-updated');

  await modified.fill('date-revised');
  await settings.getByRole('button', { name: '外观', exact: true }).click();
  await expect.poll(saved).toMatchObject({ 'date-created-key': 'date-made', 'date-modified-key': 'date-revised' });
});

test('empty writing numbers block the native close barrier until discarded', async ({ page, backend }) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: '文档格式化', exact: true }).click();
  await settings.getByRole('checkbox', { name: '空格转为制表符', exact: true }).click();
  const width = settings.getByRole('spinbutton', { name: '制表符宽度', exact: true });
  await expect(width).toBeVisible();
  const saveBeforeExit = () => page.evaluate(async () => {
    const modulePath = '/src/lib/store.ts';
    try { await (await import(modulePath)).saveWorkspaceBeforeExit(); return ''; }
    catch (error) { return String(error); }
  });
  await width.fill('8');
  await expect(width).toBeFocused();
  expect(await saveBeforeExit()).toBe('');
  const saved = async () => (await (await fetch(backend.url + '/api/writing')).json()).linter.ruleConfigs['convert-spaces-to-tabs'];
  await expect.poll(saved).toMatchObject({ tabsize: 8 });
  await width.fill('');
  expect(await saveBeforeExit()).toContain('设置尚未保存');
  await expect(width).toHaveValue('');
  await expect(settings.getByText('请输入有效数字')).toBeVisible();
  await settings.getByText('请输入有效数字').scrollIntoViewIfNeeded();
  await settings.locator('.settings-content').screenshot({ path: test.info().outputPath('writing-invalid-number.png') });
  await expect.poll(saved).toMatchObject({ tabsize: 8 });
  await settings.getByRole('button', { name: '放弃未保存的更改', exact: true }).click();
  await expect(width).toHaveValue('8');
  expect(await saveBeforeExit()).toBe('');
});

test('formatter help presents emphasis and references without exposing locale markup', async ({ page }, info) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: '文档格式化', exact: true }).click();
  const quotes = settings.getByRole('group', { name: '引用块前后空行', exact: true });
  const latex = settings.getByRole('group', { name: 'Latex 块前后空行', exact: true });
  await expect(quotes.locator('strong')).toHaveText('注意，这里嵌套引用块也会有对应的空行');
  await expect(latex.locator('strong')).toHaveText('Latex 块标记符 $ 数量');
  await expect(settings.locator('.setting-row .desc').filter({ hasText: /<\/?(?:b|code|a)\b/ })).toHaveCount(0);
  await latex.evaluate(row => row.scrollIntoView({ block: 'center' }));
  await settings.locator('.settings-content').screenshot({ path: info.outputPath('formatter-help.png') });

  await settings.getByRole('checkbox', { name: '代码块默认语言', exact: true }).click();
  const languages = settings.getByRole('group', { name: '编程语言', exact: true });
  await expect(languages).toBeVisible();
  await expect(languages.getByRole('link')).toHaveCount(0);
  await settings.getByRole('checkbox', { name: 'YAML 时间戳', exact: true }).click();
  await expect(settings.locator('.setting-row .desc code').first()).toBeAttached();

  await settings.getByRole('searchbox', { name: '搜索设置' }).fill('嵌套引用块');
  const result = settings.getByRole('region', { name: '设置搜索结果' }).getByRole('button', { name: /引用块前后空行/ });
  await expect(result).toContainText('注意，这里嵌套引用块也会有对应的空行');
  await expect(result).not.toContainText('<b>');
  await result.click();
  await expect(quotes).toHaveClass(/is-located/);
});

test('snippet paths flush on Escape and retain failed drafts for retry and discard', async ({ page, backend }) => {
  await fs.mkdir(path.join(backend.vault, 'alternate-snippets'));
  const saved = async () => (await (await fetch(backend.url + '/api/writing')).json()).latex.snippetsFileLocation;
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: '公式与片段', exact: true }).click();
  const snippetPath = settings.getByRole('textbox', { name: '片段文件／文件夹', exact: true });
  await snippetPath.scrollIntoViewIfNeeded();
  await settings.screenshot({ path: test.info().outputPath('writing-preferences.png') });
  await snippetPath.fill('alternate-snippets');
  await expect(snippetPath).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect.poll(saved).toBe('alternate-snippets');

  await state(page, 'setSettings', true);
  await snippetPath.fill('retry-snippets');
  await expect(settings.getByText(/找不到规则文件/)).toBeVisible();
  await settings.getByRole('button', { name: '文档格式化', exact: true }).click();
  await settings.getByRole('button', { name: '公式与片段', exact: true }).click();
  await expect(snippetPath).toHaveValue('retry-snippets');
  await settings.getByText(/找不到规则文件/).evaluate(error => error.scrollIntoView({ block: 'center' }));
  await settings.screenshot({ path: test.info().outputPath('writing-failed-draft.png') });
  const retry = settings.getByRole('button', { name: '重试保存', exact: true });
  await retry.scrollIntoViewIfNeeded();
  await settings.screenshot({ path: test.info().outputPath('writing-draft-actions.png') });
  await fs.mkdir(path.join(backend.vault, 'retry-snippets'));
  await retry.click();
  await expect.poll(saved).toBe('retry-snippets');
  await expect(settings.getByRole('button', { name: '重试保存', exact: true })).toHaveCount(0);

  await snippetPath.fill('discard-snippets');
  await expect(settings.getByText(/找不到规则文件/)).toBeVisible();
  await settings.getByRole('button', { name: '放弃未保存的更改', exact: true }).click();
  await expect(snippetPath).toHaveValue('retry-snippets');
  await expect(settings.getByText(/找不到规则文件/)).toHaveCount(0);
});

test('the native close barrier saves pending settings and preserves a failed draft until explicit discard', async ({ page }) => {
  await state(page, 'setSettings', true);
  const settings = page.locator('.settings-modal');
  await settings.getByRole('button', { name: 'Git 备份与版本', exact: true }).click();
  const branch = settings.getByRole('textbox', { name: '分支', exact: true });
  await branch.fill('before-quit');
  await page.evaluate(async () => { const path = '/src/lib/store.ts'; await (await import(path)).saveWorkspaceBeforeExit(); });
  await expect.poll(() => page.evaluate(async () => { const path = '/src/lib/api.ts'; return (await (await import(path)).api.getSettings()).git.branch; })).toBe('before-quit');
  await page.evaluate(async () => {
    const path = '/src/lib/api.ts'; const { api } = await import(path);
    const original = api.putSettings; (window as any).restoreSettingsPut = () => { api.putSettings = original; };
    api.putSettings = patch => patch.git ? Promise.reject(new Error('关闭保存失败')) : original(patch);
  });
  await branch.fill('failed-before-quit');
  const closingError = await page.evaluate(async () => {
    try { const path = '/src/lib/store.ts'; await (await import(path)).saveWorkspaceBeforeExit(); return ''; }
    catch (error) { return String(error); }
  });
  expect(closingError).toContain('设置尚未保存');
  await expect(branch).toHaveValue('failed-before-quit');
  await expect(settings.getByText('保存失败：关闭保存失败', { exact: true })).toBeVisible();
  await settings.getByRole('button', { name: '放弃未保存的更改', exact: true }).click();
  await expect(branch).toHaveValue('before-quit');
  await page.evaluate(async () => {
    (window as any).restoreSettingsPut(); const path = '/src/lib/store.ts'; await (await import(path)).saveWorkspaceBeforeExit();
  });
});
