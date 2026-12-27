import { expect, it } from 'vitest';
import { findNode, patchFileStat } from './tree';
import type { TreeNode } from './api';

it('indexes exact hierarchical paths, shares unchanged subtrees, and tracks stat patches', () => {
  const a: TreeNode = { name: 'A.md', path: 'notes/A.md', type: 'file' };
  const more: TreeNode = { name: 'B.md', path: 'notes-more/B.md', type: 'file' };
  const folder: TreeNode = { name: 'notes', path: 'notes', type: 'folder', children: [a] };
  const root: TreeNode = { name: 'vault', path: '', type: 'folder', children: [folder,
    { name: 'notes-more', path: 'notes-more', type: 'folder', children: [more] }] };
  expect(findNode(root, 'notes')).toBe(folder);
  expect(findNode(root, 'notes/A.md')).toBe(a);
  expect(findNode(root, 'notes-more/B.md')).toBe(more);
  expect(findNode(root, 'notes/B.md')).toBeNull();
  expect(findNode(root, 'notes/A.md/impossible')).toBeNull();
  expect(findNode(root, '')).toBeNull();
  expect(findNode(folder, 'notes/A.md')).toBe(a);
  const changed = patchFileStat(root, 'notes/A.md', { mtime: 1, ctime: 2, size: 3 })!;
  expect(findNode(changed, 'notes/A.md')).toMatchObject({ size: 3 });
  expect(findNode(changed, 'notes-more/B.md')).toBe(more);
  expect(findNode(root, 'notes/A.md')).toBe(a);
});
