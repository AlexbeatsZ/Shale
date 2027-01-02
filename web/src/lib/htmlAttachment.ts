import { bindFramePresentation } from './framePresentation';
import { scriptPath } from 'virtual:javascript-frame';

/** A sandbox may still navigate itself. The trusted parent frame's frame-src
 * policy remains in force when the generated document attempts to navigate. */
function wrapAnswer(doc: Document, html: string, enforcement: HTMLMetaElement, runtime: string, token: string) {
  const relay = doc.createElement('script');
  relay.src = runtime;
  relay.dataset.shaleRelay = token;
  const child = doc.createElement('iframe');
  child.className = 'agent-html-content';
  child.setAttribute('sandbox', 'allow-scripts');
  child.referrerPolicy = 'no-referrer';
  child.srcdoc = html;
  return '<!doctype html>' + enforcement.outerHTML +
    '<style>html,body,iframe{display:block;margin:0;padding:0;border:0;width:100%;height:100%;overflow:hidden;background:transparent;color-scheme:normal}</style>' +
    relay.outerHTML + child.outerHTML;
}

export interface HtmlAttachmentOptions {
  agent?: boolean;
  height?: number;
  measured?: (height: number) => void;
}

/** Private-note HTML attachments use an opaque frame, just like HTML previews. */
export function mountHtmlAttachment(host: HTMLElement, url: string, title: string, measure: () => void, source?: string,
  options?: HtmlAttachmentOptions) {
  const agent = options?.agent === true;
  const doc = host.ownerDocument, win = doc.defaultView!;
  const initialHeight = Number.isFinite(options?.height) && (options!.height! > 0) ? Math.max(1, Math.min(30000, Math.round(options!.height!))) : 100;
  const frame = doc.createElement('iframe'); frame.className = 'html-attachment-frame'; frame.title = title;
  frame.setAttribute('sandbox', 'allow-scripts'); frame.referrerPolicy = 'same-origin';
  frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'");
  frame.style.cssText = `display:block;width:100%;height:${initialHeight}px;border:0;background:transparent;color-scheme:normal`;
  const token = crypto.randomUUID();
  let naturalHeight = initialHeight + 'px';
  const syncHeight = () => {
    const height = host.style.height ? '100%' : naturalHeight;
    if (frame.style.height !== height) { frame.style.height = height; measure(); }
  };
  const listener = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || event.data?.type !== 'shale-html-height' || event.data?.token !== token || !Number.isFinite(event.data.height)) return;
    const height = Math.max(1, Math.min(30000, event.data.height));
    naturalHeight = height + 'px';
    options?.measured?.(height);
    syncHeight();
  };
  win.addEventListener('message', listener);
  const preview = new URL(url, doc.location.href);
  preview.searchParams.set('htmlPreview', '1'); preview.searchParams.set('resizeToken', token);
  if (source !== undefined) {
    // Inline programs are data for the existing sandbox runtime. They must not
    // require weakening the application's CSP to add unsafe-inline execution.
    const parsed = new win.DOMParser().parseFromString(source, 'text/html');
    const runtime = new URL(scriptPath, doc.location.href).href;
    const policy = agent
      ? `default-src * data: blob:; script-src ${runtime} 'unsafe-eval' https: data: blob:; style-src * 'unsafe-inline'; img-src * data: blob:; font-src * data: blob:; connect-src https: data: blob:; frame-src 'none'; worker-src blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'`
      : `default-src 'none'; script-src ${runtime} 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
    if (agent) {
      frame.referrerPolicy = 'no-referrer';
      // Opaque nested documents with mismatched root color schemes can
      // paint the browser's Canvas color even with transparent CSS.
      const surface = parsed.createElement('style');
      surface.textContent = 'html,body{background:transparent!important}html{color-scheme:normal!important}';
      parsed.head.append(surface);
      // Answers run in an opaque, sandboxed child frame without a host bridge.
      // Strip controls that could create nested contexts or replace our bootstrap.
      parsed.querySelectorAll('base, iframe, object, embed, #shale-html-frame-bootstrap')
        .forEach(element => element.remove());
    } else {
      parsed.querySelectorAll('meta[http-equiv="Content-Security-Policy" i], base, iframe, object, embed, #shale-html-frame-bootstrap')
        .forEach(element => element.remove());
    }
    const enforcement = parsed.createElement('meta'); enforcement.httpEquiv = 'Content-Security-Policy'; enforcement.content = policy; parsed.head.prepend(enforcement);
    frame.setAttribute('csp', policy);
    const scripts = [...parsed.querySelectorAll<HTMLScriptElement>('script:not([src])')]
      .filter(script => !script.type || /^(?:text|application)\/javascript$/i.test(script.type));
    scripts.forEach(script => script.remove());
    const handlers: { index: number; type: string; source: string }[] = [];
    [...parsed.querySelectorAll('*')].forEach((element, index) => {
      for (const attribute of [...element.attributes]) {
        if (!/^on[a-z]+$/i.test(attribute.name)) continue;
        handlers.push({ index, type: attribute.name.slice(2), source: attribute.value });
        element.removeAttribute(attribute.name);
      }
    });
    const payload = parsed.createElement('script'); payload.type = 'application/json'; payload.id = 'shale-html-frame-bootstrap';
    payload.textContent = JSON.stringify({ token, agent, scripts: scripts.map(script => script.textContent ?? ''), handlers }).replace(/</g, '\\u003c');
    const script = parsed.createElement('script'); script.src = runtime;
    parsed.body.append(payload, script);
    const html = '<!doctype html>' + parsed.documentElement.outerHTML;
    frame.srcdoc = agent ? wrapAnswer(doc, html, enforcement, runtime, token) : html;
  } else frame.src = preview.href;
  host.replaceChildren(frame); syncHeight(); measure();
  const dimensions = new MutationObserver(syncHeight);
  dimensions.observe(host, { attributes: true, attributeFilter: ['style'] });
  const release = bindFramePresentation(frame, host, token);
  return () => { dimensions.disconnect(); release(); win.removeEventListener('message', listener); frame.remove(); };
}

/** Text-bearing, already filtered SVG. XML is data for the fixed runtime,
 * never HTML, and this frame has neither eval nor an author script path. */
export function mountSvgFrame(host: HTMLElement, xml: string, measure: () => void, image?: HTMLImageElement, ratio?: number) {
  const doc = host.ownerDocument, win = doc.defaultView!, token = crypto.randomUUID();
  const frame = doc.createElement('iframe');
  frame.dataset.renderPending = 'true';
  frame.title = 'SVG'; frame.setAttribute('sandbox', 'allow-scripts');
  frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = 'display:block;width:100%;height:1px;border:0;pointer-events:none;opacity:0';
  if (ratio && Number.isFinite(ratio)) {
    frame.style.height = 'auto';
    frame.style.aspectRatio = String(ratio);
  }
  const runtime = new URL(scriptPath, doc.location.href).href;
  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = `default-src 'none'; script-src ${runtime}; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'`;
  const script = doc.createElement('script'); script.src = runtime;
  const payload = doc.createElement('script'); payload.type = 'application/json'; payload.id = 'shale-svg-frame-bootstrap';
  payload.textContent = JSON.stringify({ token, xml, fit: !!image }).replace(/</g, '\\u003c');
  frame.srcdoc = '<!doctype html>' + policy.outerHTML + '<body>' + payload.outerHTML + script.outerHTML;
  const resize = (event: MessageEvent) => {
    const value = event.data;
    if (event.source !== frame.contentWindow || value?.token !== token || value.type !== 'shale-html-height' || !Number.isFinite(value.height)) return;
    if (value.height <= 0) return;
    delete frame.dataset.renderPending;
    frame.style.opacity = '1';
    if (image) { image.style.opacity = '0'; return; }
    const height = Math.min(30000, Math.max(1, value.height)) + 'px';
    if (frame.style.height !== height) { frame.style.height = height; measure(); }
  };
  win.addEventListener('message', resize);
  const sync = () => {
    if (!image) return;
    Object.assign(frame.style, {
      position: 'absolute', top: image.offsetTop + 'px', left: image.offsetLeft + 'px',
      width: image.offsetWidth + 'px', height: image.offsetHeight + 'px',
      transformOrigin: '0 0', transform: image.style.transform,
    });
  };
  const dimensions = new ResizeObserver(sync), movement = new MutationObserver(sync);
  if (image) {
    dimensions.observe(image); movement.observe(image, { attributes: true, attributeFilter: ['style'] }); sync();
  }
  host.prepend(frame);
  const release = bindFramePresentation(frame, host, token);
  return () => {
    dimensions.disconnect(); movement.disconnect(); if (image) image.style.removeProperty('opacity');
    win.removeEventListener('message', resize); release(); frame.remove();
  };
}
