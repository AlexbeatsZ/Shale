import '@kyralabs/m3e-elements/loading-indicator.js';

/**
 * Shared loading indicator sizes (styles/material-loading.css):
 * regular 48px, compact 28px, inline 16px. Each size sets the container
 * width/height and the active size together in px, keeping the 38/48 ratio.
 */
export type LoadingSize = 'regular' | 'compact' | 'inline';

export const DEFAULT_LOADING_LABEL = '正在加载';

export function loadingClassName(size: LoadingSize = 'regular') {
  return size === 'regular' ? 'material-loading' : `material-loading is-${size}`;
}

/**
 * Plain-DOM twin of components/LoadingIndicator: the same
 * `span.material-loading > m3e-loading-indicator[label]` structure, for
 * CodeMirror widgets, popovers and plugin hosts. The label is not visible text.
 */
export function createLoadingElement(doc: Document, options: { label?: string; size?: LoadingSize } = {}) {
  const host = doc.createElement('span');
  host.className = loadingClassName(options.size);
  const indicator = doc.createElement('m3e-loading-indicator');
  indicator.setAttribute('label', options.label ?? DEFAULT_LOADING_LABEL);
  host.append(indicator);
  return host;
}
