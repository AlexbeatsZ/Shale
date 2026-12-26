import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { z } from 'zod/v4';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { localTokenStore, remoteAuth, savePrivate } from './agentRemoteAuth';
import { remoteTools, type RemoteEnvironment } from './agentRemoteTools';

const DEFAULT_PORT = 18749;
const HTTPS_ORIGIN = z.string().refine(v => {
  try { const u = new URL(v); return u.protocol === 'https:' && u.origin === v; } catch { return false; }
}, '请输入完整的 HTTPS 域名（不含路径），例如 https://shale.example.com');

const configSchema = z.strictObject({
  origin: HTTPS_ORIGIN.optional(),
  port: z.int().min(1024).max(65535).default(DEFAULT_PORT),
  vault: z.string().regex(/^[\w-]{43}$/),
  enabled: z.boolean(),
  plusFingerprint: z.string().regex(/^[\w-]{43}$/).optional(),
});

export type RemoteMcpConfig = z.infer<typeof configSchema>;

export interface RemoteMcpState {
  enabled: boolean;
  running: boolean;
  port: number;
  origin: string;
  localUrl: string;
  remoteUrl: string;
  localConfig: string;
  connections: { id: string; label: string; until: number }[];
  vaultMismatch: boolean;
  error: string;
}

export interface RemoteMcpConfigInput {
  port?: number;
  origin?: string;
}

const vaultDigest = (vaultPath: string) =>
  createHash('sha256').update(process.platform === 'win32' ? path.resolve(vaultPath).toLowerCase() : path.resolve(vaultPath)).digest('base64url');

function currentVaultHash(dataDir: string): string | undefined {
  try {
    const raw = JSON.parse(readFileSync(path.join(dataDir, 'settings.json'), 'utf8')) as { vault?: { path?: string } };
    return raw.vault?.path ? vaultDigest(raw.vault.path) : undefined;
  } catch {
    return undefined;
  }
}

