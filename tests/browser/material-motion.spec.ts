import { expect, test } from './test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api/**', route => {
    if (['/api/vault-identity', '/api/writing'].includes(new URL(route.request().url()).pathname)) return route.fallback();
    return route.fulfill({ json: { enabled: false, types: {}, hits: [], matches: [], ui: {}, search: {}, vault: {} } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const [ReactModule, DOM, { default: ContextMenu }, { default: Snackbar }, { default: Dock }, { useStore }, ui] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/ContextMenu.tsx'), load('/src/components/Snackbar.tsx'), load('/src/components/SidebarDock.tsx'),
      load('/src/lib/store.ts'), load('/src/lib/shale/ui.ts'),
    ]);
    document.getElementById('root')!.hidden = true;
    document.body.classList.add('theme-dark');
    const React = ReactModule.default ?? ReactModule;
    const h = React.createElement;
    function Shell() {
      const [open, drawer] = React.useState(false), [message, toast] = React.useState('');
      Object.assign((window as any).motionFixture, { drawer, toast });
      return h(React.Fragment, null,
        h('div', { className: `app mobile${open ? ' drawer-left-open' : ''}` },
          h(Dock, { side: 'left', open, rail: h('div', { className: 'ribbon' }) }, () => h('div', null, '文件'))),
        h(ContextMenu), h(Snackbar, { open: !!message }, message));
    }
    (window as any).motionFixture = { store: useStore, ui, actions: 0 };
    const host = document.createElement('div'); document.body.append(host);
    (DOM.createRoot ?? DOM.default.createRoot)(host).render(h(Shell));
  });
  await page.waitForFunction(() => typeof (window as any).motionFixture.drawer === 'function');
});

test('menus exit inert, reopen without stale removal, and place growing submenus inside the viewport', async ({ page }) => {
  const open = () => page.evaluate(() => {
    const f = (window as any).motionFixture;
    f.store.getState().openContextMenu({ x: innerWidth - 20, y: innerHeight - 20, items: [
      { label: '执行', onClick: () => f.actions++ },
      { label: '更多', submenu: Array.from({ length: 12 }, (_, index) => ({ label: `操作 ${index}`, onClick: () => f.actions++ })) },
    ] });
  });
  await open();
  await page.getByRole('menuitem', { name: '更多', exact: true }).hover();
  const submenu = page.locator('.context-menu.submenu');
  await expect(submenu).toBeVisible();
  // Layout placement must use the final size, even while scaleY enter motion runs.
  const bounds = await submenu.evaluate(async element => {
    await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => {})));
    const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: innerWidth, height: innerHeight };
  });
  expect(bounds.left).toBeGreaterThanOrEqual(8); expect(bounds.top).toBeGreaterThanOrEqual(8);
  expect(bounds.right).toBeLessThanOrEqual(bounds.width - 8); expect(bounds.bottom).toBeLessThanOrEqual(bounds.height - 8);
  await page.getByRole('menuitem', { name: '操作 0', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).motionFixture.actions)).toBe(1);
  await expect(page.locator('.context-menu:not(.submenu)')).toHaveAttribute('inert', '');
  await expect(page.locator('.context-menu:not(.submenu)')).toHaveAttribute('data-motion', 'exit');
  await open();
  await expect(page.locator('.context-menu:not(.submenu)')).not.toHaveAttribute('inert');
  await expect(page.getByRole('menuitem', { name: '执行', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: '执行', exact: true }).click();
  await expect(page.locator('.context-menu')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).motionFixture.actions)).toBe(2);
});

