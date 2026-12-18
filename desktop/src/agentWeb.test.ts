import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { safeAnswer } from '@shale/markdown-core';
import { executeWeb, webTool, webReferences } from './agentWeb';

const mocks = vi.hoisted(() => ({
  resolveHost: vi.fn(), resolveProxy: vi.fn(), fetchHop: vi.fn(), direct: vi.fn(),
}));
vi.mock('electron', () => ({ session: { fromPartition: () => mocks } }));
vi.mock('./userscripts/network', () => ({ fetchHop: mocks.fetchHop }));
vi.mock('node:https', () => ({ default: { get: mocks.direct } }));

const url = 'https://example.org/doc';
const env = () => new AbortController();
const reply = (source: string, status = 200, headers = {}) => ({
  status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers }, bytes: Buffer.from(source),
});
const doc = reply(`<title>文档</title><base href="/guide/"><main>1[a]2[a]3
  <script>alert('script')</script><p hidden>hidden</p><style>body{}</style>
  <a href="next?q=one&amp;t=two">下一页</a><a href="javascript:alert()">unsafe</a>
  <a href="http://127.0.0.1">private</a><a href="next?q=one&amp;t=two">重复</a></main>`);
beforeEach(() => {
  vi.resetAllMocks();
  mocks.resolveHost.mockResolvedValue({ endpoints: [{ address: '93.184.216.34' }] });
  mocks.resolveProxy.mockResolvedValue('PROXY localhost:80');
  mocks.fetchHop.mockResolvedValue(doc);
});
afterEach(() => vi.useRealTimers());

it('queries Bing in Chinese and English, decodes destination URLs and removes duplicates and non-public links', async () => {
  const target = 'https://example.org/doc?a=one&b=two';
  const item = (href: string) => '<li class="b_algo"><h2><a href="' + href + '">标题 &amp; <strong>文本</strong></a></h2><p>摘要</p></li>';
  mocks.fetchHop.mockResolvedValue(reply('<ul>' + item('https://www.bing.com/ck/a?u=a1' + Buffer.from(target).toString('base64url')) +
    item(target) + item('http://localhost/') + '</ul>'));
  expect(webTool.name).toBe('web_search');
  expect(await executeWeb({ query: '国家博物馆', limit: 1 }, env())).toMatchObject({
    engine: 'Bing', results: [{ title: '标题 & 文本', url: target, snippet: '摘要' }], next: 1,
  });
  expect(mocks.fetchHop.mock.calls[0][0]).toContain('https://cn.bing.com/search?');
  const page = await executeWeb({ query: 'search', offset: 2 }, env());
  expect(page).toMatchObject({ results: [{ url: target }] });
  expect(mocks.fetchHop.mock.calls[1][0]).toBe('https://www.bing.com/search?q=search&first=3');
  expect(mocks.fetchHop.mock.calls[1][2]).toMatchObject({ method: 'GET', anonymous: true, maxBytes: 3 * 1024 * 1024 });
});

it('opens text without executing HTML, pages literal matches and follows the original link only in this turn', async () => {
  const session = env();
  const next = 'https://example.org/guide/next?q=one&t=two';
  const page = await executeWeb({ action: 'open', url, limit: 5 }, session);
  expect(page).toMatchObject({ url, title: '文档', text: '1[a]2', next: 5, links: [{ id: 1, url: next, title: '下一页' }] });
  const find = { action: 'find', url, query: '[A]', limit: 1 };
  const a = await executeWeb(find, session);
  expect(a).toMatchObject({ matches: [{ offset: 1 }], next: 4 });
  expect(JSON.stringify(a)).not.toMatch(/script|hidden|body/);
  expect(await executeWeb({ ...find, offset: 4 }, session)).toMatchObject({ matches: [{ offset: 5 }] });
  const follow = { action: 'follow', url, link: 1 };
  await expect(executeWeb(follow, env())).rejects.toThrow('先用 open');
  expect(await executeWeb(follow, session)).toMatchObject({ url: next });
  expect(mocks.fetchHop.mock.calls.map(c => c[0])).toEqual([url, url, url, next]);
});

