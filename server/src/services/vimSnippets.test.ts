import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readVimSnippets, setVimSnippetEnabled } from './vimSnippets.js';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('./vaultFile.js', async original => ({ ...await original<typeof import('./vaultFile.js')>(), getVaultRoot: async () => fixture.root }));
let dir: string;
beforeEach(async () => {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  fixture.root = await fs.mkdtemp(path.join(base, 'vim-snippets-'));
  dir = path.join(fixture.root, '.shale', 'snippets');
});
afterEach(() => fs.rm(fixture.root, { recursive: true, force: true }));

it('reads no files by default, enables individual snippets and rejects stale settings', async () => {
  const initial = await readVimSnippets();
  expect(initial.snippets).toEqual([]);
  await expect(fs.access(dir)).rejects.toThrow();
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'theme.css'), '');
  await fs.writeFile(path.join(dir, '.vimrc'), 'nmap a gg');
  await fs.writeFile(path.join(dir, '中文.vimrc'), 'imap jj <Esc>');
  await fs.symlink(path.join(dir, 'theme.css'), path.join(dir, 'link.vimrc'));
  const first = await readVimSnippets();
  expect(first.snippets).toEqual([{ name: '.vimrc', enabled: false }, { name: '中文.vimrc', enabled: false }]);
  const saved = await setVimSnippetEnabled({ ...first, name: '中文.vimrc', enabled: true });
  expect(saved.snippets[1]).toEqual({ name: '中文.vimrc', enabled: true, content: 'imap jj <Esc>' });
  await expect(setVimSnippetEnabled({ ...first, name: '.vimrc', enabled: true })).rejects.toMatchObject({ status: 409 });
  await expect(setVimSnippetEnabled({ ...saved, name: '../outside.vimrc', enabled: true })).rejects.toThrow();
  await expect(setVimSnippetEnabled({ ...saved, vault: 'other', name: '.vimrc', enabled: true })).rejects.toThrow();
  const off = await setVimSnippetEnabled({ ...saved, name: '中文.vimrc', enabled: false });
  expect(off.snippets).toEqual(first.snippets);
});

it('isolates invalid UTF-8 and preserves unrelated JSONC when toggling another file', async () => {
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, '..', 'vim.jsonc');
  await fs.writeFile(file, '// keep\n{"other": 42, "enabled": ["broken.vimrc"]}');
  await fs.writeFile(path.join(dir, 'broken.vimrc'), Buffer.from([255]));
  await fs.writeFile(path.join(dir, 'good.vimrc'), 'nmap X Y');
  const before = await readVimSnippets();
  const saved = await setVimSnippetEnabled({ ...before, name: 'good.vimrc', enabled: true });
  expect(saved.snippets[0]).toMatchObject({ error: expect.stringContaining('UTF-8') });
  expect(saved.snippets[1]).toMatchObject({ content: 'nmap X Y' });
  expect(await fs.readFile(file, 'utf8')).toContain('// keep\n{"other": 42');
});
