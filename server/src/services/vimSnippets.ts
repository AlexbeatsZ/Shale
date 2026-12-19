import { promises as fs } from 'node:fs';
import path from 'node:path';
import { applyEdits, modify } from 'jsonc-parser';
import { z } from 'zod';
import { readTextFile } from './textFile.js';
import { parseConfiguration, readVaultConfiguration, vaultConfigurationIdentity, writeVaultConfiguration } from './vaultConfiguration.js';

const settings = z.object({ enabled: z.array(z.string()).default([]) });
const changed = () => Object.assign(new Error('笔记库或 Vim 片段设置已更改，请刷新后重试'), { status: 409 });

export async function readVimSnippets() {
  const { root, vault } = await vaultConfigurationIdentity();
  // This also checks the .shale directory and refuses symlinked configuration.
  const source = await readVaultConfiguration('vim.jsonc', vault);
  const { enabled } = settings.parse(source.exists ? parseConfiguration(source.content) : {});
  const directory = path.join(root, '.shale', 'snippets');
  let names: string[] = [];
  try {
    if ((await fs.lstat(directory)).isSymbolicLink()) throw new Error('Vim 片段目录不能是符号链接');
    names = (await fs.readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isFile() && /\.vimrc$/i.test(entry.name))
      .map(entry => entry.name).sort();
  } catch (error: any) { if (error.code !== 'ENOENT') throw error; }
  const snippets = await Promise.all(names.map(async name => {
    if (!enabled.includes(name)) return { name, enabled: false };
    try {
      const file = path.join(directory, name);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('片段须为不超过 1 MiB 的普通文件');
      return { name, enabled: true, content: (await readTextFile(file)).content };
    } catch (error) { return { name, enabled: true, error: String(error) }; }
  }));
  if ((await vaultConfigurationIdentity()).vault !== vault) throw changed();
  return { vault, revision: source.revision, snippets };
}

export async function setVimSnippetEnabled(input: { vault: string; revision?: string; name: string; enabled: boolean }) {
  const current = await readVimSnippets();
  if (input.vault !== current.vault || input.revision !== current.revision ||
      !current.snippets.some(item => item.name === input.name)) throw changed();
  const source = await readVaultConfiguration('vim.jsonc', input.vault);
  if (input.revision !== source.revision) throw changed();
  const { enabled } = settings.parse(source.exists ? parseConfiguration(source.content) : {});
  const names = enabled.filter(name => name !== input.name);
  if (input.enabled) names.push(input.name);
  const raw = source.content || '{}';
  const content = applyEdits(raw, modify(raw, ['enabled'], names,
    { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }));
  await writeVaultConfiguration({ ...source, content });
  return readVimSnippets();
}
