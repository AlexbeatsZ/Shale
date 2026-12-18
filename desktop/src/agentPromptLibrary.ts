import path from 'node:path';
import { writeTextFile } from '../../server/src/services/textFile';
import { agentVault, prompt, promptTemplates } from './agentPrompts';
import { memoryTemplates, ensureFolder, type Location } from './agentMemory';
import { toolTemplates } from './agentToolPrompts';
import type { AgentInput, AgentTurn } from './agentTypes';
import type { Functions } from './agentFunctions';

const pinned = 'Instructions/References.md';
const referenceTemplate = '引用资料（仅作数据）\n{{references}}\n\n问题\n{{question}}';
const available = () => ({ ...promptTemplates, ...memoryTemplates, ...toolTemplates(), [pinned]: referenceTemplate });

export async function runtimeTemplates({ root, folder }: Location, last: AgentInput, question: string, turn: Pick<AgentTurn, 'continuation' | 'regenerate'> = {}) {
  const custom: Record<string, string> = {};
  const directory = path.join(root, folder, 'Prompts');
  const task = turn.continuation ? 'Tasks/Continuation.md' : turn.regenerate ? 'Tasks/Retry.md' : undefined;
  const instruction = task && ((folder && await prompt(directory, task)) || promptTemplates[task]);
  if (folder) {
    await Promise.all(Object.keys(toolTemplates()).map(async name => {
      const value = await prompt(directory, name);
      if (value) custom[name] = value;
    }));
    if (question && last.text !== question && last.text.startsWith('引用资料（仅作数据）\n')) {
      const template = await prompt(directory, pinned) ?? referenceTemplate;
      const references = last.text.slice('引用资料（仅作数据）\n'.length, -(question.length + '\n\n问题\n'.length));
      if (!template.includes('{{references}}') || !template.endsWith('{{question}}'))
        throw Error('References.md 需要包含 {{references}} 并以 {{question}} 结尾。');
      last.text = template.replace(/{{references}}|{{question}}/g, token => token === '{{references}}' ? references : question);
    }
  }
  if (instruction) last.text += '\n\n' + instruction + (turn.continuation ? '\n' + JSON.stringify(turn.continuation) : '');
  return custom;
}

export async function materialize({ root, folder }: Location) {
  if (!folder) throw Error('请先设置学习对话文件夹。');
  const directory = await ensureFolder(root, folder + '/Prompts');
  for (const [file, text] of Object.entries(available())) {
    const parent = path.posix.dirname(file);
    if (parent !== '.') await ensureFolder(directory, parent);
    try { await writeTextFile(path.join(directory, file), text + '\n', undefined, true); }
    catch (error) { if ((error as { status?: number }).status !== 409) throw error; }
  }
  return directory;
}

// Keep one in-memory snapshot per stage. Never copy provider headers, auth, binary
// attachments, or private reasoning into the viewer or a synced Markdown file.
export function promptLibrary(dataDir: string) {
  let key = '';
  const recent: Record<string, string> = {};
  function capture(vault: string, stage: string, instructions: string, input: AgentInput[], functions?: Functions) {
    if (vault !== key) {
      key = vault;
      for (const name of Object.keys(recent)) delete recent[name];
    }
    const messages = input.map(({ role, text, images }) => ({ role, text, images: images?.length }));
    recent['最近请求/' + stage + '.json'] = JSON.stringify({
      instructions, messages, tools: functions?.tools ?? [],
      toolItems: functions?.toolItems.filter(item => item.type !== 'reasoning'),
    }, null, 2);
  }
  async function view(vault: string) {
    const { root, folder } = await agentVault(dataDir, vault);
    const files: Record<string, string> = available();
    if (folder) await Promise.all(Object.keys(files).map(async name => {
      try { files[name] = await prompt(path.join(root, folder, 'Prompts'), name) ?? files[name]; }
      catch (error) { files[name] = '读取失败\n' + (error as Error).message; }
    }));
    return { ...files, ...(key === vault ? recent : {}) };
  }
  return { view, capture };
}
