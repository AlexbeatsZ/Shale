import type { RenderOptions } from 'pele';
import { renderMath, subscribeMathConfiguration } from './mathjax';

let engine: Promise<typeof import('pele')> | undefined;

function typography(host: HTMLElement) {
  const style = host.ownerDocument.defaultView!.getComputedStyle(host);
  return {
    fontFamily: style.getPropertyValue('--font-text').trim() || style.fontFamily,
    fontSize: parseFloat(style.getPropertyValue('--font-text-size')) || parseFloat(style.fontSize) || 18,
    fontFamilyMono: style.getPropertyValue('--font-mono').trim() || 'monospace',
  };
}

// CodeMirror constructs widgets detached. Read the actual page after insertion.
export function watchDiagram(host: HTMLElement, render: () => void) {
  const win = host.ownerDocument.defaultView!;
  let last = '';
  const refresh = () => {
    if (!host.isConnected) return;
    const key = JSON.stringify(typography(host));
    if (key !== last) { last = key; render(); }
  };
  const mutations = new MutationObserver(refresh);
  const resize = new ResizeObserver(refresh);
  const frame = win.requestAnimationFrame(() => {
    for (let el: HTMLElement | null = host; el; el = el.parentElement)
      mutations.observe(el, { attributes: true, attributeFilter: ['style', 'class'] });
    resize.observe(host); refresh();
  });
  const release = subscribeMathConfiguration(render);
  return () => { win.cancelAnimationFrame(frame); resize.disconnect(); mutations.disconnect(); release(); };
}

// Pele's math hook is synchronous. Ask its parser for the exact expressions
// and sizes first, then lay out nodes and edge labels with real MathJax boxes.
async function measureFormula(host: HTMLElement, tex: string, size: number, signal: AbortSignal) {
  const doc = host.ownerDocument, probe = doc.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;white-space:nowrap;font-family:var(--font-text)';
  probe.style.fontSize = size + 'px';
  host.append(probe);
  try {
    await renderMath(probe, tex, false, signal, { container: host });
    signal.throwIfAborted();
    const svg = probe.querySelector('mjx-container > svg');
    if (!svg) return;
    // A hidden tab can finish rendering before it has a layout box.
    // Measure the same output with the inherited font outside that subtree.
    if (!svg.getClientRects().length) {
      probe.style.fontFamily = doc.defaultView!.getComputedStyle(probe).fontFamily;
      probe.style.position = 'fixed';
      probe.style.inset = '0 auto auto 0';
      doc.body.append(probe);
    }
    const { width, height } = svg.getBoundingClientRect();
    if (!width || !height) return;
    svg.setAttribute('width', '100%'); svg.setAttribute('height', '100%');
    svg.setAttribute('aria-label', tex);
    return { svg: svg.outerHTML, width: Math.ceil(width), height: Math.ceil(height) };
  } finally { probe.remove(); }
}

export const diagramRenderer = {
  async render(id: string, source: string, host?: HTMLElement, signal = new AbortController().signal) {
    engine ??= import('pele').catch(error => { engine = undefined; throw error; });
    const pele = await engine;
    signal.throwIfAborted();
    const options: RenderOptions = { idPrefix: id, links: false, images: false, monospace: [] };
    if (host) {
      const fonts = typography(host);
      Object.assign(options, fonts);
      await host.ownerDocument.fonts.load(`${fonts.fontSize}px ${fonts.fontFamily}`, source.slice(0, 2048));
      signal.throwIfAborted();
      if (source.includes('$')) {
        const input = source.replace(/(?<![\\$])\$(?![\s$])((?:\\.|[^$\n\\])+?)(?<!\s)\$(?![\d$])/g,
          (_, tex: string) => '$$' + tex + '$$');
        const requests = new Map<string, [string, number]>();
        pele.render(input, { ...options, math(tex, size) {
          requests.set(size + ':' + tex, [tex, size]);
          return { svg: '', width: size, height: size };
        } });
        if (requests.size) {
          const boxes = new Map<string, Awaited<ReturnType<typeof measureFormula>>>();
          for (const [key, [tex, size]] of requests) {
            signal.throwIfAborted();
            boxes.set(key, await measureFormula(host, tex, size, signal));
          }
          let serial = 0;
          options.math = (tex, size) => {
            const box = boxes.get(size + ':' + tex);
            if (!box) return;
            const prefix = 'shale-' + (++serial) + '-';
            return { ...box, svg: box.svg.replace(/wo-math-\d+-/g, match => prefix + match) };
          };
          return pele.render(input, options);
        }
      }
    }
    return pele.render(source, options);
  },
};
