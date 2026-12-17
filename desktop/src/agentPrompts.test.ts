import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readAgentPrompts } from './agentPrompts';
import { studyInstructions } from './agentTypes';
import { compactionInstructions } from './agentContext';

it('reads only the active Vault prompt files and applies independent defaults', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shale-prompts-'));
  try {
    const vault = path.join(root, 'vault');
    const directory = path.join(vault, '06 Agents', 'Prompts');
    const id = createHash('sha256').update(process.platform === 'win32' ? vault.toLowerCase() : vault).digest('base64url');
    const configure = (agentFolder: string) => fs.writeFile(path.join(root, 'settings.json'),
      JSON.stringify({ vault: { path: vault, agentFolder } }));
    const load = () => readAgentPrompts(root, id);
    await fs.mkdir(directory, { recursive: true });
    await configure('06 Agents');
    expect(await load()).toEqual({ instructions: studyInstructions, compaction: compactionInstructions });
    const file = path.join(directory, 'System.md');
    await fs.writeFile(file, '学习要求\n');
    expect(await load()).toEqual({ instructions: '学习要求', compaction: compactionInstructions });
    await expect(readAgentPrompts(root, 'other')).rejects.toThrow('切换');
    await fs.writeFile(file, '   ');
    await expect(load()).rejects.toThrow('为空');
    await fs.writeFile(file, '密'.repeat(12000));
    await expect(load()).rejects.toThrow('32 KiB');
    if (process.platform !== 'win32') {
      await fs.unlink(file);
      await fs.symlink(path.join(root, 'settings.json'), file);
      await expect(load()).rejects.toThrow('符号链接');
    }
    await configure('../other');
    await expect(load()).rejects.toThrow();
    await configure('');
    expect((await load()).instructions).toBe(studyInstructions);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
