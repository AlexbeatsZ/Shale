import path from 'node:path';
import { factPattern } from './agentMemoryFiles';

export type MemorySources = (ids: string[]) => Promise<Map<string, string>>;

// Only the local catalog sees the question IDs. No note text or paths from
// the index are added to a model request.
export function memorySources(server: string, vault: string): MemorySources {
  return async ids => {
    const result = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 512) {
      const batch = ids.slice(i, i + 512);
      const response = await fetch(server + '/api/agent-memory-sources', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000),
        headers: { 'Content-Type': 'application/json', 'X-Vault-Identity': vault },
        body: JSON.stringify({ ids: batch }),
      });
      if (!response.ok) throw Error('无法核对记忆来源。');
      const paths = await response.json();
      if (!Array.isArray(paths) || paths.length !== batch.length) throw Error('记忆来源数量不符。');
      paths.forEach((file, index) => {
        if (typeof file === 'string' && file) result.set(batch[index], file);
      });
    }
    return result;
  };
}

export function inMemoryScope(file: string | undefined, folder: string, project?: string) {
  if (!file || !/\.(md|markdown)$/i.test(file)) return false;
  return project ? file.startsWith(folder + '/' + project + '/') : path.posix.dirname(file) === folder;
}

export async function excludedSources(files: Map<string, string>, folder: string, project?: string, lookup?: MemorySources) {
  const ids = new Set<string>();
  if (!lookup) return ids;
  for (const text of files.values()) {
    for (const line of text.split(/\r?\n/)) {
      const id = factPattern.exec(line)?.[3];
      if (id) ids.add(id);
    }
  }
  if (!ids.size) return ids;
  const paths = await lookup([...ids]);
  for (const id of ids) if (inMemoryScope(paths.get(id), folder, project)) ids.delete(id);
  return ids;
}

// Only the projection and its revision change. Never remove a line from the
// user's topic files because a conversation moved or the index is incomplete.
export function visibleTopics(files: Map<string, string>, excluded: Set<string>) {
  if (!excluded.size) return files;
  return new Map([...files].map(([key, text]) => [key, text.split(/\r?\n/).filter(line => {
    const match = factPattern.exec(line);
    return !match || !excluded.has(match[3]);
  }).join('\n')]));
}
