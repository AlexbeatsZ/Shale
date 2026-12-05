import { expect, it } from 'vitest';
import { analyzeMarkdown, mathRegions } from '@shale/markdown-core';
import { splitMatrix, oneLineMatrix } from '../../../../tests/fixtures/split-display-matrix.json';
import { collapseDisplayMath, collapseInlineMath, normalizeMathLayout, normalizeMathPasteLayout } from './mathLayout';

it('joins the reported inline equation across blank lines, preserving delimiter family and TeX', () => {
  const body = '\\eta_{\\mathrm{conc}}\n\n\n=\\varphi_{\\mathrm{eq}}^{\\mathrm s}\n\n\n-\\varphi_{\\mathrm{eq}}^{\\mathrm b}';
  for (const [open, close] of [['\\(', '\\)'], ['$', '$']]) {
    const source = 'Before ' + open + body + close + ' after';
    const expected = 'Before ' + open + body.replace(/\n+/g, ' ') + close + ' after';
    expect(collapseInlineMath(source)).toBe(expected);
    expect(collapseInlineMath(expected)).toBe(expected);
  }
});

it.each(['`\\(a\n=b\\)`', '```tex\n\\(a\n=b\\)\n```', '\\(a% comment\n=b\\)', '\\(\\verb|a b|\n=c\\)', '\\(a\n=b'])('leaves protected or incomplete inline math unchanged: %s', source => {
  expect(collapseInlineMath(source)).toBe(source);
});

const tex = String.raw`\begin{aligned}
\Delta G=t_-\big[
&\mu_{\ce{H+},1}+\mu_{\ce{Cl-},1}\\
&-\mu_{\ce{H+},2}-\mu_{\ce{Cl-},2}\big]
\end{aligned}`;

it.each(['', '> ', '> > ', '  ', '>   '])('lays out display math without changing TeX or prefix %j', prefix => {
  const source = (String.raw`$$` + tex + '$$ ^eq-test').split('\n').map(line => prefix + line).join('\n');
  const out = normalizeMathLayout(source);
  expect(out).toBe(prefix + '$$\n' + prefix + tex.split('\n').join('\n' + prefix) + '\n' + prefix + '$$ ^eq-test');
  const before = mathRegions(analyzeMarkdown(source))[0].tex.trim();
  expect(mathRegions(analyzeMarkdown(out))[0].tex.trim()).toBe(before);
  expect(normalizeMathLayout(out)).toBe(out);
});

it('fills missing quote continuation only inside a known closed formula', () => {
  const source = '> [!tip]\n> $$' + tex + '$$\n> body';
  const expected = '> [!tip]\n> $$\n> ' + tex.split('\n').join('\n> ') + '\n> $$\n> body';
  expect(normalizeMathLayout(source)).toBe(expected);
  expect(normalizeMathLayout(expected)).toBe(expected);
});

it('preserves TeX delimiter family and list/quote indentation', () => {
  expect(normalizeMathLayout('> - \\[a=b\\]')).toBe('> - \\[\n>   a=b\n>   \\]');
  expect(normalizeMathLayout('  \\[a\\]')).toBe('  \\[\n  a\n  \\]');
  expect(normalizeMathLayout('> -\t$$a=b$$')).toBe('> -\t$$\n>  \ta=b\n>  \t$$');
});

it('leaves inline, prose, code, incomplete, empty and single-line paste math alone', () => {
  for (const text of ['inline $x$', 'prose $$x$$ after', '`$$x$$`', '```tex\n$$x$$\n```', '    $$x$$', '$$x', '$$$$', '$$x$$'])
    expect(normalizeMathLayout(text, true)).toBe(text);
  const crlf = '> $$' + tex.replaceAll('\n', '\r\n> ') + '$$';
  expect(normalizeMathLayout(crlf)).not.toMatch(/(?<!\r)\n/);
});

it('uses structural paste context without rewriting or slicing preceding formula/prose bytes', () => {
  const incoming = '$$a\n=b$$';
  expect(normalizeMathPasteLayout(incoming, '> > ')).toBe('$$a =b$$');
  expect(normalizeMathPasteLayout(incoming, 'prose ')).toBe('$$a =b$$');
  expect(normalizeMathPasteLayout('b\n=c$$', '$$a')).toBe('b\n=c$$');
});

it('compacts matrix source retaining real row breaks, block identity, containers and CRLF outside math', () => {
  expect(collapseDisplayMath(splitMatrix)).toBe(oneLineMatrix);
  expect(collapseDisplayMath('> > ' + splitMatrix.replaceAll('\n', '\n> > ') + ' ^eq-m')).toBe('> > ' + oneLineMatrix + ' ^eq-m');
  expect(collapseDisplayMath('> - ' + splitMatrix.replaceAll('\n', '\n>   '))).toBe('> - ' + oneLineMatrix);
  expect(collapseDisplayMath(splitMatrix.replaceAll('\n', '\r\n') + '\r\nafter')).toBe(oneLineMatrix + '\r\nafter');
  const source = '\\[\n' + tex + '\n\\]';
  expect(collapseDisplayMath(source)).toBe('\\[' + tex.replaceAll('\n', ' ') + '\\]');
  expect(collapseDisplayMath('$$\nx\\\n$$')).toBe('$$x\\ $$');
  expect(collapseDisplayMath('$$\nx\\%\ny\n$$')).toBe('$$x\\% y$$');
});

it.each([
  '~~~tex\n' + splitMatrix + '\n~~~',
  '---\nmath: |\n  ' + splitMatrix.replaceAll('\n', '\n  ') + '\n---',
  '# Example\n\n<!--\n' + splitMatrix + '\n-->',
  'plain ' + splitMatrix,
  splitMatrix + ' plain suffix',
  splitMatrix.slice(0, -2),
  '$$\nx% comment\ny\n$$',
  '$$\n\\verb|hello| + \nx\n$$',
])('keeps source with significant or unspecified line breaks: %s', source => {
  expect(collapseDisplayMath(source)).toBe(source);
});
