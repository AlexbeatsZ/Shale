import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import express from 'express';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';

const state = vi.hoisted(() => ({ root: '' }));
vi.mock('./calloutConfiguration.js', () => ({ readCalloutConfiguration: async () => ({ configuration: { types: {} } }) }));
vi.mock('./search.js', () => ({ qmd: {} }));
vi.mock('./virtualDocuments.js', () => ({ resolveVirtualDocument: async () => undefined }));
vi.mock('./fileupdates.js', () => ({ rebuildFileIndexes: async (callback: () => Promise<void>) => callback() }));
vi.mock('./vaultindex.js', () => ({ rebuildVaultIndex: async () => {} }));
vi.mock('./settings.js', () => ({ getSettings: async () => ({ vault: { path: state.root }, search: { chinese: { enabled: false } } }) }));

import { searchRouter } from '../routes/search.js';
import { errorHandler } from '../middleware/error.js';

const base = path.join(os.tmpdir(), '.agents');
let fixture = '', listener: Server | undefined;
const pageId = '8c5e5902-c547-4e5c-b375-cb02e6d25991';

beforeEach(async () => {
  await fs.mkdir(base, { recursive: true });
  fixture = await fs.mkdtemp(path.join(base, 'search-agent-output-'));
  state.root = path.join(fixture, 'vault');
  await fs.mkdir(path.join(state.root, '.shale-agent', 'outputs', pageId), { recursive: true });
  await fs.writeFile(path.join(state.root, '.shale-agent', 'outputs', pageId, '答案.md'), '# answer');
});

afterEach(async () => {
  if (listener) await new Promise<void>((resolve, reject) => listener!.close(error => error ? reject(error) : resolve()));
  listener = undefined;
  if (path.dirname(fixture) !== base) throw new Error('Refusing to clean outside fixture parent');
  await fs.rm(fixture, { recursive: true, force: true });
});

it('resolves a published Agent artifact through the normal content-link endpoint', async () => {
  const app = express();
  app.use('/api', searchRouter);
  app.use(errorHandler);
  listener = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => listener!.once('listening', resolve));
  const url = `http://127.0.0.1:${(listener.address() as { port: number }).port}/api/resolve?target=${encodeURIComponent(`.shale-agent/outputs/${pageId}/答案.md`)}`;
  const response = await fetch(url);
  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toMatchObject({
    status: 'resolved', path: `.shale-agent/outputs/${pageId}/答案.md`,
  });
});
