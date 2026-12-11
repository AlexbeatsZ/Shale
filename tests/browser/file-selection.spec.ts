import { test, expect } from './test';
import type { TreeNode } from '../../server/src/contracts';

// Disposable in-memory tree; deletion is intercepted before any API call.
test('a file-tree multi-selection shows its batch actions above the list', async ({ page }) => {
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const React = await import('/node_modules/.vite/deps/react.js');
    const ReactDOM = await import('/node_modules/.vite/deps/react-dom_client.js');
    const createRoot = ReactDOM.createRoot ?? ReactDOM.default.createRoot;
    const { default: FileTree } = await import('/src/components/FileTree.tsx');
    const { useStore } = await import('/src/lib/store.ts');
    const file = (path: string) => ({ name: path, path, type: 'file', extension: 'md', mtime: 1, ctime: 1, size: 1 });
    const removed: string[] = [];
    (window as any).fileSelection = { removed, moved: () => useStore.getState().movePath };
    useStore.setState({ tree: { name: 'Fixture', path: '', type: 'folder', children: ['a.md', 'b.md', 'c.md'].map(file) } as any,
      filePaths: ['a.md', 'b.md', 'c.md'], selected: [], openFile: async () => {}, removePath: async (path: string) => { removed.push(path); return { deleted: false }; } });
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div'); host.className = 'app theme-dark'; host.style.cssText = 'width:300px'; document.body.append(host);
    createRoot(host).render((React.default ?? React).createElement(FileTree));
  });
  const bar = page.getByRole('toolbar', { name: '所选文件操作' });
  await page.getByTitle('a.md', { exact: true }).click();
  await expect(bar).toHaveCount(0);
  await page.getByTitle('c.md', { exact: true }).click({ modifiers: ['Shift'] });
  await expect(bar).toContainText('已选 3');
  await page.screenshot({ path: test.info().outputPath('file-selection.png') });
  await bar.getByRole('button', { name: '移动' }).click();
  expect(await page.evaluate(() => (window as any).fileSelection.moved())).toEqual(['a.md', 'b.md', 'c.md']);
  await bar.getByRole('button', { name: '删除' }).click();
  const confirmation = page.getByRole('dialog', { name: '确认操作' });
  await expect(confirmation).toContainText('删除 3 项？');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => (window as any).fileSelection.removed)).toEqual([]);
  await expect(bar).toContainText('已选 3');
  await bar.getByRole('button', { name: '删除' }).click();
  await confirmation.getByRole('button', { name: '删除', exact: true }).click();
  await expect(bar).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).fileSelection.removed)).toEqual(['a.md', 'b.md', 'c.md']);
});

test('the file-tree duplicate menu copies binary files and extensionless files beside their source', async ({ page }) => {
  const file = (name: string): TreeNode => ({ name, path: `notes.v1/${name}`, type: 'file' });
  const children = ['README', 'image.png', 'image copy.png'].map(file);
  const tree: TreeNode = { name: 'Fixture', path: '', type: 'folder', children: [
    { name: 'notes.v1', path: 'notes.v1', type: 'folder', children },
  ] };
  const copies: { from: string; to: string }[] = [];
  await page.route('**/api/files/', route => route.fulfill({ json: tree }));
  await page.route('**/api/files/copy', async route => {
    const copy = route.request().postDataJSON();
    copies.push(copy);
    children.push(file(copy.to.split('/').at(-1)));
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto('/__render-test');
  await page.waitForFunction(() => Boolean(window.renderHarness));
  await page.evaluate(async () => {
    const React = await import('/node_modules/.vite/deps/react.js');
    const ReactDOM = await import('/node_modules/.vite/deps/react-dom_client.js');
    const { default: FileTree } = await import('/src/components/FileTree.tsx');
    const { default: ContextMenu } = await import('/src/components/ContextMenu.tsx');
    const { useStore } = await import('/src/lib/store.ts');
    await useStore.getState().loadTree();
    useStore.setState({ expanded: ['notes.v1'] });
    document.getElementById('root')!.hidden = true;
    const host = document.createElement('div');
    host.className = 'app theme-dark';
    host.style.width = '300px';
    document.body.append(host);
    const createElement = (React.default ?? React).createElement;
    (ReactDOM.createRoot ?? ReactDOM.default.createRoot)(host).render(
      createElement('div', null, createElement(FileTree), createElement(ContextMenu)),
    );
  });

  for (const [source, expected] of [['README', 'README copy'], ['image.png', 'image copy 1.png']]) {
    await page.getByTitle(`notes.v1/${source}`, { exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: '创建副本' }).click();
    await expect(page.getByTitle(`notes.v1/${expected}`, { exact: true })).toBeVisible();
  }
  expect(copies).toEqual([
    { from: 'notes.v1/README', to: 'notes.v1/README copy' },
    { from: 'notes.v1/image.png', to: 'notes.v1/image copy 1.png' },
  ]);
});
