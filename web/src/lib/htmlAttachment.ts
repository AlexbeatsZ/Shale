import { bindFramePresentation } from './framePresentation';
import { scriptPath } from 'virtual:javascript-frame';

/** Private-note HTML attachments use an opaque frame, just like HTML previews. */
export function mountHtmlAttachment(host: HTMLElement, url: string, title: string, measure: () => void, source?: string) {
  const controller = new AbortController(), doc = host.ownerDocument, win = doc.defaultView!;
  const frame = doc.createElement('iframe'); frame.className = 'html-attachment-frame'; frame.title = title;
  frame.setAttribute('sandbox', 'allow-scripts'); frame.referrerPolicy = 'same-origin';
  frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'");
  frame.style.cssText = 'display:block;width:100%;height:100px;border:0;background:transparent';
  const token = crypto.randomUUID();
  let naturalHeight = '100px';
  const syncHeight = () => {
    const height = host.style.height ? '100%' : naturalHeight;
    if (frame.style.height !== height) { frame.style.height = height; measure(); }
  };
  const listener = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || event.data?.type !== 'shale-html-height' || event.data?.token !== token || !Number.isFinite(event.data.height)) return;
    naturalHeight = Math.max(1, Math.min(30000, event.data.height)) + 'px';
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
    const policy = `default-src 'none'; script-src ${runtime} 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;
    parsed.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]').forEach(meta => meta.remove());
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
    payload.textContent = JSON.stringify({ token, scripts: scripts.map(script => script.textContent ?? ''), handlers }).replace(/</g, '\\u003c');
    const script = parsed.createElement('script'); script.src = runtime;
    parsed.body.append(payload, script); frame.srcdoc = '<!doctype html>' + parsed.documentElement.outerHTML;
  } else frame.src = preview.href;
  host.replaceChildren(frame); syncHeight(); measure();
  const dimensions = new MutationObserver(syncHeight);
  dimensions.observe(host, { attributes: true, attributeFilter: ['style'] });
  const release = bindFramePresentation(frame, host, token);
  return () => { controller.abort(); dimensions.disconnect(); release(); win.removeEventListener('message', listener); frame.remove(); };
}
