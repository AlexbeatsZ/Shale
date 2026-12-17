import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { VaultFolderSchema } from '../../server/src/contracts/filePlacement';
import { compactionInstructions } from './agentContext';
import { studyInstructions } from './agentTypes';

// Take one snapshot for the entire turn, including summary calls and overflow retries.
export async function readAgentPrompts(dataDir: string, expectedVault: string) {
  const { vault } = JSON.parse(await fs.readFile(path.join(dataDir, 'settings.json'), 'utf8'));
  const root = path.resolve(vault.path);
  const key = process.platform === 'win32' ? root.toLowerCase() : root;
  if (createHash('sha256').update(key).digest('base64url') !== expectedVault)
    throw Error('笔记库已切换，请重新打开学习对话。');
  const folder = VaultFolderSchema.parse(vault.agentFolder ?? '');
  const defaults = { instructions: studyInstructions, compaction: compactionInstructions };
  if (!folder) return defaults;
  const directory = path.join(await fs.realpath(root), folder, 'Prompts');
  async function prompt(name: string, fallback: string) {
    const file = path.join(directory, name);
    try {
      const stat = await fs.lstat(file);
      if (!stat.isFile() || path.relative(file, await fs.realpath(file)) !== '')
        throw Error(name + ' 必须是学习目录中的普通文件，不能通过符号链接读取。');
      if (stat.size > 32768) throw Error(name + ' 超过 32 KiB，请缩短提示词。');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await fs.readFile(file)).trim();
      if (!text) throw Error(name + ' 为空，请填写提示词或移除文件以使用默认值。');
      return text;
    } catch (error: any) {
      if (error.code === 'ENOENT') return fallback;
      throw error;
    }
  }
  return {
    instructions: await prompt('System.md', defaults.instructions),
    compaction: await prompt('Compaction.md', defaults.compaction),
  };
}
