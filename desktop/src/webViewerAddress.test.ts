import { describe, expect, it } from 'vitest';
import { browserUserAgent } from './webViewerAddress';

describe('browserUserAgent', () => {
  it('removes the app and Electron tokens and keeps the Chromium agent', () => {
    const agent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Shale/0.1.118 Chrome/142.0.7444.59 Electron/45.5.0 Safari/537.36';
    expect(browserUserAgent(agent, 'Shale')).toBe('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.7444.59 Safari/537.36');
  });

  it('leaves an agent without those tokens unchanged', () => {
    const agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
    expect(browserUserAgent(agent, 'Shale')).toBe(agent);
  });
});
