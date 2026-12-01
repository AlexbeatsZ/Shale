/** Private-note HTML attachments use an opaque frame, just like HTML previews. */
export function mountHtmlAttachment(host: HTMLElement, url: string, title: string, measure: () => void) {
  const controller = new AbortController(), doc = host.ownerDocument, win = doc.defaultView!;
  const frame = doc.createElement('iframe'); frame.className = 'html-attachment-frame'; frame.title = title;
  frame.setAttribute('sandbox', 'allow-scripts'); frame.referrerPolicy = 'same-origin';
  frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'");
  frame.style.cssText = 'display:block;width:100%;height:640px;border:0';
  const token = crypto.randomUUID();
  const listener = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || event.data?.type !== 'shale-html-height' || event.data?.token !== token || !Number.isFinite(event.data.height)) return;
    frame.style.height = Math.max(100, Math.min(30000, event.data.height)) + 'px'; measure();
  };
  win.addEventListener('message', listener);
  const preview = new URL(url, doc.location.href);
  preview.searchParams.set('htmlPreview', '1'); preview.searchParams.set('resizeToken', token);
  frame.src = preview.href; host.replaceChildren(frame); measure();
  return () => { controller.abort(); win.removeEventListener('message', listener); frame.remove(); };
}