it('denies local addresses, non-web schemes, credentials, injected headers and private resolution', async () => {
  for (const bad of ['file:///note', 'ftp://example.org', 'https://user:pass@example.org', 'https://example.org:9443',
    'http://127.1', 'http://0x7f000001', 'http://[::ffff:127.0.0.1]', 'http://[fc00::1]', 'http://[::1]', 'https://[2::1]',
    'http://10.1.2.3', 'http://169.254.169.254', 'http://198.18.0.2', 'http://host.local.', 'http://host']) {
    await expect(executeWeb({ action: 'open', url: bad }, env())).rejects.toThrow('公开网页');
  }
  await expect(executeWeb({ action: 'open', url, headers: {} }, env())).rejects.toThrow('参数无效');
  expect(mocks.resolveHost).not.toHaveBeenCalled();
  mocks.resolveHost.mockResolvedValue({ endpoints: [{ address: '93.184.216.34' }, { address: '192.168.0.1' }] });
  await expect(executeWeb({ action: 'open', url }, env())).rejects.toThrow('私网');
  mocks.resolveHost.mockResolvedValue({ endpoints: [{ address: '198.18.0.7' }] });
  mocks.resolveProxy.mockResolvedValue('DIRECT');
  await expect(executeWeb({ action: 'open', url }, env())).rejects.toThrow('私网');
  expect(mocks.direct).not.toHaveBeenCalled();
  expect(mocks.fetchHop).not.toHaveBeenCalled();
  mocks.resolveProxy.mockResolvedValue('PROXY loopback:1234');
  await expect(executeWeb({ action: 'open', url }, env())).resolves.toMatchObject({ title: '文档' });
});

it('checks each redirect, limits chains, rejects unsupported content and reports search challenges', async () => {
  const open = { action: 'open', url };
  mocks.fetchHop.mockResolvedValueOnce(reply('', 302, { location: '/next' })).mockResolvedValueOnce(reply('', 302, { location: 'http://localhost' }));
  await expect(executeWeb(open, env())).rejects.toThrow('重定向');
  expect(mocks.resolveHost).toHaveBeenCalledTimes(2);
  mocks.fetchHop.mockResolvedValue(reply('', 301, { location: url }));
  await expect(executeWeb(open, env())).rejects.toThrow('次数过多');
  mocks.fetchHop.mockResolvedValueOnce(reply('binary', 200, { 'content-type': 'application/octet-stream' }));
  await expect(executeWeb(open, env())).rejects.toThrow('文本页面');
  mocks.fetchHop.mockResolvedValueOnce(reply('captcha'));
  await expect(executeWeb({ query: 'test' }, env())).rejects.toThrow('验证');
});

it('pins a DIRECT connection to the validated DNS answer', async () => {
  mocks.resolveProxy.mockResolvedValue('DIRECT');
  mocks.direct.mockImplementation((_url, { lookup }) => {
    const callback = vi.fn();
    lookup('example.org', { all: true }, callback);
    expect(callback).toHaveBeenCalledWith(null, [{ address: '93.184.216.34', family: 4 }]);
    throw Error('no external requests');
  });
  await expect(executeWeb({ action: 'open', url }, env())).rejects.toThrow('no external requests');
  expect(mocks.fetchHop).not.toHaveBeenCalled();
});

it('aborts immediately and bounds the entire action even during DNS resolution', async () => {
  vi.useFakeTimers();
  mocks.resolveHost.mockImplementation(() => new Promise(() => {}));
  const stopped = env();
  const task = executeWeb({ action: 'open', url }, stopped);
  stopped.abort(Error('stopped'));
  await expect(task).rejects.toThrow('stopped');
  const timer = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
  try {
    const pending = executeWeb({ action: 'open', url }, env());
    expect(timeout).toHaveBeenCalledWith(20000);
    timer.abort();
    await expect(pending).rejects.toThrow('超时');
    expect(mocks.fetchHop).not.toHaveBeenCalled();
  } finally { timeout.mockRestore(); }
});

it('provides ordinary Shale Markdown links, distinguishes snippets and skips cited pages', () => {
  const opened = new Set([url + '(2)?a=![x]', 'javascript:evil']);
  const results = new Set([url]);
  const links = webReferences('已核对', opened, results);
  expect(links).toContain('[example.org](https://example.org/doc%282%29?a=%21%5Bx%5D)');
  expect(links).not.toContain('javascript');
  expect(safeAnswer('资料' + links)).toEqual('资料' + links);
  expect(webReferences('已搜索', new Set(), results)).toContain('搜索结果');
  expect(webReferences('已核对' + links, opened, results)).toBe('');
});
