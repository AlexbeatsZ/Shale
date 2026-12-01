import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { analyzeMarkdown, configureMarkdownSyntax, defaultMarkdownSyntax, markdownSyntaxOptions } from '@shale/markdown-core';
import { reloadMarkdownSyntax, readMarkdownSyntax, saveMarkdownSyntax, configureMarkdownSyntaxReindex } from './markdownSyntax.js';

const fixture = vi.hoisted(() => ({ root: '' }));
vi.mock('./vaultFile.js', async original => ({ ...await original<typeof import('./vaultFile.js')>(), getVaultRoot: async () => fixture.root }));
let directory: string;
let file: string;
const hasCodeBlock = (text: string) => analyzeMarkdown(text).nodes.some(node => node.name === 'CodeBlock');
beforeEach(async () => {
  const base = path.join(os.tmpdir(), '.agents'); await fs.mkdir(base, { recursive: true });
  directory = await fs.mkdtemp(path.join(base, 'markdown-syntax-'));
  fixture.root = path.join(directory, 'vault'); await fs.mkdir(fixture.root);
  file = path.join(fixture.root, '.shale/markdown.jsonc');
});
afterEach(async () => {
  configureMarkdownSyntax(defaultMarkdownSyntax); configureMarkdownSyntaxReindex(async () => {});
  await fs.rm(directory, { recursive: true, force: true });
});

it('uses the CommonMark default without creating the file', async () => {
  expect(await reloadMarkdownSyntax()).toBe(false);
  expect(markdownSyntaxOptions()).toEqual({ indentedCode: true });
  await expect(fs.access(path.join(fixture.root, '.shale'))).rejects.toThrow();
  expect(hasCodeBlock('para\n\n    code')).toBe(true);
});

it('applies an external file and keeps the active grammar when the file is invalid', async () => {
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, '// user\n{ "indentedCode": false }\n');
  expect(await reloadMarkdownSyntax()).toBe(true);
  expect(hasCodeBlock('para\n\n    code')).toBe(false);
  await fs.writeFile(file, '{ "indentedCode": "no" }');
  expect(await reloadMarkdownSyntax()).toBe(false);
  const state = await readMarkdownSyntax();
  expect(state.configuration).toEqual({ indentedCode: false });
  expect(state.error).toContain('markdown.jsonc');
  expect(await fs.readFile(file, 'utf8')).toBe('{ "indentedCode": "no" }');
});

it('saves with comments preserved, rebuilds the index once and rejects a stale revision', async () => {
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, '// keep\n{\n  "indentedCode": true\n}\n');
  const rebuilds: number[] = [];
  configureMarkdownSyntaxReindex(async () => { rebuilds.push(1); });
  const { source } = await readMarkdownSyntax();
  const saved = await saveMarkdownSyntax(source, { indentedCode: false });
  expect(saved.configuration).toEqual({ indentedCode: false });
  expect(await fs.readFile(file, 'utf8')).toBe('// keep\n{\n  "indentedCode": false\n}\n');
  expect(rebuilds).toEqual([1]);
  await expect(saveMarkdownSyntax(source, { indentedCode: true })).rejects.toBeTruthy();
});
