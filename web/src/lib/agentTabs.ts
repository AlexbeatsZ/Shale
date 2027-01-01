import { agentPage, type DocumentSession } from '@shale/markdown-core';
import type { Tab } from './store';
import { sidebarFilePath } from './workspaceTabs';
import type { SidebarTab } from './sidebarTabs';

// Non-Markdown tabs also reach the status bar and floating windows. Avoid
// requesting a Markdown analysis unless the document can have frontmatter.
export function agentSession(doc?: DocumentSession) {
  return doc?.snapshot.text.startsWith('---\n') && agentPage(doc.analysis) ? doc : undefined;
}

export function agentExcerpt(text: string) {
  return text.slice(0, 600).replace(/^\s*(?:#{1,6}|>)\s+/gm, '').replace(/\*\*|`/g, '')
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim();
}

export const agentTitle = (path: string) => path.split('/').at(-1)!.replace(/\.(md|markdown)$/i, '');

// The order must exist before restored, inactive documents have been classified.
export function markdownOrder(previous: unknown, tabs: Tab[], side: SidebarTab[], floating: readonly { path: string }[] = []): string[] {
  const open = new Set([...tabs.map(tab => tab.path), ...side.map(sidebarFilePath), ...floating.map(win => win.path)]
    .filter((path): path is string => !!path && /\.(md|markdown)$/i.test(path)));
  const saved = Array.isArray(previous) ? previous.filter(path => open.delete(path)) : [];
  const added = [...open].sort((a, b) => agentTitle(a).localeCompare(agentTitle(b), 'zh-CN', { numeric: true }) || a.localeCompare(b));
  return Array.isArray(previous) && !added.length && saved.length === previous.length ? previous : [...saved, ...added];
}

export function moveAgent(order: string[], from: string, to: string) {
  const start = order.indexOf(from), end = order.indexOf(to);
  if (start < 0 || end < 0 || start === end) return order;
  const next = order.slice();
  next.splice(start, 1);
  next.splice(end, 0, from);
  return next;
}
