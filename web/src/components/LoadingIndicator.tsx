import { createElement } from 'react';
import { DEFAULT_LOADING_LABEL, loadingClassName, type LoadingSize } from '../lib/loadingElement';

/** Compose's seven-shape choreography, via the pinned M3E web port. */
export default function LoadingIndicator({ label = DEFAULT_LOADING_LABEL, compact = false, size, onShown }: {
  label?: string; compact?: boolean; size?: LoadingSize; onShown?: () => void;
}) {
  return <span className={loadingClassName(size ?? (compact ? 'compact' : 'regular'))}
    onAnimationEnd={onShown && (event => {
      if (event.target === event.currentTarget && event.animationName === 'md-fade-in') onShown();
    })}>
    {createElement('m3e-loading-indicator', { label })}
  </span>;
}
