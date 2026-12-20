import { analyzeMarkdown, contentTargets, createContentTarget } from '@shale/markdown-core';
import { describe, it, expect } from 'vitest';
import { compileFormattingSettings, formatText, ignoresFormatting, formatRules } from './format';
import { splitMatrix, oneLineMatrix } from '../../../../tests/fixtures/split-display-matrix.json';
import native from '../../../../tests/fixtures/writing-linter-settings.json';
import { RulesRunner, createRunLinterRulesOptions } from './linter/rules-runner';
import type { LinterSettings } from './linter/settings-data';
const now = Date.UTC(2026, 9, 22, 12, 0);
describe('native formatting compatibility', () => {
  it('preserves attachment paths and attributes through installed full-note and paste replacements', () => {
    const settings = compileFormattingSettings({ ...native, customRegexes: [
      { enabled: true, find: '\\.\\.\\.', replace: '…', flags: 'g' },
      { enabled: true, find: 'width=235', replace: 'width=1', flags: 'g' },
    ] });
    const reference = '![[05附件/Wait...html|#width=235#height=300]]';
    const markdown = '[HTML](<05附件/Wait...html>)';
    const source = `Wait...\n\n${reference} ^html-example\n\n${markdown}\n`;
    const output = formatText(source, 'example.md', {}, settings, now);
    expect(output).toContain(reference);
    expect(output).toContain(markdown);
    const options = createRunLinterRulesOptions(source, null, 'en', settings as LinterSettings, new Map());
    expect(new RulesRunner().runPasteLint('', '', options)).toContain(reference);
  });
  it('never applies Markdown formatting to HTML attachments even as an additional extension', () => {
    const source = '<!doctype html>\n<html><body><script>const n={...data};</script></body></html>';
    expect(formatText(source, 'diagram.html', {}, compileFormattingSettings({ ...native, additionalFileExtensions: ['html'] }), now)).toBe(source);
  });
  it('preserves executable payloads through every enabled paste prose rule', () => {
    const settings = compileFormattingSettings({ ruleConfigs: Object.fromEntries(formatRules
      .filter(rule => rule.type === 'Paste').map(rule => [rule.alias, { enabled: true }])) }) as LinterSettings;
    // Use all installed paste rules even when a locale labels RuleType differently.
    for (const key of ['proper-ellipsis-on-paste',
      'remove-hyphens-on-paste', 'remove-multiple-blank-lines-on-paste', 'remove-leading-or-trailing-whitespace-on-paste'])
      settings.ruleConfigs[key].enabled = true;
    const code = 'const value = {...data, n: .52};\nconst runtime = "Math.max(0,...values,1); rgba(0,0,0,.2); M12 17h.01";\n\n\nconsole.log(value);';
    for (const [open, close] of [['```js-widget', '```'], ['~~~~javascript-widget', '~~~~'], ['```javascript', '```']]) {
      const block = open + '\n' + code + '\n' + close;
      const input = 'Wait...\n\n' + block + '\n\nEnd...';
      const output = new RulesRunner().runPasteLint('', '', createRunLinterRulesOptions(input, null, 'en', settings, new Map()));
      expect(output).toContain(block);
      expect(output).toContain('Wait…');
      expect(output).toContain('End…');
    }
    const literals = '`Math.max(...values,1)`\n\n<script>const n=.52; const data={...value};</script>';
    expect(new RulesRunner().runPasteLint('', '', createRunLinterRulesOptions(literals, null, 'en', settings, new Map()))).toBe(literals);
  });
  it('keeps custom full-note prose regexes out of executable code and HTML', () => {
    const settings = compileFormattingSettings({ customRegexes: [
      { enabled: true, find: '\\.\\.\\.', replace: '…', flags: 'g' },
      { enabled: true, find: '\\.[0-9]+', replace: '', flags: 'g' },
    ] });
    const code = '```js-widget\nconst value={...data,n:.52};\n```';
    const input = 'Wait...\n\n' + code + '\n\n`[...value]`\n\n<script>let n=.52;</script>';
    const output = formatText(input, 'x.md', {}, settings, now);
    expect(output).toBe(input.replace('Wait...', 'Wait…') + '\n\n');
  });
  it('retains the installed rule inventory and ordered custom replacements', () => {
    expect(formatRules).toHaveLength(70);
    expect(new Set(formatRules.map(rule => rule.alias)).size).toBe(70);
    for (const alias of ['dedupe-yaml-array-values', 'format-yaml-array', 'sort-yaml-array-values']) {
      expect(formatRules.filter(rule => rule.alias === alias)).toHaveLength(1);
    }
    expect(Object.values(native.ruleConfigs).filter((r) => r.enabled)).toHaveLength(28);
    const settings = compileFormattingSettings(native);
    expect(settings.customRegexes).toHaveLength(46);
    expect(ignoresFormatting('09插件/rules.md', settings)).toBe(true);
    expect(ignoresFormatting('notes/example.md', settings)).toBe(false);
  });
  it('compacts the reported matrix with default and installed-format settings', () => {
    const defaults = compileFormattingSettings({});
    expect(formatText(splitMatrix, 'x.md', {}, defaults, now)).toBe(oneLineMatrix + '\n\n');
    expect(formatText(oneLineMatrix, 'x.md', {}, defaults, now)).toBe(oneLineMatrix + '\n\n');
    expect(formatText('# Test\n\n' + splitMatrix, 'notes/example.md', {}, compileFormattingSettings(native), now)).toContain(oneLineMatrix);
    const disabled = compileFormattingSettings({ ruleConfigs: { 'collapse-display-math': { enabled: false } } });
    expect(formatText(splitMatrix, 'x.md', {}, disabled, now)).toBe(splitMatrix + '\n\n');
    const frontmatter = '---\ndisabled rules: [collapse-display-math]\n---\n';
    expect(formatText(frontmatter + splitMatrix, 'x.md', {}, defaults, now)).toBe(frontmatter + splitMatrix + '\n\n');
  });
  it('removes math tags by default and honors rule and per-document opt-outs', () => {
    const source = String.raw`$$x \tag{manual} \label{eq:x}$$`;
    const defaults = compileFormattingSettings({});
    expect(defaults.ruleConfigs['remove-math-tags-on-paste'].enabled).toBe(true);
    expect(formatText(source, 'x.md', {}, defaults, now)).toBe(String.raw`$$x \label{eq:x}$$` + '\n\n');
    const disabled = compileFormattingSettings({ ruleConfigs: { 'remove-math-tags': { enabled: false } } });
    expect(formatText(source, 'x.md', {}, disabled, now)).toBe(source + '\n\n');
    expect(formatText('---\ndisabled rules: [remove-math-tags]\n---\n' + source, 'x.md', {}, defaults, now)).toContain(source);
  });
  it('does not treat comma-digit TeX subscripts as leftover footnotes on paste', () => {
    const settings = compileFormattingSettings({});
    const source = String.raw`Definitions: $n_{A,0}$ and $k_{-1}$.

$$
X_A=\frac{n_{A,0}-n_A}{n_{A,0}}
$$`;
    const options = createRunLinterRulesOptions(source, null, 'en', settings as LinterSettings, new Map());
    expect(new RulesRunner().runPasteLint('', '', options)).toBe(source);
  });
  it('preserves TeX delimiters by default and converts with the explicit rule enabled', () => {
    const settings = compileFormattingSettings(native);
    expect(settings.ruleConfigs['convert-tex-math-delimiters'].enabled).toBe(false);
    const source = '# Example\n\n设 \\( \\alpha > 0 \\) 则\n\n\\[\nE = mc^2\n\\]\n\n引用 \\[吕九\\] 与 `\\(x\\)`\n';
    const preserved = formatText(source, 'notes/example.md', {}, settings, now);
    expect(preserved).toContain('\\( \\alpha > 0 \\)');
    expect(preserved).toContain('\\[E = mc^2\\]');
    const enabled = compileFormattingSettings({ ...native, ruleConfigs: { ...native.ruleConfigs, 'convert-tex-math-delimiters': { enabled: true } } });
    const formatted = formatText(source, 'notes/example.md', {}, enabled, now);
    expect(formatted).toContain('$\\alpha > 0$');
    expect(formatted).toContain('$$E = mc^2$$');
    expect(formatted).toContain('\\[吕九\\]');
    expect(formatted).toContain('`\\(x\\)`');
    expect(formatText(formatted, 'notes/example.md', {}, enabled, now)).toBe(formatted);
  });
  it('is stable at a fixed time and preserves legal mhchem math', () => {
    const settings = compileFormattingSettings(native);
    const source = '# Example\n\n$$\\ce{A <=>[$k_+$][$k_-$] B}$$\n\ntext，test。\n';
    const once = formatText(source, 'notes/example.md', {}, settings, now);
    expect(once).toContain('\\ce{A <=>[$k_+$][$k_-$] B}');
    expect(once).toContain('text,test.');
    expect(formatText(once, 'notes/example.md', {}, settings, now)).toBe(once);
    const inline = '# Example\n\n反应$\\ce{A <=>[$k_1$][$k_{-1}$] B}$，速率常数。\n';
    const formatted = formatText(inline, 'notes/example.md', {}, settings, now);
    expect(formatted).toContain('$\\ce{A <=>[$k_1$][$k_{-1}$] B}$');
    expect(formatText(formatted, 'notes/example.md', {}, settings, now)).toBe(formatted);
  });
  it('keeps formula-internal dollars out of custom delimiter replacements', () => {
    const settings = compileFormattingSettings({
      customRegexes: [
        { enabled: true, find: '(?<!\\$)(- |# |. |> |\\+ )? *\\$ *([^$]+?) *\\$ *(?!\\$)', replace: '[[0]]$[[1]]$', flags: 'gm' },
      ],
    });
    const source = '反应 $\\ce{A <=>[$ k_1$][$k_{-1} $] B}$ 成立，$x$ 也是';
    const formatted = formatText(source, 'x.md', {}, settings, now);
    expect(formatted).toContain('$\\ce{A <=>[$ k_1$][$k_{-1} $] B}$');
    expect(formatted).toBe(formatText('反应 $\\ce{AB}$ 成立，$x$ 也是', 'x.md', {}, settings, now).replace('AB', 'A <=>[$ k_1$][$k_{-1} $] B'));
  });
  it('shares LaTeX replacements and inserts tabstop defaults without interactive state', () => {
    const settings = compileFormattingSettings({
      customRegexes: [{ enabled: true, find: '(x)', replace: '[[0]]\n\\${1:default}$0', flags: 'g' }],
    });
    expect(formatText('x', 'x.md', {}, settings, now)).toBe('x\n\\default\n\n');
  });
  it('formats quoted multiline delimiters through native ranges without dropping quote prefixes or IDs', () => {
    const settings = compileFormattingSettings({ ruleConfigs: { 'move-math-block-indicators-to-their-own-line': { enabled: true } } });
    const source = '> [!tip]\n> $$\\begin{aligned}\n> x&=1\\\\\n> y&=2\n> \\end{aligned}$$ ^eq-test';
    const expected = '> [!tip]\n> $$\n> \\begin{aligned}\n> x&=1\\\\\n> y&=2\n> \\end{aligned}\n> $$ ^eq-test';
    expect(formatText(source, 'x.md', {}, settings, now)).toBe(expected + '\n\n');
    expect(formatText(expected, 'x.md', {}, settings, now)).toBe(expected + '\n\n');
  });
  it('does not rewrite documents explicitly excluded by frontmatter', () => {
    const settings = compileFormattingSettings(native);
    const source = '---\ndisabled rules: [all]\n---\ntext，test。  ';
    expect(formatText(source, 'notes/example.md', {}, settings, now)).toBe(source);
  });
  it('protects code from built-in text styling while preserving regex scope', () => {
    const settings = compileFormattingSettings({
      ruleConfigs: { 'strong-style': { enabled: true, style: 'asterisk' } },
    });
    const source = '__bold__\n\n```js\n__code__\n```';
    expect(formatText(source, 'x.md', {}, settings, now)).toBe('**bold**\n\n```js\n__code__\n```\n\n');
  });
});


