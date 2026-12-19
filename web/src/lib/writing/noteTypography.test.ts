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

it('preserves optional paragraph stops and puts terminal punctuation outside bold', () => {
  const text = '上一段.\n下一行\n\n另一段\n\n**整句加粗也保持在外**. **问句**?! __示例__。';
  expect(noteTypography(text)).toBe(text);
  expect(noteTypography('**这是完整的一句话。**\n__真的吗？！__\n**标题：**例子\n**定义...**')).toBe(
    '**这是完整的一句话**。\n__真的吗__？！\n**标题**：例子\n**定义**...');
  expect(format('**这是完整的一句话。**\n**下一句**。')).toBe('**这是完整的一句话**.\n**下一句**.\n\n');
});

it('formats prose and structural punctuation without changing literal data', () => {
  const result = format(['# 标题','中English文，电子—电子相互作用…继续(注)词"引号"词。','**定义：**接下来，==这是一句很长的话，有末尾的标点==。',
    '- 列表。','- 数值 3.14。','|标头。|值|','|:---|---:|','|甲，|6.00。|','文'].join('\n'));
  expect(result).toContain('# 标题\n\n中 English 文, 电子--电子相互作用...继续 (注) 词 "引号" 词.');
  expect(result).toContain('**定义**: 接下来, ==这是一句很长的话, 有末尾的标点.==\n\n- 列表\n- 数值 3.14\n\n|标头|值|\n|:---|---:|\n|甲|6.00|\n\n文');
  expect(format(result)).toBe(result);
  const literal = '---\ntags: [a,b]\n---\n\n> [!note]- 原文\n> `a,b` [[a,b|c,d]] ![[^svg-abc]] https://example.org/a?b=c $x,y$ 12:34';
  expect(noteTypography(literal)).toBe(literal.replace(' ![[^svg-abc]] ', '\n> \n> ![[^svg-abc]]\n> \n> '));
  expect(noteTypography('$$x\\,$$')).toBe('$$x\\,$$');
  expect(noteTypography('$$\\boxed{这是一句很长的话}.$$')).toBe('$$\\boxed{这是一句很长的话.}$$');
});

it('keeps adjacent explicit references together and separates their group from prose', () => {
  const group = '![[^svg-one]]![[^html-two]]';
  const expected = ['前文', '', group, '', '![[^eq-three]]', '', '后文 [[^svg-one]]'].join('\n');
  expect(noteTypography('前文' + group + '\n![[^eq-three]]后文 [[^svg-one]]')).toBe(expected);
  expect(format(expected).trimEnd()).toBe(expected);
  const quoted = '> 前文\n> ![[a.png]]![[b.png]] ^fig-组\n> 后文';
  const output = '> 前文\n> \n> ![[a.png]]![[b.png]] ^fig-组\n> \n> 后文';
  expect(noteTypography(quoted)).toBe(output);
  expect(noteTypography(output)).toBe(output);
  const literal = '|图|值|\n|---|---|\n|![[a]]|b|\n\n~~~text\n![[^svg-one]]\n~~~';
  expect(noteTypography(literal)).toBe(literal);
});

it('does not exchange nested bold text with later list items during CJK spacing', () => {
  const input = ['**这一段是加粗的。**下面','**没有句号的段落**','这是**重点，**继续。','- **列表项。**','- **还有一项**'].join('\n');
  const result = format(input);
  expect(result.trimEnd()).toBe(['**这一段是加粗的**. 下面','**没有句号的段落**','这是**重点**, 继续.','','- **列表项**','- **还有一项**'].join('\n'));
  expect(format(result)).toBe(result);
});
