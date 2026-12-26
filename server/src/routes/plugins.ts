import { Router } from 'express';
import { asyncHandler } from '../middleware/error.js';
import * as plugins from '../services/plugins.js';

export const pluginsRouter = Router();

pluginsRouter.get('/', asyncHandler(async (_req, res) => res.json({ plugins: await plugins.listInstalled() })));

pluginsRouter.post('/adapter', asyncHandler(async (req, res) => {
  if(typeof req.body?.path !== 'string' || typeof req.body?.op !== 'string') { res.status(400).json({ error: 'path and op required' }); return; }
  res.json(await plugins.adapterOperation(req.body.op, req.body.path, req.body));
}));
const MAX_PROXY_BYTES = 16 * 1024 * 1024;
function isBlockedProxyHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0.0.0.0' || host === '::') return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host) || /^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^(?:fc|fd|fe80:)/i.test(host)) return true;
  return false;
}
pluginsRouter.post('/request', asyncHandler(async (req, res) => {
  const options = req.body ?? {};
  if (typeof options.url !== 'string' || !options.url) { res.status(400).json({ error: 'HTTP(S) URL required' }); return; }
  let url: URL;
  try { url = new URL(options.url); } catch { res.status(400).json({ error: 'Invalid URL' }); return; }
  if (!['http:', 'https:'].includes(url.protocol)) { res.status(400).json({ error: 'HTTP(S) URL required' }); return; }
  if (isBlockedProxyHost(url.hostname)) { res.status(403).json({ error: 'Local or private network targets are not allowed' }); return; }
  const response = await fetch(url, { method: options.method ?? 'GET', headers: options.headers, body: options.body, signal: AbortSignal.timeout(30000) });
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_PROXY_BYTES) {
          void reader.cancel().catch(() => {});
          res.status(413).json({ error: 'Response exceeds 16 MiB limit' });
          return;
        }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
  }
  const bytes = Buffer.concat(chunks, total);
  res.json({ status: response.status, headers: Object.fromEntries(response.headers), base64: bytes.toString('base64') });
}));
pluginsRouter.get('/:id/data', asyncHandler(async (req, res) => res.json({ data: await plugins.readPluginData(req.params.id) })));
pluginsRouter.put('/:id/data', asyncHandler(async (req, res) => {
  await plugins.writePluginData(req.params.id, req.body?.data ?? null); res.json({ ok: true });
}));

pluginsRouter.patch(
  '/:id/enabled',
  asyncHandler(async (req, res) => {
    await plugins.setEnabled(req.params.id, Boolean(req.body?.enabled));
    res.json({ ok: true });
  }),
);

// Serve plugin assets to the browser loader.
pluginsRouter.get(
  '/:id/:asset',
  asyncHandler(async (req, res) => {
    const asset = req.params.asset;
    if (!['main.js', 'styles.css', 'manifest.json'].includes(asset)) {
      res.status(400).json({ error: 'invalid asset' });
      return;
    }
    const body = await plugins.getPluginAsset(req.params.id, asset as any);
    const type =
      asset === 'main.js'
        ? 'application/javascript'
        : asset === 'styles.css'
          ? 'text/css'
          : 'application/json';
    res.setHeader('Content-Type', type).send(body);
  }),
);
