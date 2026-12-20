import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const state = vi.hoisted(() => ({ root: '' }));
vi.mock('./settings.js', () => ({ getSettings: async () => ({ vault: { path: state.root } }) }));

import { resolveAgentOutput } from './vaultFile.js';

const base = path.join(os.tmpdir(), '.agents');
let fixture = '';
const pageId = '8c5e5902-c547-4e5c-b375-cb02e6d25991';

beforeEach(async () => {
  await fs.mkdir(base, { recursive: true });
  fixture = await fs.mkdtemp(path.join(base, 'vault-agent-output-'));
  state.root = path.join(fixture, 'vault');
  await fs.mkdir(path.join(state.root, '.shale-agent', 'outputs', pageId), { recursive: true });
  await fs.writeFile(path.join(state.root, '.shale-agent', 'outputs', pageId, '答案.md'), '# answer');
});

afterEach(async () => {
  if (path.dirname(fixture) !== base) throw new Error('Refusing to clean outside fixture parent');
  await fs.rm(fixture, { recursive: true, force: true });
});

it('resolves a published Agent Markdown artifact while keeping the work tree private', async () => {
  await expect(resolveAgentOutput(`.shale-agent/outputs/${pageId}/答案.md`))
    .resolves.toBe(`.shale-agent/outputs/${pageId}/答案.md`);
  await expect(resolveAgentOutput(`.shale-agent/outputs/${pageId}/missing.md`)).resolves.toBeUndefined();
  await expect(resolveAgentOutput(`.shale-agent/work.tmp/${pageId}/答案.md`)).resolves.toBeUndefined();
  await expect(resolveAgentOutput(`.shale-agent/outputs/${pageId}/../答案.md`)).resolves.toBeUndefined();
});

it('rejects symlinked published artifacts', async () => {
  const target = path.join(state.root, '.shale-agent', 'outputs', pageId, '链接.md');
  await fs.symlink(path.join(state.root, '.shale-agent', 'outputs', pageId, '答案.md'), target);
  await expect(resolveAgentOutput(`.shale-agent/outputs/${pageId}/链接.md`)).resolves.toBeUndefined();
});
