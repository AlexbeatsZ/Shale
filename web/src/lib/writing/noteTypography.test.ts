import { it, expect } from 'vitest';
import { compileFormattingSettings, formatText } from './format';
import { noteTypography } from './noteTypography';

const settings = compileFormattingSettings({ noteTypography: true, ruleConfigs: {
  'move-math-block-indicators-to-their-own-line': { enabled: true },
  'space-between-chinese-japanese-or-korean-and-english-or-numbers': { enabled: true,
    'english-symbols-punctuation-before': ')', 'english-symbols-punctuation-after': '(' },
}, customRegexes: [...'，。：'].map((find, i) => ({ find, replace: ',.:'[i], enabled: true, flags: 'g' })) });
const format = (source: string) => formatText(source, 'note.md', {}, settings);

it('keeps quote prefixes out of display bodies and code and preserves their anchors', () => {
  const source = ['intro', '>>题', '>>\\[\\begin{align}', '>> a &= b \\\\', '>>', '>> c &= d.', '>> \\end{align}\\] ^eq-abc',
    '>>~~~js', '>> const x = "中文abc，";', '>> > a', '>>~~~', '>>尾'].join('\n');
  const output = format(source);
  expect(output).toContain(['intro', '', '> > 题', '> > ', '> > \\[', '> > \\begin{align}', '> > a &= b \\\\', '> > ',
    '> > c &= d', '> > \\end{align}', '> > \\] ^eq-abc', '> > ', '> > ~~~js', '> > const x = "中文abc，";',
    '> > > a', '> > ~~~', '> > ', '> > 尾'].join('\n'));
  expect(format(output)).toBe(output);
});

it('formats prose and structural punctuation without changing literal data', () => {
  const result = format(['# 标题','中English文，电子—电子相互作用…继续(注)词"引号"词。','**定义：**接下来，==这是一句很长的话，有末尾的标点==。',
    '- 列表。','- 数值 3.14。','|标头。|值|','|:---|---:|','|甲，|6.00。|','文'].join('\n'));
  expect(result).toContain('# 标题\n\n中 English 文, 电子--电子相互作用...继续 (注) 词 "引号" 词.');
  expect(result).toContain('**定义**: 接下来, ==这是一句很长的话, 有末尾的标点.==\n\n- 列表\n- 数值 3.14\n\n|标头|值|\n|:---|---:|\n|甲|6.00|\n\n文');
  expect(format(result)).toBe(result);
  const literal = '---\ntags: [a,b]\n---\n\n> [!note]- 原文\n> `a,b` [[a,b|c,d]] ![[^svg-abc]] https://example.org/a?b=c $x,y$ 12:34';
  expect(noteTypography(literal)).toBe(literal);
  expect(noteTypography('$$x\\,$$')).toBe('$$x\\,$$');
  expect(noteTypography('$$\\boxed{这是一句很长的话}.$$')).toBe('$$\\boxed{这是一句很长的话.}$$');
});
