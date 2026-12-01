import type { IncomingMessage } from 'node:http';
import type { Request, Response, NextFunction } from 'express';

function loopback(host: string): boolean {
  return host === 'localhost' || host === '[::1]' || host === '::1' || /^127(?:\.\d{1,3}){3}$/.test(host);
}

/** One access rule for this personal, local-only application and its WebSocket. */
export function isLocalRequest(req: IncomingMessage, allowOpaqueOrigin = false, allowHtmlFrame = false): boolean {
  const peer = req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? '';
  if (!loopback(peer)) return false;
  if (req.headers['sec-fetch-dest'] === 'iframe' && !allowHtmlFrame) return false;
  try {
    if (!loopback(new URL(`http://${req.headers.host ?? ''}`).hostname)) return false;
    const origin = req.headers.origin;
    if (origin === 'null') return allowOpaqueOrigin;
    if (origin && (!['http:', 'https:'].includes(new URL(origin).protocol) || !loopback(new URL(origin).hostname))) return false;
    return true;
  } catch { return false; }
}

export function requireLocal(req: Request, res: Response, next: NextFunction): void {
  // This fixed public script is the only HTTP resource needed by opaque chart
  // frames. API and WebSocket callers retain the original origin requirement.
  const chartRuntime = (req.method === 'GET' || req.method === 'HEAD') && req.path === '/javascript-widget-runtime.js';
  let htmlPreview = false;
  try {
    htmlPreview = req.method === 'GET' && req.path === '/api/files/content' && req.query.htmlPreview === '1'
      && /\.html?$/i.test(String(req.query.path || '')) && req.headers['sec-fetch-dest'] === 'iframe'
      && new URL(req.headers.referer || '').origin === `${req.protocol}://${req.headers.host}`;
  } catch { /* Missing or foreign referrer must not open the frame exception. */ }
  if (isLocalRequest(req, chartRuntime, htmlPreview)) next();
  else res.status(403).json({ error: '仅允许本机访问' });
}
