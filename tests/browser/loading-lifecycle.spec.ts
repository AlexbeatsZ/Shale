import { expect, test } from './test';
import { startupLoaderCss, startupLoaderMarkup } from '../../desktop/src/startupLoader';

test('shared loaders keep all three sizes, wait before appearing and reveal ready content once', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const { createLoadingElement } = await import('/src/lib/loadingElement.ts');
    const { revealContent } = await import('/src/lib/contentReveal.ts');
    const host = document.createElement('div'); host.id = 'loader-lifecycle';
    document.body.append(host);
    for (const size of ['regular', 'compact', 'inline'] as const) {
      const loader = createLoadingElement(document, { size }); loader.dataset.size = size; host.append(loader);
    }
    const content = document.createElement('div'); content.id = 'revealed-content'; content.textContent = 'Ready'; host.append(content);
    revealContent(content);
  });
  const host = page.locator('#loader-lifecycle');
  await expect(host.getByRole('progressbar')).toHaveCount(3);
  for (const [size, pixels] of [['regular', 48], ['compact', 28], ['inline', 16]] as const) {
    const loader = host.locator(`[data-size="${size}"]`);
    await expect(loader).toHaveText('');
    const states = await loader.evaluate(element => {
      const fade = element.getAnimations().find(animation => (animation as CSSAnimation).animationName === 'md-fade-in')!;
      fade.pause();
      const sample = (time: number) => { fade.currentTime = time; return getComputedStyle(element).opacity; };
      const early = sample(149), shown = sample(350);
      const box = element.querySelector('[role="progressbar"]')!.getBoundingClientRect();
      return { early, shown, width: box.width, height: box.height };
    });
    expect(states).toEqual({ early: '0', shown: '1', width: pixels, height: pixels });
  }
  const content = page.locator('#revealed-content');
  await expect(content).not.toHaveClass(/content-reveal/);
  await content.evaluate(element => { element.hidden = true; element.hidden = false; });
  expect(await content.evaluate(element => element.getAnimations().length)).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await content.evaluate(async element => { const { revealContent } = await import('/src/lib/contentReveal.ts'); revealContent(element as HTMLElement); });
  await expect(content).not.toHaveClass(/content-reveal/);
});

test('script-free startup loader morphs and becomes a fixed shape with reduced motion', async ({ page }) => {
  await page.setContent(`<style>body{color:#266a4a}${startupLoaderCss}</style><div role="status" aria-label="正在打开笔记库">${startupLoaderMarkup}</div>`);
  const status = page.getByRole('status', { name: '正在打开笔记库' });
  await expect(status).toHaveText('');
  const shape = page.locator('.loader-shape');
  const before = await shape.evaluate(element => getComputedStyle(element).clipPath);
  await expect.poll(() => shape.evaluate(element => getComputedStyle(element).clipPath)).not.toBe(before);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const fixed = await shape.evaluate(element => getComputedStyle(element).clipPath);
  await page.evaluate(async () => { for (let frame = 0; frame < 12; frame++) await new Promise(requestAnimationFrame); });
  expect(await shape.evaluate(element => getComputedStyle(element).clipPath)).toBe(fixed);
  expect(await page.locator('.loader').evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
});

test('only a fully shown loader allows one content reveal, including rapid switches', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => !!window.renderHarness);
  await page.evaluate(async () => {
    const load = (path: string) => import(path);
    const [ReactModule, DOM, { default: LoadingIndicator }, { useContentReveal }] = await Promise.all([
      load('/node_modules/.vite/deps/react.js'), load('/node_modules/.vite/deps/react-dom_client.js'),
      load('/src/components/LoadingIndicator.tsx'), load('/src/lib/contentReveal.ts'),
    ]);
    const host = document.createElement('div');
    document.body.append(host);
    const React = ReactModule.default ?? ReactModule;
    const h = React.createElement;
    function Fixture() {
      const [ready, setReady] = React.useState(false);
      const ref = React.useRef(null);
      const onShown = useContentReveal(ready, ref);
      (window as any).showBody = setReady;
      return ready ? h('div', { ref, id: 'ready-body' }, 'Body') : h(LoadingIndicator, { onShown });
    }
    host.id = 'reveal-test';
    // Pause before the loader delay so the fast case doesn't depend on CPU speed.
    const style = document.createElement('style');
    style.textContent = '#reveal-test .material-loading, #ready-body { animation-play-state: paused !important; }';
    document.head.append(style);
    (DOM.createRoot ?? DOM.default.createRoot)(host).render(h(Fixture));
  });
  const loader = page.locator('#reveal-test .material-loading');
  const body = page.locator('#ready-body');
  await expect(loader).toHaveCount(1);
  const show = (ready: boolean) => page.evaluate(value => (window as any).showBody(value), ready);
  await show(true);
  await expect(body).toHaveCSS('animation-name', 'none');
  await show(false);
  await loader.evaluate(async el => {
    const end = new Promise(resolve => el.addEventListener('animationend', resolve, { once: true }));
    el.getAnimations()[0].finish();
    await end;
  });
  await show(true);
  await expect(body).toHaveCSS('animation-name', 'content-settle');
  await expect(body).toHaveCSS('opacity', '0.85');
  await body.evaluate(el => el.getAnimations()[0].finish());
  await expect(body).not.toHaveClass(/content-reveal/);
  await show(false);
  await expect(loader).toHaveCount(1);
  await show(true);
  await expect(body).toHaveCSS('animation-name', 'none');
});
