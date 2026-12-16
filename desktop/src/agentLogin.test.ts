import { it, expect } from 'vitest';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { login, renew } from './agentLogin';
import { permission, type Transport } from './agentResponses';

it('binds a loopback code to its verified subject, nonce, issued client and rotating grant', async () => {
  const pair = await generateKeyPair('RS256');
  let nonce = '', redirect = '';
  const send: Transport = async (url, options) => {
    if (url.endsWith('jwks.json')) return Response.json({ keys: [await exportJWK(pair.publicKey)] });
    const params = new URLSearchParams(String(options.body));
    expect(params.get('client_id')).toBe('issued-test');
    if (params.get('grant_type') === 'refresh_token') {
      expect(params.get('refresh_token')).toBe('refresh-1');
      return Response.json({ access_token: 'second', refresh_token: 'refresh-2', expires_in: 1000 });
    }
    expect(params.get('code')).toBe('sample');
    expect(params.get('redirect_uri')).toBe(redirect);
    const token = await new SignJWT({ nonce }).setProtectedHeader({ alg: 'RS256' }).setIssuedAt()
      .setExpirationTime('5m').setIssuer('https://auth.openai.com').setAudience('issued-test').setSubject('student').sign(pair.privateKey);
    return Response.json({ id_token: token, access_token: 'first', refresh_token: 'refresh-1', expires_in: 60, scope: permission });
  };
  const g = await login(send, async url => {
    const p = new URL(url).searchParams;
    expect(p.get('client_id')).toBe('dynamic_agent_client');
    redirect = p.get('redirect_uri')!;
    nonce = p.get('nonce')!;
    expect((await fetch(redirect + '?state=other')).status).toBe(400);
    await fetch(redirect + '?' + new URLSearchParams({ code: 'sample', client_id: 'issued-test', state: p.get('state')! }));
  }, 'urn:uuid:' + crypto.randomUUID());
  expect(g.subject).toBe('student');
  expect(await renew(send, g)).toMatchObject({ access: 'second', refresh: 'refresh-2', subject: 'student', scope: permission });
}, 15000);
