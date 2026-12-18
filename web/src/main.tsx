import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { adoptMarkdownSyntax } from './lib/markdownSyntax';
import { useStore } from './lib/store';
import './styles/shale.css';
import './styles/plugins.css';
import './styles/material-expressive.css';
import './styles/material-settings.css';
import './styles/material-motion.css';
import './styles/material-loading.css';

window.shaleDesktop?.agent?.onPdf?.(async ({ name, input, data }) => {
  const { runPdfOperation } = await import('./lib/pdf/operations');
  return runPdfOperation(name, input, data);
});

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.DEV && location.pathname === '/__plugin-test') {
  void import('./dev/PluginHarness').then(({ default: Harness }) => root.render(<Harness />));
} else if (import.meta.env.DEV && location.pathname === '/__render-test') {
  void import('./dev/RenderHarness').then(({ default: Harness }) => root.render(<React.StrictMode><Harness /></React.StrictMode>));
} else {
  // Documents must be parsed with this Vault's grammar from the first render.
  void adoptMarkdownSyntax().then(message => {
    root.render(<React.StrictMode><App /></React.StrictMode>);
    if (message) setTimeout(() => useStore.getState().notify(message, 0));
  });
}
