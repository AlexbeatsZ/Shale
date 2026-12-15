import { expect, it } from 'vitest';
import { localControlProxy, pollReady } from './mcpLauncher';

it('only accepts primary loopback HTTP proxies, including IPv6', () => {
  expect(localControlProxy('PROXY 127.0.0.1:7897; DIRECT')).toBe('http://127.0.0.1:7897');
  expect(localControlProxy('PROXY localhost:8080')).toBe('http://localhost:8080');
  expect(localControlProxy('PROXY [::1]:8080')).toBe('http://[::1]:8080');
});
it('preserves direct, non-loopback and authenticated routes without exporting them', () => {
  for (const value of ['DIRECT; PROXY 127.0.0.1:7897', 'PROXY localhost:0', 'PROXY localhost:65536',
    'PROXY a:b@localhost:7777', 'PROXY 127.0.0.1.bad.test:80', 'PROXY example.com:7897',
    'SOCKS5 localhost:7897', 'PROXY localhost:80/path', '']) expect(localControlProxy(value)).toBeUndefined();
});
it('does not treat a locally ready process or stale successes as a cloud connection', () => {
  const now = Date.now();
  const details = { last_success: new Date(now - 30000).toISOString(), consecutive_failures: 0 };
  expect(pollReady({ status: 'ok', details }, now)).toBe(true);
  expect(pollReady({ status: 'ok', details }, now + 60000)).toBe(false);
  expect(pollReady({ status: 'unknown', details: { consecutive_failures: 0 } }, now)).toBe(false);
  expect(pollReady({ status: 'degraded', details: { ...details, http_status: 403 } }, now)).toBe(false);
  expect(pollReady({ status: 'ok', details: { ...details, consecutive_failures: 1 } }, now)).toBe(false);
  expect(pollReady(undefined)).toBe(false);
});
