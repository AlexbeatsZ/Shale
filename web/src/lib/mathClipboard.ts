import TurndownService from 'turndown';

const units = 'alr-math, .katex-display, .katex, mjx-container, math, [data-math-source], [data-latex-source], script[type^="math/tex"]';
const sourceAttributes = ['data-alr-tex', 'data-math-source', 'data-latex-source', 'data-latex', 'data-tex', 'alttext'];

function texSource(element: Element): string | undefined {
  for (const name of sourceAttributes) {
    const value = element.getAttribute(name);
    if (value?.trim()) return value;
  }
  const annotation = element.querySelector('annotation[encoding="application/x-tex"], annotation[encoding="application/x-latex"], annotation[encoding="TeX"], annotation[encoding="LaTeX"]');
  if (annotation?.textContent?.trim()) return annotation.textContent;
  const script = element.matches('script[type^="math/tex"]') ? element : element.querySelector('script[type^="math/tex"]');
  if (script?.textContent?.trim()) return script.textContent;
  // MathJax exposes data-latex inside its output; use it only if it is the
  // complete root, never concatenate multiple subexpressions.
  const root = element.querySelector('svg > g[data-latex], math[alttext]');
  if (root) for (const name of ['data-latex', 'alttext']) {
    const value = root.getAttribute(name);
    if (value?.trim()) return value;
  }
}

/** Recover authoritative TeX in detached clipboard HTML; no glyph/MathML reverse conversion. */
export function mathClipboardText(plain: string, html?: string): string {
  if (!html) return plain;
  const document = new DOMParser().parseFromString(html, 'text/html');
  const root = document.body;
  // An HTML fragment consisting only of a MathJax source script is parsed into
  // <head>. It is inert here and must still reach the same extraction path.
  root.prepend(...document.head.querySelectorAll('script[type^="math/tex"]'));
  return markdownFragment(root, plain, false);
}

/** Consume a detached selection. Clipboard pastes only opt in for actual math. */
export function markdownFragment(root: Element, plain: string, rich: boolean): string {
  const document = root.ownerDocument;
  root.querySelectorAll('[data-alr-hidden]').forEach(node => node.remove());
  const formulas: string[] = [];
  const tokenPrefix = 'SHALEMATH' + crypto.getRandomValues(new Uint32Array(4)).join('') + 'TOKEN';
  for (const element of root.querySelectorAll(units)) {
    if (!root.contains(element) || element.closest('pre, code')) continue;
    const tex = texSource(element);
    if (!tex) continue;
    const display = element.matches('.katex-display') || element.getAttribute('data-alr-display') === 'block' ||
      ['block', 'true'].includes(element.getAttribute('display') ?? '') || element.getAttribute('data-math-display') === 'true' ||
      /mode\s*=\s*display/.test(element.getAttribute('type') ?? '') || !!element.closest('[data-d-block], .math-block');
    const mark = display ? '$$' : '$';
    const source = /^(?:\$\$[\s\S]*\$\$|\\\[[\s\S]*\\\]|\\\([\s\S]*\\\))$/.test(tex.trim()) ? tex : mark + tex + mark;
    const token = tokenPrefix + formulas.length + 'END'; formulas.push(source);
    const replacement = document.createElement(display ? 'div' : 'span'); replacement.textContent = token;
    element.replaceWith(replacement);
  }
  if (!formulas.length && (!rich || !root.querySelector('strong, b, i, em, a[href], pre, code, li, blockquote, h1, h2, h3, h4, h5, h6, p + p'))) return plain;
  root.querySelectorAll('script, style, .alr-copy, .alr-copy-button, mjx-assistive-mathml').forEach(node => node.remove());
  let markdown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' }).turndown(root);
  formulas.forEach((source, index) => { markdown = markdown.split(tokenPrefix + index + 'END').join(source); });
  return markdown;
}
