import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { openAI, type Transport } from './agentResponses';

const issuer = 'https://auth.openai.com';
const random = () => randomBytes(32).toString('base64url');
export interface Grant {
  client: string; subject: string; email: string; access: string; refresh: string; expiry: number; scope: string;
}
async function exchange(fetch: Transport, client: string, fields: Record<string, string>, old?: Grant, nonce?: string): Promise<Grant> {
  const response = await fetch(issuer + '/api/accounts/oauth/token', {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, client_id: client, resource: openAI }).toString(),
  });
  if (!response.ok) throw Error('无法更新 ChatGPT 授权，请重新登录（HTTP ' + response.status + '）。');
  const token = await response.json();
  const refresh = token.refresh_token ?? old?.refresh;
  if (typeof token.access_token !== 'string' || !token.access_token || typeof refresh !== 'string' ||
      !refresh || !Number.isFinite(token.expires_in) || token.expires_in <= 0) throw Error('授权信息不完整。');
  let subject = old?.subject, email = old?.email;
  if (nonce || token.id_token) {
    const keys = await fetch(issuer + '/.well-known/jwks.json', { signal: AbortSignal.timeout(15000) });
    if (!keys.ok) throw Error('暂时无法验证登录身份。');
    const { payload } = await jwtVerify(token.id_token, createLocalJWKSet(await keys.json()), {
      issuer, audience: client, requiredClaims: ['exp', 'iat', 'sub'], clockTolerance: 5,
    });
    if ((nonce && payload.nonce !== nonce) || (old && payload.sub !== old.subject)) throw Error('登录身份与所选账号不符。');
    subject = payload.sub;
    if (typeof payload.email === 'string') email = payload.email;
  }
  if (!subject) throw Error('缺少账号身份。');
  return { client, subject, email: email || 'ChatGPT', access: token.access_token, refresh,
    expiry: Date.now() + token.expires_in * 1000, scope: String(token.scope ?? (nonce ? '' : old?.scope ?? '')) };
}
export function renew(fetch: Transport, old: Grant) {
  return exchange(fetch, old.client, { grant_type: 'refresh_token', refresh_token: old.refresh }, old);
}
export async function login(fetch: Transport, open: (url: string) => Promise<void>, host: string, old?: Grant) {
  const state = random(), nonce = random(), verifier = random();
  const listener = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    const address = listener.address();
    if (!address || typeof address === 'string') throw Error('无法启动本机登录回调。');
    const origin = '127.0.0.1:' + address.port, redirect_uri = 'http://' + origin + '/auth/callback';
    const query = new URLSearchParams({
      client_id: old?.client ?? 'dynamic_agent_client', ...(old ? {} : { agent_name_hint: 'Shale' }),
      ext_agent_host_id: host, redirect_uri, state, nonce, response_type: 'code',
      scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct', resource: openAI,
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    });
    const { code, client } = await new Promise<{ code: string; client: string }>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('登录超时。')), 180000);
      listener.once('close', () => clearTimeout(timer));
      listener.on('request', (req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        const url = new URL('http://' + origin + (req.url?.startsWith('/') ? req.url : '/'));
        const params = url.searchParams;
        if (req.method !== 'GET' || req.headers.host !== origin || url.pathname !== '/auth/callback' || params.get('state') !== state) {
          res.writeHead(400).end('无效请求'); return;
        }
        const client = params.get('client_id') ?? old?.client, code = params.get('code');
        if (!client || client === 'dynamic_agent_client' || (old && client !== old.client) || !code || params.has('error')) {
          res.writeHead(400).end('未完成授权。'); reject(Error('登录未完成，请重试。')); return;
        }
        res.end('请返回 Shale 查看登录结果。');
        resolve({ code, client });
      });
      void open(issuer + '/api/accounts/authorize?' + query).catch(() => reject(Error('无法打开系统浏览器。')));
    });
    return await exchange(fetch, client, { grant_type: 'authorization_code', code, redirect_uri, code_verifier: verifier }, old, nonce);
  } finally { listener.close(); listener.closeAllConnections(); }
}
