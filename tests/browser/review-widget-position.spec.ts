import { test, expect } from './test';

const baseline = 'Intro\n\nold line\n\nTail\n';
const insert = 'Added prefix\n\n';

for (const change of [{ from: 0, insert }, { from: 0, to: 'Intro\n\n'.length }]) {
  test(`a reused review widget gets the current hunk range after a preceding ${'insert' in change ? 'insertion' : 'deletion'}`, async ({ page }) => {
    await page.goto('/__render-test');
    await page.waitForFunction(() => Boolean(window.renderHarness));
    await page.evaluate(source => window.renderHarness.reset(source), baseline);
    await expect.poll(() => page.evaluate(() => window.renderHarness.view(0)?.state.doc.toString())).toBe(baseline);
    await page.evaluate(async ({ source, reuseIdentity }) => {
      const { StateEffect } = await import('/node_modules/.vite/deps/@codemirror_state.js');
      const { reviewExtension } = await import('/src/lib/review/view.ts');
      let candidate = { id: 'review-one', baseline: source, hunks: [
        { id: 'h1', from: source.indexOf('old line'), to: source.indexOf('old line') + 'old line\n'.length, insert: 'new line\n',
          decision: 'pending' as 'pending' | 'accepted' | 'rejected' },
      ] };
      let refresh: (() => void) | undefined;
      const extension = reviewExtension('a.md', {
        subscribe(listener) { refresh = listener; return () => {}; },
        candidate: () => candidate,
        busy: () => false,
        decide(view, decision, hunk) {
          if (decision === 'accepted') view.dispatch({ changes: { from: hunk.from, to: hunk.to, insert: hunk.insert } });
          candidate = { ...candidate, hunks: candidate.hunks.map(item => item.id === hunk.id ? { ...item, decision } : item) };
          refresh?.();
        },
        toolbar: () => null!,
      });
      window.renderHarness.view(0)!.dispatch({ effects: StateEffect.appendConfig.of(extension) });
      document.addEventListener('replace-review-candidate', () => {
        const old = document.querySelector<HTMLButtonElement>('[data-slot="0"] .native-review-candidate button')!;
        const previous = candidate;
        candidate = reuseIdentity
          ? { ...candidate, hunks: candidate.hunks.map(hunk => ({ ...hunk, insert: 'Different candidate\n' })) }
          : { ...candidate, id: 'review-two' };
        refresh?.();
        old.click(); // click before the queued refresh replaces the old DOM
        if (reuseIdentity) candidate = previous;
      }, { once: true });
    }, { source: baseline, reuseIdentity: 'to' in change });
    const widget = page.locator('[data-slot="0"] .native-review-candidate').getByRole('button', { name: '接受' });
    await expect(widget).toBeVisible();
    await page.evaluate(() => document.dispatchEvent(new Event('replace-review-candidate')));
    expect(await page.evaluate(() => window.renderHarness.source(0))).toBe(baseline);
    const before = await widget.elementHandle();
    await page.evaluate(edit => window.renderHarness.edit(0, [edit]), change);
    expect(await widget.evaluate((button, old) => button === old, before)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('mapped-review-hunk.png') });
    await widget.click();
    const expected = (change.insert ?? '') + baseline.slice(change.to ?? 0).replace('old line', 'new line');
    await expect.poll(() => page.evaluate(() => window.renderHarness.source(0))).toBe(expected);
    await page.screenshot({ path: test.info().outputPath('review-accepted-content.png') });
  });
}
