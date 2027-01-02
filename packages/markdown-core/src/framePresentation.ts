/** Runs inside the existing opaque frame. Keep self-contained: HTML responses serialize this function. */
export function installFramePresentation(token: string, measureImmediately = false, firstPaint?: () => void) {
  const doc = document, win = window;
  const style = doc.createElement('style'); doc.head.append(style);
  const sizing = doc.createElement('style'); doc.head.append(sizing);
  const send = (type: string, extra: Record<string, unknown> = {}) => parent.postMessage({ type, token, ...extra }, '*');
  const svgImages = new Map<HTMLImageElement, { src: string; svg: SVGElement }>();
  const maths = new WeakMap<Element, { key: string; id: number; output: HTMLElement }>();
  const pending = new Map<number, { node: Element; output: HTMLElement; key: string; prior?: HTMLElement }>();
  const mathCache = new Map<string, string>();
  const fontRequests = new Set<number>();
  let sequence = 0, scheduled = false, rules = '', foreground = '', presentation = '', fixedHeight: number | null = null;
  let fitted: Element | undefined;
  let saved: { tex: string; mathml: string }[] = [];
  let lastReportedHeight = -1;
  const measure = () => {
    const height = Math.ceil(doc.body.getBoundingClientRect().height);
    // Avoid mid-batch shrink jitter while math formulas are still arriving in waves.
    if (pending.size > 0 && lastReportedHeight > 0 && height < lastReportedHeight) return;
    if (height === lastReportedHeight) return;
    lastReportedHeight = height;
    send('shale-html-height', { height });
  };
  // Shared by HTML attachments, answers and filtered standalone drawings.
  // Only scan visible prose, never program text, controls or MathJax output.
  const dollars = /(?<![\\$])(\$\$?)(?![\s$])((?:\\.|[^$\\\n])+?)(?<!\s)\1(?![\d$])/g;
  const labels = new Map<SVGTextElement, { box: SVGForeignObjectElement; line: HTMLElement; marker: HTMLElement; key: string }>();
  const split = (text: string) => {
    const result = doc.createDocumentFragment();
    let start = 0;
    for (const match of text.matchAll(dollars)) {
      result.append(text.slice(start, match.index));
      const source = doc.createElement('span');
      source.dataset.shaleMath = match[2]; source.textContent = match[0];
      if (match[1] === '$$') source.setAttribute('display', 'block');
      result.append(source); start = match.index! + match[0].length;
    }
    if (start) { result.append(text.slice(start)); return result; }
  };
  const proseMath = () => {
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    const changes: [Node, DocumentFragment][] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const raw = node.nodeValue;
      if (!raw?.includes('$') || node.parentElement?.closest('script,style,pre,code,kbd,samp,textarea,select,template,svg,math,mjx-container,[contenteditable],[data-shale-math],[data-shale-math-output]')) continue;
      const parts = split(raw);
      if (parts) changes.push([node, parts]);
    }
    for (const [node, parts] of changes) node.parentNode?.replaceChild(parts, node);
  };
  const svgLabels = () => {
    for (const [text, label] of labels) if (!text.isConnected || !label.box.isConnected) {
      label.box.remove(); labels.delete(text);
    }
    const base = parseFloat(getComputedStyle(doc.body).fontSize) || 18;
    for (const text of doc.querySelectorAll<SVGTextElement>('svg text')) {
      if (text.closest('mjx-container,defs,symbol,clipPath,mask,pattern,marker,[data-shale-math-output]')) continue;
      // Numeric SVG sizes are drawing units. Scale their hierarchy from the
      // document default, without compounding when settings change again.
      const declared = text.closest('[font-size]')?.getAttribute('font-size');
      if (declared && /^\d+(?:\.\d+)?(?:px)?$/.test(declared))
        text.style.fontSize = (parseFloat(declared) * base / 18) + 'px';
      const explicit = text.getAttribute('data-shale-math'), raw = text.textContent ?? '';
      let label = labels.get(text);
      const key = JSON.stringify([raw, explicit]);
      if (label?.key !== key) {
        if (label) { label.box.remove(); labels.delete(text); text.style.removeProperty('visibility'); }
        const parts = explicit ? doc.createDocumentFragment() : split(raw);
        if (!parts) continue;
        if (explicit) {
          const source = doc.createElement('span'); source.dataset.shaleMath = explicit;
          source.textContent = raw || explicit; parts.append(source);
        }
        const box = doc.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
        const line = doc.createElement('div'), marker = doc.createElement('span');
        marker.style.display = 'inline-block'; line.dataset.shaleLabel = '';
        line.append(parts, marker); box.append(line);
        box.style.cssText = 'overflow:visible;pointer-events:none';
        text.after(box); text.style.visibility = 'hidden';
        label = { box, line, marker, key }; labels.set(text, label);
      }
      const { box, line, marker } = label;
      const css = getComputedStyle(text);
      line.style.fontSize = css.fontSize; line.style.fontWeight = css.fontWeight; line.style.fontStyle = css.fontStyle;
      line.style.color = css.fill.startsWith('rgb') ? css.fill : css.color;
      const x = (text.x.baseVal[0]?.value || 0) + (text.dx.baseVal[0]?.value || 0);
      const y = (text.y.baseVal[0]?.value || 0) + (text.dy.baseVal[0]?.value || 0);
      const width = line.offsetWidth, height = line.offsetHeight;
      const anchor = css.textAnchor === 'middle' ? 0.5 : css.textAnchor === 'end' ? 1 : 0;
      const baseline = /^(middle|central)$/.test(css.dominantBaseline) ? height / 2 :
        /^(hanging|text-before-edge)$/.test(css.dominantBaseline) ? 0 : marker.offsetTop;
      const nextTransform = text.getAttribute('transform') || '';
      const nextWidth = String(width + 1), nextHeight = String(height + 1);
      const nextX = String(x - width * anchor), nextY = String(y - baseline);
      if (box.getAttribute('transform') !== nextTransform) box.setAttribute('transform', nextTransform);
      if (box.getAttribute('width') !== nextWidth) box.setAttribute('width', nextWidth);
      if (box.getAttribute('height') !== nextHeight) box.setAttribute('height', nextHeight);
      if (box.getAttribute('x') !== nextX) box.setAttribute('x', nextX);
      if (box.getAttribute('y') !== nextY) box.setAttribute('y', nextY);
    }
  };
  const scan = () => {
    scheduled = false;
    // A sized attachment owns the visible card, including its border. Its
    // contents scroll inside that card instead of clipping a separately sized
    // document behind the host's resize handles. Plain documents keep reflow.
    const root = doc.querySelector('#interactive-root') ?? doc.body;
    const children = [...root.children].filter(node => !/^(SCRIPT|STYLE|LINK|META|TEMPLATE)$/.test(node.tagName) &&
      node.getBoundingClientRect().height > 0);
    const prose = [...root.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    const next = fixedHeight !== null && !prose && children.length === 1 && /^(DIV|MAIN|SECTION|ARTICLE|FORM)$/.test(children[0].tagName) ? children[0] : undefined;
    if (fitted !== next) { fitted?.removeAttribute('data-shale-frame-fill'); next?.setAttribute('data-shale-frame-fill', ''); fitted = next; }
    // Older portable players put every SVG in a 100%-wide span and overwrite
    // its CSS width, even though the serialized root still carries the real
    // declared width (for example 44% beside a text column). Recover that
    // presentation metadata without rewriting or re-executing the program.
    for (const svg of doc.querySelectorAll<SVGElement>('.dil-root span > svg[width]')) {
      const wrapper = svg.parentElement!, width = svg.getAttribute('width')!;
      if (wrapper.children.length === 1 && wrapper.style.width === '100%' && svg.style.width === '100%' && CSS.supports('width', width))
        wrapper.style.width = width;
    }
    for (const [image, value] of svgImages) if (!image.isConnected || image.src !== value.src) {
      value.svg.remove(); svgImages.delete(image);
    }
    // Preserve the old image node owned by the portable renderer, and project its
    // SVG beside it. Future src changes still reach that exact node.
    for (const image of doc.querySelectorAll<HTMLImageElement>('.dil-root img[data-d-component="svg"]')) {
      if (svgImages.has(image) || !image.src.startsWith('data:image/svg+xml')) continue;
      try {
        const comma = image.src.indexOf(','), body = image.src.slice(comma + 1);
        const raw = image.src.slice(0, comma).includes(';base64') ? atob(body) : decodeURIComponent(body);
        const parsed = new DOMParser().parseFromString(raw, 'image/svg+xml').documentElement;
        if (parsed.localName !== 'svg') continue;
        const svg = doc.importNode(parsed, true) as unknown as SVGElement;
        svg.dataset.shaleSvg = 'true';
        // Portable SVGs include small diagrams beside text. Turning every one
        // into a full-width block steals the row from that text and grows a
        // fixed-height embed into an apparently empty, many-screen viewport.
        svg.style.cssText = image.getAttribute('style') || '';
        svg.style.display = 'block'; svg.style.maxWidth = '100%';
        const width = image.style.width || svg.getAttribute('width') || '100%';
        svg.style.width = /^\d+(?:\.\d+)?$/.test(width) ? width + 'px' : width;
        svg.style.height = image.style.height || 'auto';
        svg.style.color = 'inherit'; svg.style.fontFamily = 'inherit';
        image.style.setProperty('display', 'none', 'important'); image.after(svg);
        svgImages.set(image, { src: image.src, svg });
      } catch { /* Invalid SVG remains the original image/error. */ }
    }
    if (presentation) { proseMath(); svgLabels(); }
    const payload = doc.querySelector('#cgpt-interactive-payload');
    if (payload && !saved.length) try { saved = JSON.parse(payload.textContent || '{}').math || []; } catch { /* Plain HTML. */ }
    for (const node of doc.querySelectorAll('math, [data-shale-math]')) {
      if (node.closest('[data-shale-math-output]') || node.namespaceURI === 'http://www.w3.org/2000/svg') continue;
      if (node.parentElement?.closest('[data-shale-math]')) continue;
      let tex = node.getAttribute('data-shale-math') || node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      if (!tex) tex = saved.find(value => {
        const math = new DOMParser().parseFromString(value.mathml, 'application/xml').documentElement;
        return math.textContent === node.textContent;
      })?.tex;
      if (!tex || tex.length > 20000) continue;
      const key = `${tex}:${node.getAttribute('display') === 'block'}:${presentation}`;
      const prior = maths.get(node);
      if (prior?.key === key && prior.output.isConnected) continue;
      // Old requests still occupy a slot in the host until their replies arrive.
      if (pending.size >= 24) break;
      const output = doc.createElement('span'), id = ++sequence;
      output.dataset.shaleMathOutput = 'true'; node.after(output);
      maths.set(node, { key, id, output });
      const cached = mathCache.get(key);
      if (cached) {
        const prefix = 'copy-' + id + '-';
        output.innerHTML = cached.replace(/wo-math-\d+-/g, match => prefix + match); (node as HTMLElement).style.setProperty('display', 'none', 'important');
        prior?.output.remove(); continue;
      }
      // Portable controls recreate MathML nodes on every state update. Reuse a
      // settled native rendering immediately; retain old output while a truly
      // changed formula is being typeset instead of painting an empty frame.
      pending.set(id, { node, output, key, prior: prior?.output });
      send('shale-frame-math', { id, tex, display: node.getAttribute('display') === 'block' });
    }
    measure();
  };
  const schedule = () => { if (!scheduled) { scheduled = true; requestAnimationFrame(scan); } };
  const observer = new MutationObserver(schedule);
  observer.observe(doc.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src', 'data-shale-math', 'display', 'font-size', 'text-anchor'] });
  const positions = new MutationObserver(records => {
    if (records.some(change => (change.target as Element).localName === 'text')) schedule();
  });
  positions.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ['x','y','dx','dy','transform','fill','dominant-baseline'] });
  const resize = new ResizeObserver(schedule); resize.observe(doc.body);
  win.addEventListener('message', event => {
    if (event.source !== parent || event.data?.token !== token) return;
    const value = event.data;
    if (value.type === 'shale-frame-presentation') {
      const css = String(value.css || '');
      if (css !== rules) { rules = css; style.textContent = css; }
      fixedHeight = Number.isFinite(value.fixedHeight) && value.fixedHeight > 0 ? Math.min(30000, value.fixedHeight) : null;
      const layout = fixedHeight === null ? '' : `html,body{height:${fixedHeight}px!important;overflow:hidden!important}#interactive-root{height:100%!important;min-height:0!important;overflow:hidden!important}[data-shale-frame-fill]{box-sizing:border-box!important;width:100%!important;max-width:none!important;height:100%!important;min-height:0!important;margin:0!important;overflow:auto!important}body:not(:has([data-shale-frame-fill])){overflow:auto!important}`;
      if (sizing.textContent !== layout) sizing.textContent = layout;
      for (const font of value.fonts || []) if (Number.isSafeInteger(font.id) && !fontRequests.has(font.id)) {
        fontRequests.add(font.id); send('shale-frame-font', { id: font.id });
      }
      doc.documentElement.dataset.theme = value.dark ? 'dark' : 'light';
      doc.documentElement.style.colorScheme = value.dark ? 'dark' : 'light';
      foreground = String(value.foreground || '');
      const next = css + ':' + String(value.revision);
      if (presentation !== next) mathCache.clear();
      presentation = next;
      // Existing SVG currentColor follows the same foreground as native text.
      doc.documentElement.style.color = foreground;
      const start = firstPaint;
      firstPaint = undefined;
      start?.();
      // An offscreen sandbox can have rAF suspended until it intersects the viewport.
      // Measure drawings and answer HTML before scrolling, including their formula labels.
      if (measureImmediately) scan();
      else schedule();
    } else if (value.type === 'shale-frame-font-result' && value.bytes instanceof ArrayBuffer) {
      const face = new FontFace(value.family, value.bytes, { weight: value.weight, style: value.style });
      void face.load().then(font => { doc.fonts.add(font); schedule(); }, () => {});
    } else if (value.type === 'shale-frame-math-result' && typeof value.html === 'string') {
      const item = pending.get(value.id); pending.delete(value.id); schedule();
      if (!value.html) {
        if (item && maths.get(item.node)?.id === value.id) {
          item.prior?.remove(); (item.node as HTMLElement).style.removeProperty('display');
        }
        return;
      }
      if (item) {
        if (mathCache.size >= 256) mathCache.delete(mathCache.keys().next().value!);
        mathCache.set(item.key, value.html);
      }
      if (!item?.node.isConnected || !item.output.isConnected) return;
      if (maths.get(item.node)?.id !== value.id) { item.output.remove(); return; }
      item.output.innerHTML = value.html;
      item.prior?.remove();
      (item.node as HTMLElement).style.setProperty('display', 'none', 'important');
      schedule();
    }
  });
  win.addEventListener('resize', schedule);
  doc.fonts?.addEventListener('loadingdone', schedule);
  send('shale-frame-ready'); schedule();
}
