import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { TreeNode } from './api';

vi.mock('./tags/folderSession', async () => ({
  WorkspaceDocumentSession: (await import('@shale/markdown-core')).DocumentSession,
}));

import { api } from './api';
import { DocumentRegistry } from './documents';
import { useStore } from './store';

const makeTree = (files: string[]): TreeNode => ({
  name: 'Vault',
  path: '',
  type: 'folder',
  children: files.map((file) => ({ name: file.split('/').pop()!, path: file, type: 'file' })),
});

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('DocumentRegistry.changePaths saves affected sessions, blocks occupied targets, and relocates applied moves once', async () => {
  const registry = new DocumentRegistry();
  const writes: string[] = [];
  vi.spyOn(api, 'read').mockImplementation(async (path) => ({
    path,
    content: `content:${path}`,
    revision: `rev:${path}`,
    encoding: 'utf8',
    vault: 'v1',
  }));
  vi.spyOn(api, 'write').mockImplementation(async (path, content) => {
    writes.push(`${path}=${content}`);
    return { ok: true, path, revision: `rev2:${path}` };
  });

  const sessionA = await registry.open('a.md');
  sessionA.setRawText('edited A', 'user');
  const openTarget = await registry.open('Target/blocked.md');
  registry.isOpen = (path) => path === openTarget.id;

  const seen = new Set<string>();
  for (const path of ['a.md', 'Target/a.md', 'unrelated.md']) {
    registry.subscribePath(path, () => seen.add(path + ':' + (registry.get(path)?.id ?? 'gone')));
  }
  const appliedCalls: (readonly { from: string; to: string }[])[] = [];
  const workReady: { from: string; to: string }[][] = [];

  const outcome = await registry.changePaths(
    [
      { from: 'a.md', to: 'Target/a.md' },
      { from: 'blocked.md', to: 'Target/blocked.md' },
      { from: 'b.md', to: 'Target/b.md' },
    ],
    async (ready) => {
      workReady.push(ready);
      const moved = ready.filter((item) => item.from !== 'b.md');
      return {
        result: { moved, failed: [{ from: 'b.md', to: 'Target/b.md', error: 'exists' }] },
        applied: moved,
      };
    },
    (applied) => {
      appliedCalls.push(applied);
    },
  );

  expect(writes).toEqual(['a.md=edited A']);
  expect(workReady).toEqual([[
    { from: 'a.md', to: 'Target/a.md' },
    { from: 'b.md', to: 'Target/b.md' },
  ]]);
  expect(outcome.blocked).toHaveLength(1);
  expect(outcome.blocked[0]).toMatchObject({ from: 'blocked.md', to: 'Target/blocked.md' });
  expect(appliedCalls).toEqual([[{ from: 'a.md', to: 'Target/a.md' }]]);
  expect(registry.get('a.md')).toBeUndefined();
  expect(seen).toContain('a.md:gone');
  expect(seen).toContain('Target/a.md:Target/a.md');
  expect([...seen].some(item => item.startsWith('unrelated.md:'))).toBe(false);
  expect(registry.get('Target/a.md')).toBe(sessionA);
  expect(sessionA.id).toBe('Target/a.md');
});

it('store.movePaths sends one batch request, reloads the tree once, and remaps workspace paths in one update', async () => {
  const win = new EventTarget();
  vi.stubGlobal('window', win);

  const renameBatch = vi.spyOn(api, 'renameBatch').mockResolvedValue({
    ok: true,
    moved: [
      { from: 'a.md', to: 'Target/a.md' },
      { from: 'Folder', to: 'Target/Folder' },
    ],
    failed: [],
  });
  const treeSpy = vi.spyOn(api, 'tree').mockResolvedValue(makeTree(['Target/a.md', 'Target/Folder/child.md']));

  useStore.setState({
    tree: makeTree(['a.md', 'Folder/child.md']),
    filePaths: ['a.md', 'Folder/child.md'],
    tabs: [{ path: 'a.md', title: 'a.md' }, { path: 'Folder/child.md', title: 'child.md' }],
    expanded: ['Folder'],
    bookmarks: ['a.md'],
    recent: ['Folder/child.md'],
    selected: ['a.md', 'Folder'],
  });

  const events: CustomEvent[] = [];
  const listener = (event: Event) => events.push(event as CustomEvent);
  win.addEventListener('file-path-changed', listener);
  try {
    const result = await useStore.getState().movePaths([
      { from: 'a.md', to: 'Target/a.md' },
      { from: 'Folder', to: 'Target/Folder' },
    ]);
    expect(result.moved).toHaveLength(2);
    expect(result.failed).toEqual([]);
  } finally {
    win.removeEventListener('file-path-changed', listener);
  }

  expect(renameBatch).toHaveBeenCalledTimes(1);
  expect(treeSpy).toHaveBeenCalledTimes(1);
  expect(events).toHaveLength(1);
  expect(events[0].detail.moves).toEqual([
    { from: 'a.md', to: 'Target/a.md' },
    { from: 'Folder', to: 'Target/Folder' },
  ]);
  const next = useStore.getState();
  expect(next.tabs.map((tab) => tab.path)).toEqual(['Target/a.md', 'Target/Folder/child.md']);
  expect(next.expanded).toEqual(['Target/Folder']);
  expect(next.bookmarks).toEqual(['Target/a.md']);
  expect(next.recent).toEqual(['Target/Folder/child.md']);
});
