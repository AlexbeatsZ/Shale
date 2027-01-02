import { agentPage, type DocumentSession } from '@shale/markdown-core';

// Non-Markdown tabs also reach the status bar and floating windows. Avoid
// requesting a Markdown analysis unless the document can have frontmatter.
export function agentSession(doc?: DocumentSession) {
  return doc?.snapshot.text.startsWith('---\n') && agentPage(doc.analysis) ? doc : undefined;
}

export function agentExcerpt(text: string) {
  return text.slice(0, 600).replace(/^\s*(?:#{1,6}|>)\s+/gm, '').replace(/\*\*|`/g, '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim();
}

export const agentTitle = (path: string) => path.split('/').at(-1)!.replace(/\.(md|markdown|board)$/i, '');
