import { expect, it } from 'vitest';
import { needsAgentTitle, titledPath, titleInput } from './agentTitle';

it('limits automatic naming to generated defaults and disambiguates siblings', () => {
  expect(titledPath('课/已命名.md', '波函数', [], true)).toBe('课/波函数.md');
  expect(titledPath('课/波函数.md', '波函数', ['波函数.md'], true)).toBeUndefined();
  expect(titledPath('课/已命名.md', '../x', [], true)).toBeUndefined();
  expect(needsAgentTitle('新建对话.md')).toBe(true);
  expect(needsAgentTitle('课/新建对话 1.md')).toBe(true);
  expect(needsAgentTitle('学习对话.md')).toBe(true);
  expect(needsAgentTitle('课/学习对话 1.md')).toBe(true);
  expect(titledPath('课/我的学习对话.md', '波函数', [])).toBeUndefined();
  expect(titledPath('课/学习对话 2.md', '标题：“波函数的归一化”', ['波函数的归一化.md', '波函数的归一化 1.md']))
    .toBe('课/波函数的归一化 2.md');
  expect(titledPath('学习对话.md', 'QED.md', ['qed.md'])).toBe('QED 1.md');
});
it('rejects vague, unsafe, multi-line and oversized model output', () => {
  for (const bad of ['NONE', '新建对话', '新建对话 2', '学习对话 1', 'NUL', 'CON.txt', '../note', 'x\\y', '.shale', '标题\n正文', '!!!', '字'.repeat(61)])
    expect(titledPath('学习对话.md', bad, [])).toBeUndefined();
  expect(titledPath('学习对话.md', '波函数: 相位#测量?', [])).toBe('波函数 相位 测量.md');
});
it('only excerpts the question and answer, omitting mentions and attachment paths', () => {
  const data = JSON.parse(titleInput('@derive @tutor 解释下图\n![[05 附件/私密.png]]', '甲'.repeat(1000)));
  expect(data).toEqual({ question: '解释下图\n[图片]', answer: '甲'.repeat(600) });
});
