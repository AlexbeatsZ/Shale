import { agentPage, equationContext } from '@shale/markdown-core';
import { isBoard } from './board';
import { documents } from './documents';
import { printDocument } from './printDocument';
import type { RenderContext } from './renderContext';
import { useStore } from './store';
import { createVaultRenderContext } from './vaultRenderContext';

export async function exportMarkdownToPdf(path: string): Promise<void> {
  const state = useStore.getState();
  const session = documents.get(path) ?? await documents.open(path);
  const snapshot = session.snapshot;
  const analysis = isBoard(snapshot.text) ? undefined : session.analysis;
  const page = analysis && agentPage(analysis);
  const agentHost = window.shaleDesktop?.agent;
  const base = createVaultRenderContext(path, {
    openLink: () => {},
    openMenu: () => {},
    files: () => [...useStore.getState().filePaths],
    reportError: state.notify,
  });
  const context: RenderContext = {
    ...base,
    ...(analysis && { equations: equationContext(analysis, 0), mathSource: { model: analysis, from: 0 } }),
    ...(page && !page.error && agentHost ? {
      agentPageId: page.id,
      localImage: target => agentHost.localImage(target),
      localDocument: target => agentHost.localDocument(target),
    } : {}),
  };
  const result = await printDocument(snapshot, context, { analysis });
  if (result.savedPath) {
    const name = result.savedPath.split(/[\\/]/).pop() ?? result.savedPath;
    useStore.getState().notify('已导出 PDF：' + name);
  }
}