it('keeps exact inline range identities through native formatting', () => {
  const source='Before selected text after';
  const selection={from:source.indexOf('selected'),to:source.indexOf('selected')+8};
  const made=createContentTarget(analyzeMarkdown(source),selection,'range','range-formatting');
  let marked=source;for(const change of [...made.changes].reverse())marked=marked.slice(0,change.from)+change.insert+marked.slice(change.to);
  const formatted=formatText(marked,'notes/example.md');
  const target=contentTargets(analyzeMarkdown(formatted)).targets.find(target=>target.id==='range-formatting')!;
  expect(formatted.slice(target.from,target.to)).toBe('selected');
});

describe('heading bold markers', () => {
  const run = (s: string, enabled = true) => formatText(s, 'title.md', {}, compileFormattingSettings(enabled ? {} :
    { ruleConfigs: { 'remove-heading-bold': { enabled: false } } }), now).trimEnd();
  it('removes only strong markers, including body headings, preserving IDs, italics and formula syntax', () => {
    const input = ['# **光化学** ^heading-light','## A __B__ ***C*** **$S_1$** ##','> ### **标题**',
      '####### **结论**','正文 **加粗**','######## **普通文字**'].join('\n');
    const output = ['# 光化学 ^heading-light','## A B *C* $S_1$ ##','> ### 标题',
      '####### 结论','正文 **加粗**','######## **普通文字**'].join('\n');
    expect(run(input)).toBe(output);
    expect(run(output)).toBe(output);
    expect(run(input, false)).toBe(input);
  });
  it('handles nested emphasis and prevents TeX markers pairing with title markers', () => {
    expect(run('# **a __内__ b**\n## ****重复****\n### **a $x**y**$ b**'))
      .toBe('# a 内 b\n## 重复\n### a $x**y**$ b');
    expect(run('# **中**和**英**')).toBe('# 中和英');
  });
  it('keeps literal content, links and math intact', () => {
    const input = ['---','title: "**YAML**"','---','# `**code**` $a**x**b$ \\(a**x**b\\) [[a|**b**]] [**x**](url)',
      '~~~md','# **code**','~~~','<!--','# **comment**','-->','\\*\\*plain\\*\\*'].join('\n');
    expect(run(input)).toBe(input);
  });
});
