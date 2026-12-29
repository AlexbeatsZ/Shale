import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { splitContinuation, collectSources, continuationMode, continuationStore } from './agentContinuation';
import type { InputItem } from './agentFunctions';
import type { AgentMode, AgentTurn } from './agentTypes';

const pair = (name: string, input: object, output: object): InputItem[] => [
  { type: 'function_call', name, arguments: JSON.stringify(input), call_id: 'lookup' },
  { type: 'function_call_output', output: JSON.stringify(output), call_id: 'lookup' },
];

it('keeps the original read boundary without commands, network or extensions', () => {
  expect((['vault', 'machine', 'ask', 'full'] as AgentMode[]).map(continuationMode))
    .toEqual(['vault', 'machine', 'machine', 'machine']);
});

it('carries successful lookup data only, including locators for page images', () => {
  const input = { path: '课件.pdf', action: 'render', pages: [3] };
  const data = collectSources([
    ...pair('view_document', input, { width: 100 }),
    { type: 'message', role: 'user', content: 'secret', images: ['secret'] },
    { type: 'reasoning', encrypted_content: 'secret', summary: [] },
    ...pair('exec_command', {}, { stdout: 'secret' }),
    ...pair('mcp_lookup', {}, { text: 'secret' }),
    ...pair('read_file', { encoding: 'base64' }, { text: 'secret' }),
    ...pair('read_file', {}, { encoding: 'base64', data: 'secret' }),
    ...pair('view_document', {}, { error: 'secret' }),
    pair('read_file', {}, {})[0],
    { type: 'function_call_output', call_id: 'wrong', output: '{"text":"secret"}' },
  ]);
  expect(data).toEqual([{ tool: 'view_document', input: JSON.stringify(input), output: '{"width":100}' }]);
});

it('prefers the latest evidence and limits both long results and the total size', () => {
  const previous = collectSources(pair('read_file', { path: '1' }, { text: 'stale' }));
  const updated = collectSources(pair('read_file', { path: '1' }, { text: 'new' }), previous);
  expect(updated.map(item => item.output)).toEqual(['{"text":"new"}']);
  const many = (length: number) => collectSources(Array.from({ length: 50 }, (_, i) =>
    pair('search_files', { query: String(i) }, { text: 'x'.repeat(length) + 'end' })).flat());
  expect(many(4)).toHaveLength(32);
  const excerpts = many(24000);
  expect(excerpts.reduce((n, s) => n + s.input.length + s.output.length, 0)).toBeLessThanOrEqual(64000);
  expect(excerpts.at(-1)?.input).toContain('49');
  expect(excerpts.at(-1)?.output).toMatch(/摘录.*end/);
});

it('isolates encrypted evidence across notes, edits, answers, accounts, models and access changes', async () => {
  const base = path.join(process.platform === 'darwin' ? '/tmp' : os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const root = await fs.mkdtemp(path.join(base, 'shale-resume-'));
  const turn: AgentTurn = { id: 'first', answerId: 'msg-a-1', pagePath: '课程.md', account: 'a',
    model: 'm', effort: '', messages: [{ role: 'user', text: '原题', images: ['fig.png'] }] };
  const sources = collectSources(pair('read_file', { path: 'a' }, { text: '原文' }));
  const secure = {
    async encrypt(value: string) { return Buffer.from(value).toString('base64'); },
    async decrypt(value: string) { return { result: Buffer.from(value, 'base64').toString(), legacy: false }; },
  };
  const store = (changes: Partial<AgentTurn> = {}, mode: AgentMode = 'full', page = 'v.p') =>
    continuationStore(root, secure, page, { ...turn, ...changes }, mode, (f, data) => fs.writeFile(f, data))!;
  try {
    expect(store({ answerId: undefined })).toBeUndefined();
    await store().save(sources);
    const file = path.join(root, 'continuations', 'v.p');
    expect(await fs.readFile(file, 'utf8')).not.toContain('原文');
    expect(await store({ id: 'second', continuation: '断点' }).read()).toEqual(sources);
    for (const other of [store({ account: 'b' }), store({ model: 'n' }), store({ pagePath: '另.md' }),
      store({ answerId: 'msg-a-2' }), store({}, 'vault'), store({}, 'full', 'v.q'),
      store({ messages: [{ role: 'user', text: '改题', images: ['fig.png'] }] }),
      store({ messages: [{ role: 'user', text: '原题' }] })]) expect(await other.read()).toEqual([]);
    await fs.writeFile(file, 'invalid');
    expect(await store().read()).toEqual([]);
    await store().clear();
    expect(await store().read()).toEqual([]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

it('preserves the exact original ordered prefix and keeps lookup data and partial text in a user item', () => {
  const original: InputItem[] = [
    { type: 'message', role: 'developer', content: '固定说明' },
    { type: 'message', role: 'user', content: '原题', images: ['image'] },
  ];
  const items: InputItem[] = [original[0], { type: 'message', role: 'user', content: '模板与资料', images: ['image'] }];
  splitContinuation(items, '原题', '上次查阅的内容和断点');
  expect(items.slice(0, 2)).toEqual(original);
  expect(items[2]).toMatchObject({ role: 'developer', content: expect.stringContaining('只读') });
  expect(items[3]).toEqual({ type: 'message', role: 'user', content: '上次查阅的内容和断点' });
  expect(() => splitContinuation([], '原题', '断点')).toThrow();
});
