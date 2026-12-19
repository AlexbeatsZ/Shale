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
  expect(result).toContain('**定义**: 接下来, ==这是一句很长的话, 有末尾的标点==.\n\n- 列表\n- 数值 3.14\n\n|标头|值|\n|:---|---:|\n|甲|6.00|\n\n文');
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

it('preserves the parent list across a display and indented paragraphs on repeated saves', () => {
  const config = compileFormattingSettings({ noteTypography: true, ruleConfigs: {
    'unordered-list-style': { enabled: true, 'list-style': '-' },
    'convert-spaces-to-tabs': { enabled: true, tabsize: '4' },
    'remove-consecutive-list-markers': { enabled: true },
    'move-math-block-indicators-to-their-own-line': { enabled: true },
    'trailing-spaces': { enabled: true },
  } });
  const save = (text: string) => formatText(text, 'note.md', {}, config);
  const source = [
    '- 复合', '\t导带中的电子重新返回价带, 填补原来的空穴:', '',
    '    \\[', '    \\mathrm e^-+\\mathrm h^+\\longrightarrow\\text{能量释放}', '    \\]', '',
    '\t这个过程称为电子--空穴复合 (Recombination).', '- 分离并参与电极反应',
    '\t如果电子和空穴被界面电场分离, 向不同方向运动, 就可以:', '    ', '    - 利用电子进行还原反应；', '    * 利用空穴进行氧化反应。',
  ];
  for (const separator of [[], ['    ']]) {
    const result = save([...source.slice(0, 10), ...separator, ...source.slice(11)].join('\n'));
    expect(result.trimEnd().split('\n').filter(line => line.trim())).toEqual([
      ...source.slice(0, 10).filter(Boolean), '\t- 利用电子进行还原反应', '\t- 利用空穴进行氧化反应',
    ]);
    expect(result).toContain('(Recombination).\n- 分离');
    expect(save(result)).toBe(result);
  }
});

it('keeps indented embed groups and quoted continuations within the item', () => {
  const source = '> 1. 图例\n>    解释\n> \n>    ![[^svg-a]]![[^html-b]]\n> \n>    补充\n> 2. 下一项';
  expect(noteTypography(source)).toBe(source);
});

it.each(['**', '__', '*', '_', '==', '***'])('keeps word and sentence punctuation outside %s', mark => {
  const wrap = (s: string) => mark + s + mark;
  for (const stop of ['!', '?!', '。', '，', '；', '、', ':', '.', '？！', '...']) {
    const body = '这是完整的一句, 里面也有标点';
    const expected = wrap(body) + stop;
    expect(noteTypography(wrap(body + stop))).toBe(expected);
    expect(noteTypography(expected)).toBe(expected);
  }
  expect(noteTypography(wrap('词…'))).toBe(wrap('词') + '...');
  expect(noteTypography(wrap('定义:') + '内容')).toBe(wrap('定义') + ': 内容');
});

it('passes shared punctuation through nested styles and leaves literal regions alone', () => {
  const source = ['==说明 **重点!**==', '**结论 *补充。***', '*外层 **内层?***', '==**完整句子。**==',
    'a_b._c `*代码。*` $a_b$ [[注释|==别名。==]]', '', '~~~js', 'const a = "==原文。=="', '~~~'].join('\n');
  const expected = source.replace('重点!**==', '重点**==!').replace('补充。***', '补充***。')
    .replace('内层?***', '内层***?').replace('句子。**==', '句子**==。');
  expect(noteTypography(source)).toBe(expected);
  expect(noteTypography(expected)).toBe(expected);
});

it('keeps sentence stops outside after multiple saves and applies structural cleanup last', () => {
  const result = format('==一整句话含有标点。==\n*这句话同样是整句*.\n- *补充。*\n- ==还有吗?==');
  expect(result.trimEnd()).toBe('==一整句话含有标点==.\n*这句话同样是整句*.\n\n- *补充*\n- ==还有吗==?');
  expect(format(result)).toBe(result);
});
