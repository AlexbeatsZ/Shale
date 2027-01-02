import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readAgentMemory } from './agentMemoryRead';

async function fixture(run: (home: string, write: (name: string, text: string) => Promise<void>) => Promise<void>) {
  const base = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(base, { recursive: true });
  const home = await fs.realpath(await fs.mkdtemp(path.join(base, 'shale-memory-read-')));
  try {
    await run(home, async (name, text) => {
      const file = path.join(home, name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text);
    });
  } finally { await fs.rm(home, { recursive: true, force: true }); }
}

const source = ' [[^msg-u-' + 'a'.repeat(32) + ']]';
it('forms a standing summary with source references, selecting the latest project milestones', () =>
  fixture(async (home, write) => {
    await write('_Memory/Topics/preferences.md', '# 个人偏好\n- 喜欢画图 · 2026-12-14' + source);
    await write('_Memory/Topics/profile.md', '# 个人信息\n- 大学生 · 2026-12-14' + source);
    await write('_Memory/Topics/progress.md', '- 全局学习进度 · 2026-12-17' + source);
    await write('甲/_Memory/Topics/progress.md', '# 学习进度\n- 学完散射 · 2026-12-17' + source +
      '\n- 学完光学 · 2026-12-16' + source + '\n- 学完力学 · 2026-12-15' + source);
    const result = await readAgentMemory(home, '学习', '甲', '你好');
    expect(result.map(item => item.source)).toEqual(['学习/_Memory/Topics/preferences.md',
      '学习/_Memory/Topics/profile.md', '学习/甲/_Memory/Topics/progress.md']);
    expect(result.every(item => item.content.endsWith(source))).toBe(true);
    expect(result[2].content).toContain('学完散射');
    expect(result[2].content).not.toContain('学完力学');
  }));

it('retrieves Chinese and English excerpts without raw candidates, subdirectories or unrelated topics', () =>
  fixture(async (home, write) => {
    await write('_Memory/课程.md', '只学完光化学的第一章\n下一步准备复习积分');
    await write('_Memory/Topics/pitfalls.md', '- Raman spectroscopy: use wavenumber · 2026-12-17' + source);
    await write('_Memory/Topics/decisions.md', '- 选修英语 · 2026-12-17' + source);
    for (const file of ['raw_memories.md', '.hidden.md', 'Candidates.md', 'raw/data.md', 'Topics/raw.md', 'other/课程.md'])
      await write('_Memory/' + file, 'WRONG 光化学 RAMAN');
    const result = await readAgentMemory(home, '学习', undefined, '继续光化学和RAMAN光谱');
    expect(result).toEqual([
      { source: '学习/_Memory/课程.md', content: '只学完光化学的第一章' },
      { source: '学习/_Memory/Topics/pitfalls.md', content: '- Raman spectroscopy: use wavenumber · 2026-12-17' + source },
    ]);
    expect(await readAgentMemory(home, '学习', undefined, '全新问题')).toEqual([]);
  }));

it('counts JSON escapes and actual file paths against both the byte and window budget', () =>
  fixture(async (home, write) => {
    await write('_Memory/memory_summary.md', '简要说明');
    await write('_Memory/MEMORY.md', ('"\\'.repeat(100) + '\n').repeat(100) + '量子力学波函数');
    await write('_Memory/Topics/decisions.md', Array.from({ length: 60 }, (_, index) =>
      '- 量子力学 ' + index + ' ' + '🪨'.repeat(130) + ' · 2026-12-17' + source).join('\n'));
    const { countTokens } = await import('gpt-tokenizer/encoding/o200k_base');
    for (const contextWindow of [2048, 4096, 100000]) {
      const result = await readAgentMemory(home, '学习', undefined, '量子力学波函数', contextWindow);
      const json = result.map(item => JSON.stringify(item)).join('\n');
      expect(json).toContain('量子力学波函数');
      expect(json).toContain('简要说明');
      expect(Buffer.byteLength(json)).toBeLessThanOrEqual(8192);
      expect(countTokens(json)).toBeLessThanOrEqual(Math.min(2048, contextWindow / 10));
    }
  }));

it('supports explicitly selected shared directories while rejecting hard links', () =>
  fixture(async (home, write) => {
    await write('乙/_Memory/Topics/progress.md', '不能跨项目');
    await fs.mkdir(path.join(home, '甲/_Memory'), { recursive: true });
    const load = () => readAgentMemory(home, '学习', '甲', '跨项目');
    const link = path.join(home, '甲/_Memory/手写.md');
    await fs.link(path.join(home, '乙/_Memory/Topics/progress.md'), link);
    await expect(load()).rejects.toThrow('硬链接');
    await fs.unlink(link);
    if (process.platform !== 'win32') {
      await fs.symlink(path.join(home, '乙/_Memory/Topics'), path.join(home, '甲/_Memory/Topics'));
      await expect(load()).resolves.toEqual([{ source: '学习/甲/_Memory/Topics/progress.md', content: '不能跨项目' }]);
      await fs.rm(path.join(home, '甲/_Memory/Topics'), { force: true });
      await fs.symlink(path.join(home, '乙/_Memory'), path.join(home, '_Memory'));
      await expect(readAgentMemory(home, '学习', undefined, '跨项目')).resolves.toEqual([{ source: '学习/_Memory/Topics/progress.md', content: '不能跨项目' }]);
    }
  }));

it('preserves a full-length generated fact and blocks invalid project names before reading any memory', () =>
  fixture(async (home, write) => {
    const full = '- ' + '例'.repeat(240) + ' · 2026-12-17' + source;
    await write('甲/_Memory/Topics/profile.md', '# 人物\n' + full);
    const result = await readAgentMemory(home, '学习', '甲');
    expect(result).toEqual([{ source: '学习/甲/_Memory/Topics/profile.md', content: full }]);
    for (const project of ['..', '../甲', '项目/../甲', '项目/_Task', '项目//甲', '项目\\甲', '.hidden'])
      await expect(readAgentMemory(home, '学习', project)).rejects.toThrow('路径无效');
  }));

it('only uses global sources still at the root, omitting unresolved facts without losing manual text', () =>
  fixture(async (home, write) => {
    const id = 'msg-u-' + 'a'.repeat(32);
    await write('_Memory/Topics/preferences.md', '手写提醒\n- 喜欢画图 · 2026-12-14' + source);
    const read = async (file?: string) => JSON.stringify(await readAgentMemory(home, '学习', '甲', '', 32768,
      async () => { if (!file) throw Error('offline'); return new Map([[id, file]]); }));
    expect(await read('学习/甲/对话.md')).not.toContain('喜欢画图');
    expect(await read('学习/对话.md')).toContain('喜欢画图');
    expect(await read()).toContain('手写提醒');
    expect(await read()).not.toContain('喜欢画图');
  }));
