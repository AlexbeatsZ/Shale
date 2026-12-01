import { z } from 'zod';
import { applyEdits, modify } from 'jsonc-parser';
import { configureMarkdownSyntax, markdownSyntaxOptions, type MarkdownSyntaxOptions } from '@shale/markdown-core';
import { readVaultConfiguration, writeVaultConfiguration, parseConfiguration, type VaultConfigurationSource } from './vaultConfiguration.js';

/** Vault-level parse switches (PRD 1.88); missing keys keep the CommonMark default. */
export const MARKDOWN_SYNTAX_FILE = 'markdown.jsonc';
export const MARKDOWN_SYNTAX_PATH = '.shale/' + MARKDOWN_SYNTAX_FILE;
export const MarkdownSyntaxSchema = z.object({ indentedCode: z.boolean().default(true) }).strict();

let loadError = '';
let reindex: () => Promise<void> = async () => {};
/** The server owns its index lifecycle; a changed grammar rebuilds every parsed note. */
export function configureMarkdownSyntaxReindex(handler: () => Promise<void>): void { reindex = handler; }

/**
 * Read the Vault file and make it the process-wide grammar. An invalid file keeps
 * the grammar already in use and is reported, never silently replaced by defaults.
 * Loading never writes the Vault. Returns whether the grammar changed.
 */
export async function reloadMarkdownSyntax(): Promise<boolean> {
  let source: VaultConfigurationSource;
  try {
    source = await readVaultConfiguration(MARKDOWN_SYNTAX_FILE);
  } catch (error) {
    loadError = `无法读取 ${MARKDOWN_SYNTAX_PATH}：${error instanceof Error ? error.message : String(error)}`;
    return false;
  }
  try {
    const value: MarkdownSyntaxOptions = MarkdownSyntaxSchema.parse(source.exists ? parseConfiguration(source.content) ?? {} : {});
    loadError = '';
    return configureMarkdownSyntax(value);
  } catch (error) {
    loadError = `${MARKDOWN_SYNTAX_PATH} 无效，仍使用当前语法设置：${error instanceof Error ? error.message : String(error)}`;
    console.warn('[markdown syntax]', loadError);
    return false;
  }
}

/** The active grammar is what views must adopt, even when the file is invalid. */
export async function readMarkdownSyntax() {
  const source = await readVaultConfiguration(MARKDOWN_SYNTAX_FILE);
  return { source, configuration: markdownSyntaxOptions(), error: loadError };
}

export async function saveMarkdownSyntax(source: VaultConfigurationSource, input: unknown) {
  if (source.path !== MARKDOWN_SYNTAX_FILE) throw Object.assign(new Error('Invalid Markdown syntax configuration path'), { status: 400 });
  const configuration = MarkdownSyntaxSchema.parse(input);
  let content = source.content || '{}\n';
  for (const [key, value] of Object.entries(configuration))
    content = applyEdits(content, modify(content, [key], value, { formattingOptions: { insertSpaces: true, tabSize: 2, eol: '\n' } }));
  await writeVaultConfiguration({ ...source, content });
  await markdownSyntaxFileChanged();
  return readMarkdownSyntax();
}

/** Apply first so clients reading after the broadcast see the new grammar; the rebuild runs behind it. */
export async function markdownSyntaxFileChanged(): Promise<void> {
  if (!(await reloadMarkdownSyntax())) return;
  void reindex().catch(error => console.error('[markdown syntax] index rebuild failed', error));
}
