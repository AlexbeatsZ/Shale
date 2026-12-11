import { beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError, type TreeNode } from './api';
import { copyWorkspaceFile, duplicateWorkspaceFile } from './workspaceFileActions';

const state = vi.hoisted(() => ({ tree: null as TreeNode | null, loadTree: vi.fn(), notify: vi.fn() }));
vi.mock('./store', () => ({ useStore: { getState: () => state } }));
vi.mock('./shale/ui', () => ({ confirmAction: vi.fn() }));

const file = (name: string, path = name): TreeNode => ({ name, path, type: 'file' });
const folder = (name: string, children: TreeNode[]): TreeNode => ({ name, path: name, type: 'folder', children });
const root = (...children: TreeNode[]): TreeNode => folder('', children);

beforeEach(() => {
  state.tree = null;
  vi.clearAllMocks();
  vi.spyOn(api, 'copy').mockResolvedValue({ ok: true });
});

it('creates a duplicate beside an extensionless source and skips occupied sibling names', async () => {
  state.tree = root(folder('notes.v1', [
    file('README', 'notes.v1/README'),
    file('README copy', 'notes.v1/README copy'),
  ]));

  await duplicateWorkspaceFile('notes.v1/README');

  expect(api.copy).toHaveBeenCalledExactlyOnceWith('notes.v1/README', 'notes.v1/README copy 1');
  expect(state.loadTree).toHaveBeenCalledOnce();
  expect(state.notify).toHaveBeenCalledExactlyOnceWith('已创建副本');
});

it('retries only an explicit collision with a binary copy target created after the tree read', async () => {
  state.tree = root(file('image.png'), file('image copy.png'));
  vi.mocked(api.copy).mockRejectedValueOnce(new ApiError('目标已存在', 409, 'COPY_TARGET_EXISTS'));

  await duplicateWorkspaceFile('image.png');

  expect(vi.mocked(api.copy).mock.calls).toEqual([
    ['image.png', 'image copy 1.png'],
    ['image.png', 'image copy 2.png'],
  ]);
  expect(state.loadTree).toHaveBeenCalledOnce();
  expect(state.notify).toHaveBeenCalledExactlyOnceWith('已创建副本');
});

it('uses the original base on paste and copies a dotted directory without treating its suffix as an extension', async () => {
  state.tree = root(folder('notes.v1', []), folder('target', []));

  await copyWorkspaceFile('notes.v1', 'target');
  await copyWorkspaceFile('notes.v1', '');

  expect(vi.mocked(api.copy).mock.calls).toEqual([
    ['notes.v1', 'target/notes.v1'],
    ['notes.v1', 'notes.v1 copy'],
  ]);
});

it('reports copy failures with the source path instead of trying another name', async () => {
  vi.mocked(api.copy).mockRejectedValueOnce(new ApiError('Vault 已切换', 409, 'VAULT_CHANGED'));

  await duplicateWorkspaceFile('image.png');

  expect(api.copy).toHaveBeenCalledExactlyOnceWith('image.png', 'image copy.png');
  expect(state.loadTree).not.toHaveBeenCalled();
  expect(state.notify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/image\.png.*Vault 已切换/));
});
