import { expect, it } from 'vitest';
import { analyzeMarkdown, mathRegions } from '@shale/markdown-core';
import { normalizeMathLayout, normalizeMathPasteLayout } from './mathLayout';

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
  expect(normalizeMathPasteLayout(incoming, '> > ')).toBe('$$\n> > a\n> > =b\n> > $$');
  expect(normalizeMathPasteLayout(incoming, 'prose ')).toBe('$$\na\n=b\n$$');
  expect(normalizeMathPasteLayout('b\n=c$$', '$$a')).toBe('b\n=c$$');
});
