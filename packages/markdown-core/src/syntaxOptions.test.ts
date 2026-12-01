import { afterEach, expect, it } from 'vitest';
import { analyzeMarkdown, updateMarkdown, configureMarkdownSyntax, defaultMarkdownSyntax, markdownSyntaxSignature, nativeMarkdownExtensions } from './syntax.js';

afterEach(() => { configureMarkdownSyntax(defaultMarkdownSyntax); });
const names = (text: string, model = analyzeMarkdown(text)) => model.nodes.map(node => node.name);

it('disables only indented code; fenced code stays and setext remains off', () => {
  const text = 'para\n\n    indented\n\n```\nfenced\n```\n\nTitle\n---\n';
  expect(names(text)).toContain('CodeBlock');
  expect(configureMarkdownSyntax({ indentedCode: false })).toBe(true);
  expect(configureMarkdownSyntax({ indentedCode: false })).toBe(false);
  expect(names(text)).not.toContain('CodeBlock');
  expect(names(text)).toContain('FencedCode');
  expect(names(text)).not.toContain('SetextHeading2');
  expect(nativeMarkdownExtensions()[0]).toEqual({ remove: ['SetextHeading', 'IndentedCode'] });
  expect(markdownSyntaxSignature()).toBe('indentedCode=0');
});

it('reparses models built with the previous grammar instead of reusing their fragments', () => {
  const before = analyzeMarkdown('para\n\n    indented\n');
  configureMarkdownSyntax({ indentedCode: false });
  const text = 'para\n\n    indented\nmore\n';
  const next = updateMarkdown(before, text, [{ fromA: 18, toA: 18, fromB: 18, toB: 23 }]);
  expect(names(text, next)).not.toContain('CodeBlock');
});
