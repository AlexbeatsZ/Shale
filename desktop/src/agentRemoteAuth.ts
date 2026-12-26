import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import express from 'express';
import { mcpAuthRouter, createOAuthMetadata } from '@modelcontextprotocol/sdk/server/auth/router.js';
import type { AuthorizationParams, OAuthServerProvider } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidClientMetadataError, InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';

const hash = (v: string) => createHash('sha256').update(v).digest('base64url');
const secret = () => randomBytes(32).toString('base64url');
const timestamp = () => Math.floor(Date.now() / 1000);
const callbacks = new Set([
  'https://chatgpt.com/connector_platform_oauth_redirect',
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);
function allowed(url: string) {
  if (callbacks.has(url)) return true;
  if (/^https:\/\/chatgpt\.com\/connector\/oauth\/[a-zA-Z0-9_-]{1,128}$/.test(url)) return true;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) return true;
  } catch { /* invalid url */ }
  return false;
}
interface Flow extends AuthorizationParams { client: string; until: number; label?: string }
interface Grant {
  id: string; client: string; label: string; access: string; refresh: string;
  expires: number; until: number;
}
interface Store { binding: string; clients: OAuthClientInformationFull[]; grants: Grant[] }

export function savePrivate(file: string, object: unknown) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID();
  writeFileSync(tmp, JSON.stringify(object), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, file);
}

function savePrivateText(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID();
  writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' });
  renameSync(tmp, file);
}

/** Per-profile loopback bearer token stored outside access.json so OAuth grants remain untouched. */
export function localTokenStore(dir: string, drop: (id: string) => void) {
  const file = path.join(dir, 'local-token');
  let token = '';
  if (existsSync(file)) {
    const existing = readFileSync(file, 'utf8').trim();
    if (/^[\w-]{32,128}$/.test(existing)) token = existing;
  }
  if (!token) {
    token = secret();
    savePrivateText(file, token + '\n');
  }
  function verify(candidate: string) {
    const a = Buffer.from(candidate);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  }
  function reset() {
    token = secret();
    savePrivateText(file, token + '\n');
    drop('local');
    return token;
  }
  return {
    get token() { return token; },
    verify,
    reset,
  };
}

