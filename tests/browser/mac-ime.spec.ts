import path from 'node:path';
import { test, expect } from './test';

const moduleUrl = '/@fs/' + path.resolve('desktop/src/webViewerImeRefresh.ts');

test('macOS guest repair waits for editable focus after window focus and preserves the selection', async ({ page }) => {
  await page.goto('/__render-test');
  await page.evaluate(async url => {
    const { installImeRefresh } = await import(url);
    document.body.innerHTML = '<input id="field" value="selection"><input id="other">';
    (window as any).repairFocuses = 0;
    document.querySelector('#field')!.addEventListener('focus', () => (window as any).repairFocuses++);
    installImeRefresh({ inspect: async () => (window as any).repairFocuses >= 2 ? 'ready' : 'missing', report() {} }, false);
    window.dispatchEvent(new Event('focus'));
  }, moduleUrl);
  await page.locator('#field').evaluate((field: HTMLInputElement) => { field.focus(); field.setSelectionRange(2, 5); });
  await expect.poll(() => page.evaluate(() => (window as any).repairFocuses)).toBe(2);
  await expect(page.locator('#field')).toBeFocused();
  expect(await page.locator('#field').evaluate((field: HTMLInputElement) => [field.selectionStart, field.selectionEnd])).toEqual([2, 5]);
});

for (const scenario of ['reenter', 'replacement', 'stable', 'composition', 'vim', 'pointer', 'bounded', 'marked', 'detached']) {
  test('Mac IME recovery ' + scenario, async ({ page }) => {
    await page.goto('/__render-test');
    const result = await page.evaluate(async ({ url, scenario }) => {
      const { installImeRefresh } = await import(url);
      document.body.innerHTML = '<div id="one" class="cm-content" contenteditable="true">sample</div><input id="two">';
      const one = document.getElementById('one')!, two = document.getElementById('two')!;
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const trace: string[] = [];
      let state = scenario === 'stable' ? 'ready' : scenario === 'marked' ? 'marked' : 'missing';
      if (scenario === 'vim') { one.tabIndex = -1; one.contentEditable = 'false'; }
      installImeRefresh({
        inspect: async () => state,
        report: (event: string) => { trace.push(event); if (event === 'restored' && scenario !== 'bounded') state = 'ready'; },
      }, scenario === 'vim');
      const compose = (event: string) => one.dispatchEvent(new CompositionEvent(event, { bubbles: true }));
      one.addEventListener('blur', () => {
        if (scenario === 'reenter') {
          window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); two.focus();
        } else if (scenario === 'replacement') two.focus();
        else if (scenario === 'pointer') {
          two.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
          two.focus(); two.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
          state = 'ready';
        }
      }, { once: true });
      one.focus();
      if (scenario !== 'vim') window.getSelection()!.setBaseAndExtent(one.firstChild!, 5, one.firstChild!, 1);
      if (scenario === 'composition' || scenario === 'detached') compose('compositionstart');
      await delay(400);
      const before = trace.slice();
      if (scenario === 'stable') state = 'missing';
      if (scenario === 'vim') one.contentEditable = 'true';
      if (scenario === 'detached') { one.remove(); two.focus(); }
      if (scenario === 'composition') compose('compositionend');
      await delay(scenario === 'stable' || scenario === 'bounded' ? 1250 : 470);
      return { before, trace, id: document.activeElement?.id, selection: [window.getSelection()?.anchorOffset, window.getSelection()?.focusOffset] };
    }, { url: moduleUrl, scenario });
    if (['stable', 'composition', 'detached', 'vim'].includes(scenario)) expect(result.before).not.toContain('repair');
    if (['pointer', 'replacement', 'reenter', 'detached'].includes(scenario)) expect(result.id).toBe('two');
    if (scenario === 'marked' || scenario === 'pointer') expect(result.trace).not.toContain('restored');
    else expect(result.trace.filter(item => item === 'restored')).toHaveLength(scenario === 'bounded' ? 2 : 1);
    if (scenario === 'stable') expect(result.selection).toEqual([5, 1]);
    if (scenario === 'reenter' || scenario === 'replacement') expect(result.trace).toContain('superseded');
    if (scenario === 'detached') expect(result.trace).toContain('composition-reset');
  });
}
