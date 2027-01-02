import './frame.css';
import { chart, echarts, type ChartOptions } from './charts';
import type { EChartsOption } from 'echarts';
import { createUI } from './ui';
import { compileJavascript } from './execute';
import { installFramePresentation } from '@shale/markdown-core';

type Reply = { type: 'reply'; id: number; error?: string };
type HtmlExport = { html: string; filename: string };
type HostMessage = { type: 'export-html'; id: number } | Reply | { type: 'theme'; theme: 'light' | 'dark' } | { type: 'dispose' };

/** This module is built into a standalone script with no host imports. */
function connect(event: MessageEvent) {
  if (event.source === parent && event.data?.type === 'shale-html-preview' && typeof event.data.token === 'string') {
    window.removeEventListener('message', connect); installFramePresentation(event.data.token); return;
  }
  if (event.source !== parent || event.data?.type !== 'shale-widget' || event.ports.length !== 1) return;
  window.removeEventListener('message', connect);
  const port = event.ports[0];
  const source = String(event.data.source);
  const sourcePath = String(event.data.sourcePath);
  const mac = event.data.mac === true;
  installFramePresentation(String(event.data.token));
  const controller = new AbortController();
  const cleanups: (() => void)[] = [];
  const pending = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  let exportProvider: (() => HtmlExport | Promise<HtmlExport>) | undefined;
  const setHtmlExport = (provider: () => HtmlExport | Promise<HtmlExport>) => {
    if (typeof provider !== 'function') throw new Error('需要 HTML 导出函数');
    exportProvider = provider; port.postMessage({ type: 'html-export-ready' });
  };
  let sequence = 0;
  let measuring = false;
  const container = document.getElementById('widget-container')!;
  const theme = (value: 'light' | 'dark') => {
    if (document.documentElement.dataset.theme === value) return;
    document.documentElement.dataset.theme = value;
    window.dispatchEvent(new Event('widget-theme'));
  };
  const measure = () => {
    if (measuring || controller.signal.aborted) return;
    measuring = true;
    requestAnimationFrame(() => {
      measuring = false;
      port.postMessage({ type: 'height', height: Math.ceil(Math.max(document.body.getBoundingClientRect().height, container.scrollHeight)) });
    });
  };
  const onCleanup = (cleanup: () => void) => {
    if (controller.signal.aborted) cleanup();
    else cleanups.push(cleanup);
  };
  const dispose = () => {
    controller.abort();
    for (const cleanup of cleanups.splice(0).reverse()) {
      try { cleanup(); } catch { /* One failing local cleanup must not stop the others. */ }
    }
    for (const request of pending.values()) request.reject(new Error('图表已关闭'));
    pending.clear();
    port.close();
  };
  const request = (method: string, args: unknown[] = []) => new Promise<void>((resolve, reject) => {
    if (controller.signal.aborted) { reject(new Error('图表已关闭')); return; }
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    try { port.postMessage({ type: 'request', id, method, args }); }
    catch (error) { pending.delete(id); reject(error); }
  });
  const showError = (error: unknown) => {
    const pre = document.createElement('pre');
    pre.className = 'interactive-js-error';
    pre.textContent = error instanceof Error ? error.stack ?? error.message : String(error);
    container.append(pre); measure();
  };
  // Preserve these read-only application entry points while a chart has focus.
  window.addEventListener('keydown', event => {
    if (!event.isTrusted || event.isComposing || event.getModifierState('AltGraph') || event.altKey ||
      (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== 'p' && (key !== 'o' || event.shiftKey)) return;
    event.preventDefault();
    void request('palette', [key === 'o' ? 'files' : 'commands']).catch(showError);
  });
  window.addEventListener('error', event => { event.preventDefault(); showError(event.error ?? event.message); });
  window.addEventListener('unhandledrejection', event => { event.preventDefault(); showError(event.reason); });
  window.addEventListener('pagehide', dispose, { once: true });
  const observer = new ResizeObserver(measure);
  observer.observe(document.body);
  onCleanup(() => observer.disconnect());
  port.onmessage = (message: MessageEvent<HostMessage>) => {
    const value = message.data;
    if (value.type === 'export-html') {
      void Promise.resolve().then(() => {
        if (!exportProvider || controller.signal.aborted) throw new Error('交互图已关闭');
        return exportProvider();
      }).then(result => port.postMessage({ type: 'html-export', id: value.id, ...result }),
        error => port.postMessage({ type: 'html-export', id: value.id, error: String(error instanceof Error ? error.message : error) }));
    }
    else if (value.type === 'dispose') dispose();
    else if (value.type === 'theme') { theme(value.theme); measure(); }
    else if (value.type === 'reply') {
      const waiting = pending.get(value.id);
      pending.delete(value.id);
      if (value.error) waiting?.reject(new Error(value.error));
      else waiting?.resolve();
    }
  };
  theme(event.data.theme === 'dark' ? 'dark' : 'light');
  const component = {
    register: onCleanup,
    registerDomEvent(target: EventTarget, name: string, callback: EventListener, options?: AddEventListenerOptions) {
      target.addEventListener(name, callback, options);
      onCleanup(() => target.removeEventListener(name, callback, options));
    },
    registerInterval(id: number) { onCleanup(() => window.clearInterval(id)); return id; },
  };
  const widgets = Object.fromEntries(['uptimer', 'directoryIndex', 'folderTagOverview', 'outline', 'callouts']
    .map(name => [name, (...args: unknown[]) => request('widgets.' + name, args)]));
  try {
    const execute = compileJavascript(source,
      ['container', 'sourcePath', 'component', 'echarts', 'chart', 'ui', 'widgets', 'watch', 'onCleanup', 'renderMarkdown', 'signal', 'setHtmlExport'],
      'shale-chart/' + encodeURIComponent(sourcePath));
    void execute(container, sourcePath, component, echarts,
      (option: EChartsOption, options?: ChartOptions) => chart(container, onCleanup, option, options),
      createUI(container, onCleanup, controller.signal, measure), widgets,
      (path: string) => request('watch', [path]), onCleanup,
      (markdown: string) => request('renderMarkdown', [markdown]), controller.signal, setHtmlExport)
      .then(() => { measure(); port.postMessage({ type: 'complete' }); })
      .catch(error => port.postMessage({ type: 'error', error: String(error instanceof Error ? error.stack ?? error.message : error) }));
  } catch (error) { port.postMessage({ type: 'error', error: String(error) }); }
}
const svgBootstrap = document.getElementById('shale-svg-frame-bootstrap');
const htmlBootstrap = document.getElementById('shale-html-frame-bootstrap');
const relay = document.currentScript?.getAttribute('data-shale-relay');
if (relay) {
  // No widget bridge in either frame. Pass presentation messages only.
  window.addEventListener('message', event => {
    const child = window.frames[0];
    if (!child || event.data?.token !== relay) return;
    const type = event.data.type;
    if (event.source === child && ['shale-frame-ready', 'shale-html-height', 'shale-frame-font', 'shale-frame-math'].includes(type))
      parent.postMessage(event.data, '*');
    if (event.source === parent && ['shale-frame-presentation', 'shale-frame-font-result', 'shale-frame-math-result'].includes(type))
      child.postMessage(event.data, '*');
  });
} else if (svgBootstrap) {
  const { xml, token, fit } = JSON.parse(svgBootstrap.textContent || '{}');
  const root = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement;
  const svg = document.importNode(root, true) as unknown as SVGSVGElement;
  if (!svg.hasAttribute('fill') && !svg.style.fill) svg.style.fill = 'currentColor';
  if (!svg.hasAttribute('viewBox') && svg.width.baseVal.value && svg.height.baseVal.value)
    svg.setAttribute('viewBox', '0 0 ' + svg.width.baseVal.value + ' ' + svg.height.baseVal.value);
  svg.style.display = 'block'; svg.style.margin = 'auto'; svg.style.maxWidth = '100%';
  if (svg.hasAttribute('viewBox')) svg.style.height = 'auto';
  if (fit) { svg.style.width = '100vw'; svg.style.height = '100vh'; }
  document.body.append(svg);
  installFramePresentation(token, true);
} else if (htmlBootstrap) {
  try {
    const { token, agent, scripts, handlers } = JSON.parse(htmlBootstrap.textContent || '{}');
    if (typeof token !== 'string' || !Array.isArray(scripts) || scripts.some(script => typeof script !== 'string')) throw new Error('无效的 HTML 预览');
    const elements = [...document.querySelectorAll('*')];
    // Peer connections are not governed by the connect-src directive.
    if (agent) for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection'])
      Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false });
    // A canvas snapshots getComputedStyle() on its first draw. Wait until
    // the parent supplies the actual document foreground. Never replay JS.
    const run = () => {
      try {
        (0, eval)(scripts.join('\n;\n'));
        for (const { index, type, source } of handlers) elements[index]?.addEventListener(type, new Function('event', source) as EventListener);
      } catch (error) {
        const message = document.createElement('pre');
        message.className = 'interactive-js-error';
        message.textContent = String(error);
        document.body.append(message);
      }
    };
    installFramePresentation(token, agent === true, agent ? run : undefined);
    if (!agent) run();
  } catch (error) {
    const message = document.createElement('pre'); message.className = 'interactive-js-error'; message.textContent = String(error); document.body.append(message);
  }
} else window.addEventListener('message', connect);
