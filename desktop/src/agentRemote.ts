import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { z } from 'zod/v4';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { remoteAuth, savePrivate } from './agentRemoteAuth';
import { remoteTools, type RemoteEnvironment } from './agentRemoteTools';

const schema = z.strictObject({
  origin: z.string().refine(v => { const u = new URL(v); return u.protocol === 'https:' && u.origin === v; }),
  port: z.number().int().min(1024).max(65535), vault: z.string().regex(/^[\w-]{43}$/),
  enabled: z.boolean(), plusFingerprint: z.string().regex(/^[\w-]{43}$/).optional(),
});
export async function startRemote(options: Pick<RemoteEnvironment, 'dataDir' | 'pdf' | 'approve' | 'server'>) {
  const dir = path.join(path.dirname(options.dataDir), 'agent-remote');
  const config = path.join(dir, 'config.json');
  if (!existsSync(config)) return;
  const settings = schema.parse(JSON.parse(readFileSync(config, 'utf8')));
  const { origin, vault, plusFingerprint } = settings;
  if (!settings.enabled) return;
  const auth = remoteAuth(dir, origin, vault, id => runtime.drop(id));
  const runtime = remoteTools({ ...options, dir, vault, plusFingerprint, authorized: auth.authorized });
  // Never mount the native app, static files, IPC, web sockets or the local /api routes here.
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.enable('strict routing');
  app.enable('case sensitive routing');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    if (req.get('host') !== new URL(origin).host || (req.get('origin') && ![origin, 'https://chatgpt.com'].includes(req.get('origin')!))) {
      res.sendStatus(403); return;
    }
    // One bounded registration/login quota across the proxy. No caller-controlled proxy identities.
    delete req.headers['x-forwarded-for'];
    delete req.headers.forwarded;
    next();
  });
  app.use(auth.router);
  app.all('/mcp', (req, res, next) => {
    const token = /^Bearer ([\w-]{43})$/i.exec(req.get('authorization') ?? '')?.[1];
    const grant = token && auth.verify(token);
    if (!grant) {
      res.set('WWW-Authenticate', 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource/mcp", scope="shale"');
      res.status(401).json({ error: 'invalid_token' }); return;
    }
    if (req.method !== 'POST') { res.set('Allow', 'POST').sendStatus(405); return; }
    res.locals.grant = { id: grant.id, label: grant.label };
    next();
  });
  app.post('/mcp', express.json({ limit: '2mb', inflate: false }), async (req, res) => {
    try {
      const { id, label } = res.locals.grant;
      const session = await runtime.open(id, label);
      const server = new Server({ name: 'shale-agent', version: '1.0.0' }, {
        instructions: session.instructions, capabilities: { tools: {} },
      });
      server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: session.catalog }));
      server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
        try { return await session.call(params.name, params.arguments ?? {}); }
        catch (err) {
          const message = err instanceof Error ? err.message.slice(0, 500) : '操作失败。';
          return { isError: true, content: [{ type: 'text' as const, text: message }] };
        }
      });
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.once('close', () => { void server.close().catch(() => {}); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.status(503).json({ error: 'remote_workspace_unavailable' });
      else res.end();
    }
  });
  app.use((_req, res) => { res.sendStatus(404); });
  const failed: express.ErrorRequestHandler = (_err, _req, res, _next) => { res.sendStatus(400); };
  app.use(failed);
  const listener = http.createServer({ requestTimeout: 30000, headersTimeout: 10000 }, app);
  listener.maxConnections = 64;
  try {
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(settings.port, '127.0.0.1', () => { listener.removeListener('error', reject); resolve(); });
    });
  } catch (e) { runtime.close(); throw e; }
  function stop() {
    runtime.close();
    listener.close();
    listener.closeAllConnections();
  }
  return { invite: auth.invite, revoke: auth.revoke, list: auth.list, url: auth.resource, stop,
    disable() { savePrivate(config, { ...settings, enabled: false }); stop(); } };
}
