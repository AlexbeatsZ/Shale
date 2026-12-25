import { agentPage, equationContext } from '@shale/markdown-core';
import { documents } from './documents';
import { printDocument } from './printDocument';
import type { RenderContext } from './renderContext';
import { useStore } from './store';
import { createVaultRenderContext } from './vaultRenderContext';

export async function exportMarkdownToPdf(path: string): Promise<void> {
  const state = useStore.getState();
  const session = documents.get(path) ?? await documents.open(path);
  const page = agentPage(session.analysis);
  const agentHost = window.shaleDesktop?.agent;
  const base = createVaultRenderContext(path, {
    openLink: () => {},
    openMenu: () => {},
    files: () => [...useStore.getState().filePaths],
    reportError: state.notify,
  });
  const context: RenderContext = {
    ...base,
    equations: equationContext(session.analysis, 0),
    mathSource: { model: session.analysis, from: 0 },
    ...(page && !page.error && agentHost ? {
      agentPageId: page.id,
      localImage: target => agentHost.localImage(target),
      localDocument: target => agentHost.localDocument(target),
    } : {}),
  };
  const result = await printDocument(session.snapshot, context, { analysis: session.analysis });
  if (result.savedPath) {
    const name = result.savedPath.split(/[\\/]/).pop() ?? result.savedPath;
    useStore.getState().notify('已导出 PDF：' + name);
  }
}
