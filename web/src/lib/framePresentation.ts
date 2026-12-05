import fontSource from '../styles/fonts.css?raw';
import { mathConfigurationRevision, renderMath, subscribeMathConfiguration } from './mathjax';

const fontUrls = import.meta.glob('../assets/fonts/*.{woff,ttf}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const fonts = [...fontSource.matchAll(/@font-face\s*\{([^}]+)\}/g)].map((match, id) => {
  const property = (name: string) => new RegExp(name + ':\\s*([^;]+)').exec(match[1])?.[1].trim().replace(/^['"]|['"]$/g, '') || '';
  const name = /url\(['"]?\.\.\/assets\/fonts\/([^'"\)]+)['"]?\)/.exec(match[1])?.[1] || '';
  return { id, family: property('font-family'), weight: property('font-weight'), style: property('font-style'), url: fontUrls['../assets/fonts/' + name] };
});
const fontBuffers = new Map<number, Promise<ArrayBuffer>>();

/** Presentation and bounded native typesetting only; never exposes host DOM or application objects. */
export function bindFramePresentation(frame: HTMLIFrameElement, host: HTMLElement, token: string) {
  const doc = host.ownerDocument, win = doc.defaultView!, controller = new AbortController();
  const active = new Map<number, AbortController>();
  let last = '', queued = false;
  const send = (value: Record<string, unknown>) => frame.contentWindow?.postMessage({ ...value, token }, '*');
  const sync = (force = false) => {
    if (!host.isConnected || controller.signal.aborted) return;
    const style = win.getComputedStyle(host), color = style.color, family = style.fontFamily;
    const dark = host.closest('.theme-dark,.theme-light')?.classList.contains('theme-dark') ?? false;
    const variable = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    const background = variable('--background-primary', dark ? '#1e1e1e' : '#fff');
    const surface = variable('--background-primary-alt', dark ? '#252525' : '#fafafa');
    const muted = variable('--text-muted', color), border = variable('--background-modifier-border', surface);
    const css = `html,body{height:auto!important;min-height:0!important;background:transparent!important;color:${color}!important}body{display:flow-root;margin:0!important;padding:0!important;font-family:${family}!important;font-size:${style.fontSize};line-height:${style.lineHeight}}
      :root,.dil-root{--font-text:${family}!important;--font-sans:${family}!important;--font-mono:${variable('--font-mono', 'monospace')}!important;--color-text:${color}!important;--dil-text:${color}!important;--dil-text-secondary:${muted}!important;--dil-text-tertiary:${muted}!important;--dil-bg:transparent!important;--dil-surface:transparent!important;--dil-surface-2:${surface}!important;--dil-sunken:${surface}!important;--dil-border:${border}!important;--dil-border-strong:${border}!important;--shale-page-background:${background}}
      .dil-root{font-family:${family}!important;color:${color}!important;background:transparent!important}#interactive-root{max-width:none!important;margin:0!important}.dil-root svg text,.dil-root svg tspan{font-family:${family}!important}.dil-root svg{color:${color}}`;
    const key = JSON.stringify([css, dark, mathConfigurationRevision()]);
    if (force || key !== last) { last = key; send({ type: 'shale-frame-presentation', css,
      fonts: fonts.filter(font => family.toLowerCase().includes(font.family.toLowerCase())).map(({ id }) => ({ id })),
      dark, foreground: color, revision: mathConfigurationRevision() }); }
  };
  const schedule = () => { if (!queued) { queued = true; win.requestAnimationFrame(() => { queued = false; sync(); }); } };
  win.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.data?.token !== token) return;
    const value = event.data;
    if (value.type === 'shale-frame-ready') sync(true);
    else if (value.type === 'shale-frame-font' && Number.isSafeInteger(value.id) && fonts[value.id]) {
      const font = fonts[value.id];
      let buffer = fontBuffers.get(font.id);
      if (!buffer) { buffer = fetch(font.url).then(response => { if (!response.ok) throw new Error('字体加载失败'); return response.arrayBuffer(); }); fontBuffers.set(font.id, buffer); }
      void buffer.then(bytes => { if (!controller.signal.aborted) send({ type: 'shale-frame-font-result', id: font.id, family: font.family, weight: font.weight, style: font.style, bytes }); })
        .catch(() => { fontBuffers.delete(font.id); });
    }
    else if (value.type === 'shale-frame-math' && Number.isSafeInteger(value.id) && typeof value.tex === 'string' && value.tex.length <= 20000 && active.size < 32 && !active.has(value.id)) {
      const abort = new AbortController(), output = doc.createElement('span');
      active.set(value.id, abort); output.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none'; host.append(output);
      void renderMath(output, value.tex, value.display === true, abort.signal, { container: host })
        .then(() => { if (!abort.signal.aborted) send({ type: 'shale-frame-math-result', id: value.id, html: output.innerHTML }); })
        .catch(() => { /* The frame retains its original MathML if typesetting fails. */ })
        .finally(() => { output.remove(); active.delete(value.id); });
    }
  }, { signal: controller.signal });
  frame.addEventListener('load', () => sync(true), { signal: controller.signal });
  const mutations = new MutationObserver(schedule);
  for (let element: HTMLElement | null = host; element; element = element.parentElement)
    mutations.observe(element, { attributes: true, attributeFilter: ['class', 'style'] });
  const resize = new ResizeObserver(schedule); resize.observe(host);
  const release = subscribeMathConfiguration(() => sync(true)); schedule();
  return () => { controller.abort(); mutations.disconnect(); resize.disconnect(); release(); for (const abort of active.values()) abort.abort(); };
}
