import { expect, it } from 'vitest';
import { agentPage, analyzeMarkdown, appendAgentMessage, contentTargets, newAgentPage } from '@shale/markdown-core';
import { compileFormattingSettings, formatText } from './format';

const options = { modelId: 'study/a-b:1.2', effort: 'high', verbosity: 'medium' };
const settings = compileFormattingSettings({ noteTypography: true, customRegexes: [
  { enabled: true, find: 'high', replace: 'low', flags: 'g' },
  { enabled: true, find: '，', replace: ',', flags: 'g' },
] });
const save = (source: string) => formatText(source, 'study.md', {}, settings);
const question = newAgentPage();
const pins = [{ path: 'p.md', label: '原文', text: 'a，b', selection: false, version: 1 }];
const start = question + appendAgentMessage(analyzeMarkdown(question), 'user', '甲，乙', '', { pins }).insert;
const answer = (text: string) => start + appendAgentMessage(analyzeMarkdown(start), 'assistant', text, '学习GPT', options).insert;

it('protects compact headers, preserving metadata and pins across prose formatting', () => {
  const source = answer('答，复');
  expect(source).toContain('@学习GPT{modelId=study%2Fa-b%3A1.2;effort=high;verbosity=medium} ^msg-a-');
  {
    const input = source;
    expect(agentPage(analyzeMarkdown(input))?.messages[1]).toMatchObject(options);
    const saved = save(input);
    expect(saved).toContain(';effort=high;verbosity=medium}');
    const page = agentPage(analyzeMarkdown(saved))!;
    expect(page.messages[0]).toMatchObject({ text: '甲, 乙', pins });
    expect(page.messages[1]).toMatchObject({ text: '答, 复', ...options });
    expect(save(saved)).toBe(saved);
  }
  expect(agentPage(analyzeMarkdown(source.replace('high', 'hi gh')))?.error).toBeTruthy();
  const malformed = source.replace('^msg-a-', '^msg-u-');
  expect(save(malformed)).toBe(malformed);
});

it('keeps the positions and identities of automatic answer targets during formatting', () => {
  const source = answer('正文，说明\n\n$$x=y$$\n\n~~~svg\n<svg/>\n~~~');
  const ids = (s: string) => contentTargets(analyzeMarkdown(s)).targets.map(t => t.id);
  expect(ids(source)).toContainEqual(expect.stringMatching(/^eq-/));
  const saved = save(source);
  expect(ids(saved)).toEqual(ids(source));
  expect(agentPage(analyzeMarkdown(saved))?.messages[0].text).toBe('甲, 乙');
});