// Login is interactive only during pairing. The menu and OAuth form never send a code to a model.
export function remoteAuth(dir: string, origin: string, vault: string, drop: (id: string) => void) {
  const resource = origin + '/mcp';
  const file = path.join(dir, 'access.json');
  const binding = hash(resource + '\n' + vault);
  let db: Store = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { binding, clients: [], grants: [] };
  if (db.binding !== binding) throw Error('授权目录与入口或仓库不匹配。');
  const pending = new Map<string, Flow>(), codes = new Map<string, Flow>();
  const invites = new Map<string, number>();
  function prune() {
    for (const map of [pending, codes]) for (const [k, v] of map) if (v.until <= timestamp()) map.delete(k);
    for (const [k, until] of invites) if (until <= timestamp()) invites.delete(k);
  }
  function save(update: Partial<Store>) {
    const next = { ...db, ...update };
    next.grants = next.grants.filter(g => g.until > timestamp());
    next.clients = next.clients.filter(c => (c.client_id_issued_at ?? 0) + 86400 * 7 > timestamp() ||
      next.grants.some(g => g.client === c.client_id));
    savePrivate(file, next);
    db = next;
  }
  function revoke(id: string) {
    save({ grants: db.grants.filter(g => g.id !== id) });
    drop(id);
  }
  function issue(client: string, label: string, id = randomUUID() as string) {
    const access = secret(), refresh = secret();
    const grant: Grant = { id, client, label, access: hash(access), refresh: hash(refresh),
      expires: timestamp() + 3600, until: timestamp() + 90 * 86400 };
    save({ grants: [...db.grants.filter(g => g.id !== id), grant] });
    return { access_token: access, token_type: 'Bearer', expires_in: 3600, refresh_token: refresh, scope: 'shale' };
  }
  function check(target?: URL, scopes?: string[]) {
    if ((target && target.href !== resource) || scopes?.some(s => !['shale', 'offline_access'].includes(s)))
      throw new InvalidGrantError('Invalid resource or scope');
  }
  function codeFor(client: string, raw: string) {
    const flow = codes.get(hash(raw));
    if (!flow || flow.client !== client || flow.until <= timestamp()) throw new InvalidGrantError('Invalid grant');
    return flow;
  }
  function verify(token: string) {
    const digest = hash(token);
    return db.grants.find(g => g.access === digest && g.expires > timestamp() && g.until > timestamp());
  }
  const provider: OAuthServerProvider = {
    clientsStore: {
      getClient(id) {
        if (id === 'https://chatgpt.com/oauth/client.json') return {
          client_id: id, redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'], token_endpoint_auth_method: 'none',
        };
        return db.clients.find(c => c.client_id === id);
      },
      registerClient(info) {
        if (!info.redirect_uris.length || info.redirect_uris.length > 8 || info.redirect_uris.some(url => !allowed(url)) ||
            !['client_secret_post', 'none'].includes(info.token_endpoint_auth_method ?? 'client_secret_post') ||
            db.clients.length >= 2000) throw new InvalidClientMetadataError('Unsupported client');
        const client = { ...info, client_id: randomUUID(), client_id_issued_at: timestamp() };
        const record = { client_id: client.client_id, client_id_issued_at: client.client_id_issued_at,
          redirect_uris: client.redirect_uris, token_endpoint_auth_method: client.token_endpoint_auth_method,
          client_secret: client.client_secret && hash(client.client_secret) };
        save({ clients: [...db.clients, record] });
        return client;
      },
    },
    async authorize(client, params, res) {
      prune();
      check(params.resource, params.scopes);
      if (!allowed(params.redirectUri) || !/^[\w-]{43}$/.test(params.codeChallenge) || pending.size >= 256)
        throw new InvalidGrantError('Invalid grant');
      const flow = secret();
      pending.set(flow, { ...params, client: client.client_id, until: timestamp() + 600 });
      const redirectOrigin = new URL(params.redirectUri).origin;
      res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${redirectOrigin}; frame-ancestors 'none'; base-uri 'none'`);
      res.type('html').send('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>连接 Shale</title>' +
        '<style>body{font:17px/1.6 system-ui;max-width:25em;margin:9vh auto;padding:1.3em;color:#152d31}input,button{box-sizing:border-box;width:100%;font:inherit;padding:.6em .8em;border:1px solid #849495;border-radius:8px;margin:.35em 0 1em}button{background:#075853;color:white;cursor:pointer}p{color:#36545a}</style>' +
        '<h1>连接 Shale</h1><p>仅连接你自己的 AI 客户端账号。权限跟随本机学习助手。完全访问允许读取本机文件、修改文件、运行命令及使用已连接的服务。</p>' +
        '<form method="post" action="/pair" autocomplete="off"><input type="hidden" name="flow" value="' + flow + '">' +
        '<label>连接别名<input name="label" required maxlength="48" placeholder="方便以后单独撤销"></label>' +
        '<label>一次性配对码<input name="invite" type="password" required autocomplete="one-time-code" placeholder="Shale 右侧 MCP 面板或文件菜单生成"></label>' +
        '<button>授权并返回客户端</button></form><p>配对码 10 分钟内有效。请勿将它发到对话里。</p></html>');
    },
    async challengeForAuthorizationCode(client, code) { return codeFor(client.client_id, code).codeChallenge; },
    async exchangeAuthorizationCode(client, code, _verifier, redirect, target) {
      const flow = codeFor(client.client_id, code);
      check(target);
      if (redirect !== flow.redirectUri || !flow.label) throw new InvalidGrantError('Invalid grant');
      codes.delete(hash(code));
      return issue(client.client_id, flow.label);
    },
    async exchangeRefreshToken(client, token, scopes, target) {
      check(target, scopes);
      const digest = hash(token);
      const g = db.grants.find(x => x.refresh === digest && x.client === client.client_id && x.until > timestamp());
      if (!g) throw new InvalidGrantError('Invalid grant');
      return issue(g.client, g.label, g.id);
    },
    async revokeToken(client, { token }) {
      const digest = hash(token);
      const g = db.grants.find(x => x.client === client.client_id && (x.access === digest || x.refresh === digest));
      if (g) revoke(g.id);
    },
    async verifyAccessToken(token) {
      const g = verify(token);
      if (!g) throw new InvalidTokenError('Invalid token');
      return { token, clientId: g.client, scopes: ['shale'], expiresAt: g.expires, resource: new URL(resource) };
    },
  };
  const router = express.Router();
  router.use(express.urlencoded({ extended: false, limit: '16kb' }));
  router.post('/pair', (req, res) => {
    prune();
    const { flow, invite, label } = req.body ?? {};
    const ctx = pending.get(flow);
    if (req.get('origin') !== origin || !ctx || typeof invite !== 'string' || !invites.has(hash(invite.trim())) ||
        typeof label !== 'string' || !/^[\p{L}\p{N}._ @-]{1,48}$/u.test(label.trim()) || !label.trim()) {
      res.status(400).type('text').send('请检查连接别名和配对码，或重新发起连接。');
      return;
    }
    pending.delete(flow);
    invites.delete(hash(invite.trim()));
    const code = secret();
    codes.set(hash(code), { ...ctx, until: timestamp() + 90, label: label.trim() });
    const url = new URL(ctx.redirectUri);
    url.searchParams.set('code', code);
    url.searchParams.set('iss', origin + '/');
    if (ctx.state !== undefined) url.searchParams.set('state', ctx.state);
    res.redirect(303, url.href);
  });
  // SDK client authentication compares the posted field with the stored field.
  // Normalize both to the digest so the registration secret never lands on disk.
  router.use(['/token', '/revoke'], (req, _res, next) => {
    if (typeof req.body?.client_secret === 'string') req.body.client_secret = hash(req.body.client_secret);
    next();
  });
  router.use((req, _res, next) => {
    if (req.url === '/.well-known/oauth-protected-resource') req.url += '/mcp';
    next();
  });
  const meta = createOAuthMetadata({ provider, issuerUrl: new URL(origin), scopesSupported: ['shale'] });
  router.get('/.well-known/oauth-authorization-server', (_req, res) => {
    res.json({ ...meta, authorization_response_iss_parameter_supported: true });
  });
  router.get('/.well-known/oauth-authorization-server/mcp', (_req, res) => {
    res.json({ ...meta, authorization_response_iss_parameter_supported: true });
  });
  router.use('/authorize', (_req, res, next) => {
    const location = res.location.bind(res);
    res.location = url => {
      const target = new URL(url);
      target.searchParams.set('iss', meta.issuer);
      return location(target.href);
    };
    next();
  });
  router.use(mcpAuthRouter({
    provider,
    issuerUrl: new URL(origin),
    resourceServerUrl: new URL(resource),
    scopesSupported: ['shale'],
    resourceName: 'Shale',
    clientRegistrationOptions: { rateLimit: { max: 120 }, clientSecretExpirySeconds: 0 },
  }));
  return {
    router, resource, verify, revoke,
    authorized(id: string) { return db.grants.some(g => g.id === id && g.until > timestamp()); },
    invite() {
      prune();
      const raw = randomBytes(18).toString('base64url');
      invites.set(hash(raw), timestamp() + 600);
      return raw;
    },
    list() {
      prune();
      return db.grants.filter(g => g.until > timestamp()).map(({ id, label, until }) => ({ id, label, until }));
    },
  };
}
