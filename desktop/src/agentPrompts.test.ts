import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { listAgentSkills, readAgentPrompts } from './agentPrompts';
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

it('enforces explicit and automatic invocation, sends only metadata to selection and keeps compression independent', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shale-skills-'));
  try {
    const vault = path.join(root, 'vault'), dir = path.join(vault, 'Agents', 'Prompts');
    const id = createHash('sha256').update(process.platform === 'win32' ? vault.toLowerCase() : vault).digest('base64url');
    await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({ vault: { path: vault, agentFolder: 'Agents' } }));
    const write = async (name: string, meta: string, policy = '') => {
      const folder = path.join(dir, 'Skills', name);
      await fs.mkdir(path.join(folder, 'agents'), { recursive: true });
      await fs.writeFile(path.join(folder, 'SKILL.md'), '---\nname: ' + name + '\ndescription: example\n' + meta + '\n---\nBODY-' + name);
      if (policy) await fs.writeFile(path.join(folder, 'agents', 'openai.yaml'), policy);
    };
    await write('tutor', '', 'policy:\n  allow_implicit_invocation: false');
    await write('derive', 'user-invocable: false');
    await write('验算', 'disable-model-invocation: true');
    await write('bad', 'user-invocable: invalid');
    await write('blocked', 'disable-model-invocation: true\nuser-invocable: false');
    const list = await listAgentSkills(root, id);
    expect(JSON.stringify(list)).not.toContain('BODY');
    expect(list.find(s => s.id === 'bad')?.error).toBeTruthy();
    const calls: string[] = [];
    const ask = (question: string, auto = true, picked = 'derive') => readAgentPrompts(root, id, {
      question, auto, contextWindow: 4096,
      choose: async (_, input) => { calls.push(input); return picked; },
    });
    const manual = await ask('@tutor @验算 @tutor test');
    expect(manual.usedSkills).toEqual(['tutor', '验算']);
    expect(manual.instructions).toContain('BODY-验算');
    expect(manual.summaryInstructions).toEqual(studyInstructions);
    await expect(ask('@derive test')).rejects.toThrow('不允许');
    await expect(ask('@blocked test')).rejects.toThrow('不允许');
    await expect(ask('@missing test')).rejects.toThrow('找不到');
    expect((await ask('text @tutor', false)).instructions).toEqual(studyInstructions);
    expect(calls).toHaveLength(0);
    const automatic = await ask('which?');
    expect(JSON.parse(calls[0])).toEqual({ question: 'which?', skills: [{ id: 'derive', description: 'example' }] });
    expect(automatic.instructions).toContain('BODY-derive');
    expect(automatic.instructions).not.toContain('BODY-tutor');
    expect((await ask('question', true, '../tutor')).skillWarning).toBeTruthy();
    expect((await ask('question', true, 'NONE')).instructions).toEqual(studyInstructions);
    expect((await ask('问题'.repeat(4000))).skillWarning).toBeTruthy();
    expect(calls).toHaveLength(3);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
