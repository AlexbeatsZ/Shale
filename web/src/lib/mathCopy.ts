/** Copy from the source owner, never MathJax glyph/accessibility output. */
export function mathCopyButton(source: () => string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'cm-reference-button cm-math-copy';
  button.textContent = '复制'; button.title = '复制公式 TeX'; button.setAttribute('aria-label', button.title);
  button.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
  button.addEventListener('click', event => {
    event.preventDefault(); event.stopPropagation();
    void navigator.clipboard.writeText(source()).then(() => { button.textContent = '已复制'; }, () => { button.textContent = '复制失败'; });
  });
  return button;
}