function localClientConfig(port: number, token: string) {
  return JSON.stringify({
    mcpServers: {
      shale: {
        url: `http://127.0.0.1:${port}/mcp`,
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  }, null, 2);
}

const ALLOWED_BROWSER_ORIGINS = new Set(['https://chatgpt.com', 'https://claude.ai', 'https://claude.com']);

export interface RunningRemote {
  invite(): string;
  revoke(id: string): void;
  list(): { id: string; label: string; until: number }[];
  url: string;
  localUrl: string;
  localToken: string;
  resetLocalToken(): string;
  port: number;
  origin: string;
  stop(): void;
  disable(): void;
}

export async function startRemote(options: Pick<RemoteEnvironment, 'dataDir' | 'pdf' | 'approve' | 'server'>): Promise<RunningRemote | undefined> {
  const dir = path.join(path.dirname(options.dataDir), 'agent-remote');
  const config = path.join(dir, 'config.json');
  if (!existsSync(config)) return;
  const settings = configSchema.parse(JSON.parse(readFileSync(config, 'utf8')));
  const { origin, port, vault, plusFingerprint } = settings;
  if (!settings.enabled) return;

  const localAuth = localTokenStore(dir, id => runtime.drop(id));
  const oauth = origin ? remoteAuth(dir, origin, vault, id => runtime.drop(id)) : undefined;
  const runtime = remoteTools({
    ...options,
    dir,
    vault,
    plusFingerprint,
    authorized: id => id === 'local' || !!oauth?.authorized(id),
  });

  const loopbackHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const publicHost = origin ? new URL(origin).host : undefined;
  const localUrl = `http://127.0.0.1:${port}/mcp`;

  // Never mount the native app, static files, IPC, web sockets or the local /api routes here.
  const app = express();
  app.disable('x-powered-by');
  app.disable('etag');
  app.enable('strict routing');
  app.enable('case sensitive routing');
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    const host = req.get('host') ?? '';
    const reqOrigin = req.get('origin');
    const isLoopback = loopbackHosts.has(host);
    const isPublic = !!publicHost && host === publicHost;
    if (!isLoopback && !isPublic) { res.sendStatus(403); return; }
    if (isLoopback) {
      // Loopback direct entry is for local native/CLI MCP clients, never arbitrary websites.
      if (reqOrigin && !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(reqOrigin)) {
        res.sendStatus(403); return;
      }
      res.locals.entry = 'local';
    } else {
      if (reqOrigin && reqOrigin !== origin && !ALLOWED_BROWSER_ORIGINS.has(reqOrigin)) {
        res.sendStatus(403); return;
      }
      res.locals.entry = 'public';
    }
    delete req.headers['x-forwarded-for'];
    delete req.headers.forwarded;
    next();
  });

  if (oauth) {
    app.use((req, res, next) => {
      if (res.locals.entry !== 'public') { next(); return; }
      oauth.router(req, res, next);
    });
  }

  app.all(/^\/\.well-known\/(?:oauth-protected-resource|oauth-authorization-server)(?:\/.*)?$/, (_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.all('/mcp', (req, res, next) => {
    const token = /^Bearer ([\w-]{32,128})$/i.exec(req.get('authorization') ?? '')?.[1];
    if (res.locals.entry === 'local') {
      if (!token || !localAuth.verify(token)) {
        res.set('WWW-Authenticate', 'Bearer realm="shale-local"');
        res.status(401).json({ error: 'invalid_token' });
        return;
      }
      res.locals.grant = { id: 'local', label: '本机客户端' };
    } else {
      const grant = token && oauth?.verify(token);
      if (!grant) {
        res.set('WWW-Authenticate', 'Bearer resource_metadata="' + origin + '/.well-known/oauth-protected-resource/mcp", scope="shale"');
        res.status(401).json({ error: 'invalid_token' });
        return;
      }
      res.locals.grant = { id: grant.id, label: grant.label };
    }
    if (req.method !== 'POST') { res.set('Allow', 'POST').sendStatus(405); return; }
    next();
  });

  app.post('/mcp', express.json({ limit: '8mb', inflate: false }), async (req, res) => {
    try {
      const { id, label } = res.locals.grant as { id: string; label: string };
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

  // Allow long-running document conversions, commands, and delegated model calls.
  const listener = http.createServer({ requestTimeout: 360_000, headersTimeout: 15_000, keepAliveTimeout: 65_000 }, app);
  listener.maxConnections = 64;
  try {
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(port, '127.0.0.1', () => { listener.removeListener('error', reject); resolve(); });
    });
  } catch (e) { runtime.close(); throw e; }

  function stop() {
    runtime.close();
    listener.close();
    listener.closeAllConnections();
  }
  return {
    invite: () => {
      if (!oauth) throw Error('请先配置公网 HTTPS 域名再生成配对码。');
      return oauth.invite();
    },
    revoke: id => { oauth?.revoke(id); },
    list: () => oauth?.list() ?? [],
    url: oauth?.resource ?? localUrl,
    localUrl,
    get localToken() { return localAuth.token; },
    resetLocalToken: () => localAuth.reset(),
    port,
    origin: origin ?? '',
    stop,
    disable() { savePrivate(config, { ...settings, enabled: false }); stop(); },
  };
}

export class RemoteMcpService {
  private readonly dir: string;
  private readonly configFile: string;
  private running?: RunningRemote;
  private lastError = '';

  constructor(private readonly options: Pick<RemoteEnvironment, 'dataDir' | 'pdf' | 'approve' | 'server'> & {
    changed?: () => void;
    log?: (message: string) => void;
  }) {
    this.dir = path.join(path.dirname(options.dataDir), 'agent-remote');
    this.configFile = path.join(this.dir, 'config.json');
  }

  private readConfig(): RemoteMcpConfig | undefined {
    if (!existsSync(this.configFile)) return undefined;
    try {
      return configSchema.parse(JSON.parse(readFileSync(this.configFile, 'utf8')));
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : '远程学习助手配置无效';
      return undefined;
    }
  }

  private ensureConfig(patch: Partial<RemoteMcpConfig> = {}): RemoteMcpConfig {
    const existing = this.readConfig();
    const vault = patch.vault ?? existing?.vault ?? currentVaultHash(this.options.dataDir);
    if (!vault) throw Error('请先打开笔记库后再启用远程学习助手。');
    const next: RemoteMcpConfig = {
      enabled: patch.enabled ?? existing?.enabled ?? false,
      port: patch.port ?? existing?.port ?? DEFAULT_PORT,
      vault,
      ...(patch.origin !== undefined ? (patch.origin ? { origin: patch.origin } : {}) : (existing?.origin ? { origin: existing.origin } : {})),
      ...(existing?.plusFingerprint ? { plusFingerprint: existing.plusFingerprint } : {}),
    };
    const validated = configSchema.parse(next);
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    savePrivate(this.configFile, validated);
    return validated;
  }

  get active() { return this.running; }

  async start(): Promise<RemoteMcpState> {
    this.lastError = '';
    if (this.running) {
      this.running.stop();
      this.running = undefined;
    }
    const cfg = this.readConfig();
    if (!cfg?.enabled) {
      this.options.changed?.();
      return this.inspect();
    }
    try {
      this.running = await startRemote(this.options);
      this.options.log?.(`remote-mcp started on 127.0.0.1:${cfg.port}${cfg.origin ? ` (${cfg.origin})` : ' (local-only)'}`);
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : '远程学习助手启动失败';
      this.options.log?.(`remote-mcp failed: ${this.lastError}`);
    }
    this.options.changed?.();
    return this.inspect();
  }

  stop(): void {
    if (this.running) {
      this.running.stop();
      this.running = undefined;
      this.options.changed?.();
    }
  }

  inspect(): RemoteMcpState {
    const cfg = this.readConfig();
    const port = this.running?.port ?? cfg?.port ?? DEFAULT_PORT;
    const origin = this.running?.origin ?? cfg?.origin ?? '';
    const activeVault = currentVaultHash(this.options.dataDir);
    const localToken = this.running?.localToken ?? (existsSync(path.join(this.dir, 'local-token'))
      ? readFileSync(path.join(this.dir, 'local-token'), 'utf8').trim() : '');
    const connections = this.running?.list() ?? (() => {
      if (!cfg?.origin) return [];
      try { return remoteAuth(this.dir, cfg.origin, cfg.vault, () => {}).list(); } catch { return []; }
    })();
    return {
      enabled: !!cfg?.enabled,
      running: !!this.running,
      port,
      origin,
      localUrl: `http://127.0.0.1:${port}/mcp`,
      remoteUrl: origin ? `${origin}/mcp` : '',
      localConfig: localToken ? localClientConfig(port, localToken) : '',
      connections,
      vaultMismatch: !!(cfg && activeVault && cfg.vault !== activeVault),
      error: this.lastError,
    };
  }

  async setEnabled(enabled: boolean): Promise<RemoteMcpState> {
    if (enabled) {
      this.ensureConfig({ enabled: true });
      return this.start();
    }
    if (existsSync(this.configFile)) this.ensureConfig({ enabled: false });
    this.stop();
    this.lastError = '';
    this.options.changed?.();
    return this.inspect();
  }

  async configure(input: RemoteMcpConfigInput): Promise<RemoteMcpState> {
    const port = input.port !== undefined ? Number(input.port) : undefined;
    const origin = input.origin !== undefined ? input.origin.trim().replace(/\/+$/, '') : undefined;
    if (origin) HTTPS_ORIGIN.parse(origin);
    if (port !== undefined && (!Number.isInteger(port) || port < 1024 || port > 65535)) {
      throw Error('端口须为 1024 到 65535 之间的整数。');
    }
    const existing = this.readConfig();
    const activeVault = currentVaultHash(this.options.dataDir);
    const cfg = this.ensureConfig({
      ...(port !== undefined ? { port } : {}),
      ...(origin !== undefined ? { origin } : {}),
      ...(existing && activeVault && existing.vault !== activeVault ? { vault: activeVault } : {}),
    });
    if (cfg.enabled) return this.start();
    this.lastError = '';
    this.options.changed?.();
    return this.inspect();
  }

  createInvite(): string {
    if (!this.running) throw Error('请先启用远程学习助手。');
    return this.running.invite();
  }

  revoke(id: string): RemoteMcpState {
    if (this.running) {
      this.running.revoke(id);
    } else {
      const cfg = this.readConfig();
      if (cfg?.origin) remoteAuth(this.dir, cfg.origin, cfg.vault, () => {}).revoke(id);
    }
    this.options.changed?.();
    return this.inspect();
  }

  resetLocalToken(): RemoteMcpState {
    if (this.running) {
      this.running.resetLocalToken();
    } else {
      localTokenStore(this.dir, () => {}).reset();
    }
    this.options.changed?.();
    return this.inspect();
  }
}
