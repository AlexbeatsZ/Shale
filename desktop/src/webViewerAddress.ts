export const webViewerPartition = 'persist:shale-webviewer';

export function parseWebViewerUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return;
  try {
    const url = new URL(value);
    if (!url.username && !url.password) return url;
  } catch {
    // An invalid address is not a navigation target.
  }
}

/**
 * Electron's default user agent adds the app and Electron product tokens.
 * Sites treat that as an embedded or unsupported browser and may switch to
 * reduced rendering, so web guests present the underlying Chromium agent.
 */
export function browserUserAgent(agent: string, appName: string): string {
  const escaped = appName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return agent
    .replace(/\sElectron\/\S+/g, '')
    .replace(new RegExp(`\\s${escaped}/\\S+`, 'gi'), '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
