import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import express from 'express';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { Server } from 'node:http';

const state = vi.hoisted(() => ({ root: '', data: '' }));
vi.mock('../services/settings.js', () => ({ getSettings: async () => ({ vault: { path: state.root, trash: '.trash' }, nativeFeatures: {} }) }));
vi.mock('../config.js', async importOriginal => ({ ...(await importOriginal<typeof import('../config.js')>()),
  config: { ...(await importOriginal<typeof import('../config.js')>()).config, get dataDir() { return state.data; } } }));
import { draftsRouter } from './drafts.js';
import { errorHandler } from '../middleware/error.js';

const base = path.join(os.tmpdir(), '.agents');
let fixture = '', listener: Server | undefined;
beforeEach(async () => {
  await fs.mkdir(base, { recursive: true });
  fixture = await fs.mkdtemp(path.join(base, 'drafts-route-'));
  state.root = path.join(fixture, 'vault'); state.data = path.join(fixture, 'data');
  await fs.mkdir(state.root);
});
afterEach(async () => {
  if (listener) await new Promise<void>(resolve => listener!.close(() => resolve()));
  listener = undefined;
  if (path.dirname(fixture) !== base) throw new Error('Refusing to clean outside fixture parent');
  await fs.rm(fixture, { recursive: true, force: true });
});

async function serve() {
  const server = express(); server.use(express.json()); server.use('/api/drafts', draftsRouter); server.use(errorHandler);
  listener = server.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => listener!.once('listening', resolve));
  return `http://127.0.0.1:${(listener.address() as { port: number }).port}/api/drafts`;
}
const post = (url: string, body: unknown) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const list = async (directory: string): Promise<string[]> => (await fs.readdir(directory, { recursive: true })).map(String);

it('keeps the latest unsaved text and every replaced disk version outside the Vault, and clears the draft once saved', async () => {
  const url = await serve();
  expect((await post(url, { path: 'a/note.md', content: 'v1', kind: 'draft' })).status).toBe(200);
  expect((await post(url, { path: 'a/note.md', content: 'v2', kind: 'draft' })).status).toBe(200);
  expect((await post(url, { path: 'a/note.md', content: 'disk', kind: 'disk' })).status).toBe(200);
  const files = (await list(path.join(state.data, 'drafts'))).filter(name => name.endsWith('.txt'));
  expect(files.some(name => name.endsWith('draft.txt'))).toBe(true);
  expect(files.some(name => name.includes('disk-'))).toBe(true);
  const draft = files.find(name => name.endsWith('draft.txt'))!;
  expect(await fs.readFile(path.join(state.data, 'drafts', draft), 'utf8')).toBe('v2');
  expect(await fs.readdir(state.root)).toEqual([]);
  expect((await fetch(`${url}?path=${encodeURIComponent('a/note.md')}`, { method: 'DELETE' })).status).toBe(200);
  expect((await list(path.join(state.data, 'drafts'))).some(name => name.endsWith('draft.txt'))).toBe(false);
});

it('refuses paths outside the Vault and malformed bodies', async () => {
  const url = await serve();
  expect((await post(url, { path: '../escape.md', content: 'x', kind: 'draft' })).status).toBe(400);
  expect((await post(url, { path: 'a.md', content: 'x', kind: 'other' })).status).toBe(400);
});