test('imperative dialog exits preserve fields, return focus, and cannot remove a rapidly reopened dialog', async ({ page }) => {
  await page.evaluate(() => {
    const f = (window as any).motionFixture;
    const opener = document.createElement('button'); opener.id = 'motion-opener'; opener.textContent = '打开'; document.body.append(opener); opener.focus();
    const modal = new f.ui.Modal(undefined).setTitle('重命名');
    const input = document.createElement('input'); input.className = 'text-input'; input.value = '研究记录'; modal.contentEl.append(input);
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    const button = document.createElement('button'); button.className = 'btn'; button.textContent = '确定'; actions.append(button); modal.contentEl.append(actions);
    modal.onClose = () => { modal.contentEl.replaceChildren(); };
    modal.onOpen = () => { if (!modal.contentEl.childElementCount) modal.contentEl.append(input, actions); };
    f.modal = modal; modal.open();
  });
  const dialog = page.getByRole('dialog', { name: '重命名', exact: true });
  await expect(dialog).toHaveCSS('border-radius', '28px');
  await expect(dialog.locator('input')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(dialog.locator('input')).toHaveCSS('border-radius', '4px');
  await expect(dialog.getByRole('button', { name: '确定' })).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  const exit = await page.evaluate(() => {
    const modal = (window as any).motionFixture.modal; modal.close();
    const ghost = document.querySelector('.plugin-modal[data-motion="exit"]') as HTMLElement;
    return { inert: ghost.inert, motion: ghost.dataset.motion, value: ghost.querySelector('input')?.value, focus: document.activeElement?.id, live: modal.containerEl.isConnected };
  });
  expect(exit).toEqual({ inert: true, motion: 'exit', value: '研究记录', focus: 'motion-opener', live: false });
  await page.evaluate(() => (window as any).motionFixture.modal.open());
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input')).toHaveValue('研究记录');
  await page.evaluate(async () => { const m = (window as any).motionFixture.modal; await Promise.all(m.modalEl.getAnimations().map((a: Animation) => a.finished.catch(() => {}))); });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.plugin-modal')).toHaveCount(0);
});

test('snackbar keeps inverse colors in both themes and retains its content through exit', async ({ page }) => {
  for (const dark of [false, true]) {
    await page.evaluate(dark => {
      document.body.classList.toggle('theme-dark', dark); document.body.classList.toggle('theme-light', !dark);
      (window as any).motionFixture.toast('已保存');
    }, dark);
    const toast = page.locator('.toast');
    await expect(toast).toHaveText('已保存');
    const colors = await toast.evaluate(el => {
      const style = getComputedStyle(el), color = document.createElement('span'); el.append(color);
      color.style.color = 'var(--md-sys-color-inverse-surface)'; const bg = getComputedStyle(color).color;
      color.style.color = 'var(--md-sys-color-inverse-on-surface)'; const fg = getComputedStyle(color).color; color.remove();
      return { bg, fg, actualBg: style.backgroundColor, actualFg: style.color };
    });
    expect(colors.actualBg).toBe(colors.bg); expect(colors.actualFg).toBe(colors.fg);
    await page.evaluate(() => (window as any).motionFixture.toast(''));
    await expect(toast).toHaveAttribute('data-motion', 'exit');
    await expect(toast).toHaveText('已保存');
    await expect(toast).toHaveCount(0);
  }
});

test('drawer and scrim close with a painted fade while switch touch geometry matches settings', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => (window as any).motionFixture.drawer(true));
  const dock = page.locator('.sidebar-dock');
  await expect(dock).toHaveCSS('transition-duration', '0.4s, 0s');
  await expect.poll(() => page.locator('.app').evaluate(el => getComputedStyle(el, '::after').opacity)).toBe('1');
  await page.evaluate(() => (window as any).motionFixture.drawer(false));
  await expect(dock).toHaveCSS('transition-duration', '0.2s, 0s');
  const scrim = await page.locator('.app').evaluate(el => {
    const s = getComputedStyle(el, '::after'); return { opacity: Number(s.opacity), background: s.backgroundColor, duration: s.transitionDuration };
  });
  expect(scrim.background).not.toBe('rgba(0, 0, 0, 0)'); expect(scrim.duration).toBe('0.2s');
  await expect.poll(() => page.locator('.app').evaluate(el => getComputedStyle(el, '::after').opacity)).toBe('0');
  await page.evaluate(() => {
    const switchEl = document.createElement('button'); switchEl.className = 'graph-switch'; switchEl.innerHTML = '<span class="graph-knob"></span>'; document.body.append(switchEl);
  });
  const toggle = page.locator('.graph-switch');
  await expect(toggle).toHaveCSS('width', '52px'); await expect(toggle).toHaveCSS('height', '32px');
  await toggle.hover(); await page.mouse.down();
  await expect(toggle.locator('.graph-knob')).toHaveCSS('width', '28px');
  await page.mouse.up();
});

test('reduced motion closes imperative surfaces immediately and skips enter transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const state = await page.evaluate(() => {
    const f = (window as any).motionFixture, m = new f.ui.Modal(undefined).setTitle('确认'); m.open();
    const duration = getComputedStyle(m.modalEl).animationDuration;
    m.close();
    const notice = new f.ui.Notice('已完成', 0); notice.hide();
    return { duration, modal: m.containerEl.isConnected, notice: notice.noticeEl.isConnected };
  });
  expect(Number.parseFloat(state.duration)).toBeLessThanOrEqual(.001);
  expect(state.modal).toBe(false); expect(state.notice).toBe(false);
});
