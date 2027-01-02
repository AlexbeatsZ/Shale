import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SourceDocument } from '@shale/markdown-core';
import { readTextFile, writeTextFile } from '../../server/src/services/textFile';
import { boardHeader, boardReader, blockLine, inkLine } from '../../web/src/lib/board';
import { type Context, executeTool } from './agentTools';

const file = '演算.md';
const ink = inkLine('a', [{ x: -1.5, y: 8, pressure: 0.5, time: 0 }], false);
const original = '\uFEFF' + boardHeader.replaceAll('\n', '\r\n') + ink + blockLine('b', 32, 16, 240, '原文\n第二行') + '保留末尾';
let ctx: Context, absolute: string, draft: string | undefined, writes: number;
let beforeSave: (() => Promise<void>) | undefined;
const call = (action: string, args: object = {}) => executeTool('edit_board', { path: file, action, ...args }, ctx);
const disk = () => readTextFile(absolute);
const base = async () => ({ base_revision: (await disk()).revision });

beforeEach(async () => {
  const tmp = path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', '.agents');
  await fs.mkdir(tmp, { recursive: true });
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmp, 'shale-board-')));
  ctx = { root, vaultId: 'fixture', mode: 'full', pageId: 'page', approve: vi.fn(async () => false),
    signal: new AbortController().signal, operationsUrl: 'http://127.0.0.1:12345/api/operations/call' };
  absolute = path.join(root, file);
  await fs.writeFile(absolute, original);
  draft = beforeSave = undefined;
  writes = 0;
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(new Headers(init.headers).get('X-Vault-Identity')).toBe(ctx.vaultId);
    expect(url.origin).toBe('http://127.0.0.1:12345');
    if (init.method === 'GET') {
      expect(url.searchParams.get('path')).toBe(file);
      expect(url.searchParams.get('board')).toBe('1');
      return Response.json({ ...await disk(), path: file, vault: ctx.vaultId });
    }
    const body = JSON.parse(String(init.body));
    expect(body.content).toBeUndefined();
    expect(body.boardChanges.length).toBeGreaterThan(0);
    const doc = new SourceDocument((await disk()).content);
    doc.apply(body.boardChanges);
    if (draft) return Response.json({ error: '未保存' }, { status: 409 });
    expect(url.pathname).toBe('/api/files/content');
    expect(init.method).toBe('PUT');
    expect(body.path).toBe(file);
    expect(body.baseRevision).toBe((await disk()).revision);
    await beforeSave?.();
    writes++;
    const result = await writeTextFile(absolute, doc.raw, body.baseRevision);
    return Response.json({ ok: true, path: file, ...result });
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(ctx.root, { recursive: true, force: true });
});

it('reads paged state, inserts, updates and moves snapped Markdown without rewriting original bytes', async () => {
  const initial = await base();
  await expect(call('state', { limit: 1 })).resolves.toMatchObject({
    revision: initial.base_revision, next: 1, total: 2, objects: [{ kind: 'ink', id: 'a' }],
  });
  await expect(call('state', { offset: 1 })).resolves.toMatchObject({ objects: [{ id: 'b', x: 2, y: 1, width: 15 }] });
  const result = await call('insert', { ...initial, x: -1.7, y: 4.2, markdown: '# 解答\r\n$$x$$' }) as { object: { id: string } };
  expect(result).toMatchObject({ revision: (await disk()).revision, object: { x: -2, y: 4, width: 24, preview: '# 解答\n$$x$$' } });
  const id = result.object.id;
  await call('update', { ...await base(), id, markdown: '**修改**', width: 10.7 });
  await expect(call('move', { ...await base(), id, x: 8, y: -3 })).resolves.toMatchObject({
    object: { id, x: 8, y: -3, width: 11, preview: '**修改**' },
  });
  expect((await disk()).content).toBe(original + '\n' + blockLine(id, 128, -48, 176, '**修改**'));
  expect(ctx.approve).not.toHaveBeenCalled();
  expect(writes).toBe(3);
});

it.each(['line', 'arrow', 'circle', 'ellipse', 'rectangle', 'stroke'])('draws, moves and selectively erases a red %s as one object', async shape => {
  const output = await call('draw', { ...await base(), shape, points: [[0.25, -1.25], [4.1, 2.1]], color: 'red' }) as { object: { id: string } };
  const id = output.object.id;
  const items = boardReader()(new SourceDocument((await disk()).content).text);
  expect(items).toHaveLength(3);
  expect(items[2]).toMatchObject({ id, kind: 'ink', color: 'red', straight: shape === 'line' });
  if (shape === 'circle') expect(output.object).toMatchObject({ x: -5, y: -6, right: 5, bottom: 4 });
  else if (shape === 'stroke') expect(output.object).toMatchObject({ x: 0.25, y: -1.25 });
  else expect(output.object).toMatchObject({ x: 0, y: -1, right: 4, bottom: 2 });
  await expect(call('move', { ...await base(), id, x: 3, y: 7 })).resolves.toMatchObject({ object: { color: 'red' } });
  await expect(call('erase', { ...await base(), ids: [id, 'b'] })).rejects.toThrow('笔迹');
  await expect(call('erase', { ...await base(), ids: [id] })).resolves.toMatchObject({ erased: [id] });
  expect((await disk()).content).toBe(original + '\n');
});

it('requires approval in ask mode and checks drafts again after the dialog', async () => {
  ctx.mode = 'ask';
  await call('state');
  expect(ctx.approve).not.toHaveBeenCalled();
  const args = { ...await base(), id: 'b', markdown: '新正文' };
  await expect(call('update', args)).rejects.toThrow('授权');
  ctx.approve = async () => { draft = 'unsaved'; return true; };
  await expect(call('update', args)).rejects.toThrow('未保存');
  expect(writes).toBe(0);
  expect((await disk()).content).toBe(original);
});

it('rejects missing and stale baselines and loses a save race without overwriting the newer content', async () => {
  const args = { id: 'b', x: 0, y: 2 };
  await expect(call('move', args)).rejects.toThrow('base_revision');
  await expect(call('move', { ...args, base_revision: 'old' })).rejects.toThrow('base_revision');
  expect(writes).toBe(0);
  beforeSave = () => fs.writeFile(absolute, original + '手写');
  await expect(call('move', { ...args, ...await base() })).rejects.toThrow();
  expect((await disk()).content).toBe(original + '手写');
});

it('rejects invalid paths, malformed edits and non-boards', async () => {
  for (const path of ['../x.md', '/x.md', 'C:\\x.md', '.shale/x.md', 'x.txt']) await expect(call('state', { path })).rejects.toThrow();
  await expect(call('update', { ...await base(), id: 'b', markdown: 'x\r<!-- end b -->\ny' })).rejects.toThrow();
  await expect(call('draw', { ...await base(), shape: 'rectangle', points: [[0,0],[0.2,2]] })).rejects.toThrow('尺寸');
  await fs.writeFile(absolute, '# ordinary');
  await expect(call('state')).rejects.toThrow('不是 Shale 白板');
  expect(writes).toBe(0);
});
