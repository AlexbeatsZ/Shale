import { configureMarkdownSyntax, markdownSyntaxSignature, type MarkdownSyntaxOptions } from '@shale/markdown-core';
import { api, type VaultConfigurationSource } from './api';

/**
 * Vault Markdown syntax switches (PRD 1.88, docs/design/editor-tab-and-syntax.md).
 * The server owns the active grammar; this window adopts it once before the
 * first document is parsed. A later change needs a reload, because open
 * sessions, editors and derived caches were built from the previous grammar.
 */
export interface MarkdownSyntaxState { source: VaultConfigurationSource; configuration: MarkdownSyntaxOptions; error: string }
export const MARKDOWN_SYNTAX_PATH = '.shale/markdown.jsonc';
let adopted = '';
let reloading = false;

const withTimeout = <T,>(promise: Promise<T>, ms: number) => Promise.race([promise,
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`等待 ${ms / 1000} 秒无响应`)), ms))]);

/** Before rendering: returns a message to show when the grammar could not be confirmed. */
export async function adoptMarkdownSyntax(): Promise<string> {
  try {
    const state = await withTimeout(api.getMarkdownSyntax(), 8000);
    configureMarkdownSyntax(state.configuration);
    adopted = markdownSyntaxSignature(state.configuration);
    return state.error;
  } catch (error) {
    adopted = markdownSyntaxSignature();
    return `未能读取 Markdown 语法设置，暂按默认语法显示：${String(error)}`;
  }
}

/** Another device or an external edit changed the file: tell the user this window is behind. */
export async function markdownSyntaxChanged(notify: (message: string, ms?: number) => void): Promise<void> {
  if (reloading) return;
  try {
    const state = await api.getMarkdownSyntax();
    if (state.error) notify(state.error, 0);
    else if (markdownSyntaxSignature(state.configuration) !== adopted)
      notify('Markdown 语法设置已更改，执行命令「重新加载应用」或重启应用后生效。', 0);
  } catch (error) {
    notify(`读取 Markdown 语法设置失败：${String(error)}`, 0);
  }
}

/** Save, then reload this window after its workspace and documents are saved. */
export async function saveMarkdownSyntax(state: MarkdownSyntaxState, configuration: MarkdownSyntaxOptions,
  saveWorkspace: () => Promise<void>): Promise<void> {
  reloading = true;
  try {
    await saveWorkspace();
    await api.putMarkdownSyntax(state.source, configuration);
  } catch (error) {
    reloading = false;
    throw error;
  }
  window.location.reload();
}
