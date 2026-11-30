import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { readCalloutConfiguration, createCalloutConfiguration } from './calloutConfiguration.js';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('./vaultFile.js', async original => ({ ...await original<typeof import('./vaultFile.js')>(), getVaultRoot: async () => fixture.root }));
let directory: string;
let file: string;
beforeEach(async () => {
  const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
  directory = await fs.mkdtemp(path.join(base, 'callout-config-'));
  fixture.root = path.join(directory, 'vault'); await fs.mkdir(fixture.root);
  file = path.join(fixture.root, '.shale/callouts.jsonc');
});
afterEach(async () => { await fs.rm(directory, { recursive: true, force: true }); });
it('reads defaults without creating files; explicit creation preserves an existing file', async () => {
  const initial = await readCalloutConfiguration();
  expect(initial.configuration).toEqual({ types: {} });
  await expect(fs.access(path.join(fixture.root, '.shale'))).rejects.toThrow();
  const created = await createCalloutConfiguration(initial.source.vault);
  expect(created.source.exists).toBe(true);
  expect(created.configuration.types.proof.label).toBe('Proof');
  const raw = '// user-owned\n{"types":{"mine":{"label":"Custom result"}}}\n';
  await fs.writeFile(file, raw);
  const reread = await createCalloutConfiguration(initial.source.vault);
  expect(reread.source.content).toBe(raw);
  expect(reread.configuration.types.mine.label).toBe('Custom result');
});
it('rereads external edits and reports a malformed file without modifying it', async () => {
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, '{"types":{"proof":{"label":"First"}}}');
  expect((await readCalloutConfiguration()).configuration.types.proof.label).toBe('First');
  await fs.writeFile(file, '{"types":{"proof":{"label":"Second"}}}');
  expect((await readCalloutConfiguration()).configuration.types.proof.label).toBe('Second');
  await fs.writeFile(file, '{broken');
  await expect(readCalloutConfiguration()).rejects.toMatchObject({ status: 400 });
  expect(await fs.readFile(file, 'utf8')).toBe('{broken');
});
it('rejects stale Vault creation and never carries definitions to another Vault', async () => {
  const first = await readCalloutConfiguration();
  fixture.root = path.join(directory, 'other'); await fs.mkdir(fixture.root);
  await expect(createCalloutConfiguration(first.source.vault)).rejects.toMatchObject({ status: 409 });
  expect((await readCalloutConfiguration()).configuration).toEqual({ types: {} });
  await expect(fs.access(path.join(fixture.root, '.shale'))).rejects.toThrow();
});
it('rejects symlink configuration paths', async () => {
  await fs.mkdir(path.dirname(file));
  const outside = path.join(directory, 'outside.jsonc'); await fs.writeFile(outside, '{"types":{}}');
  await fs.symlink(outside, file);
  await expect(readCalloutConfiguration()).rejects.toThrow(/symbolic links/);
});
