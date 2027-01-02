import { confirmAction } from '../lib/shale/ui';
import {
  archiveTargetPath,
  archiveWorkspaceFile,
  archiveWorkspacePaths,
  copyWorkspaceFile,
  deleteWorkspaceFile,
  duplicateWorkspaceFile,
  isPinnedPath,
  parentDir,
  togglePinWorkspaceFile,
} from '../lib/workspaceFileActions';
import { exportMarkdownToPdf } from '../lib/exportPdf';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore, type TreeSort, type ContextMenuItem } from '../lib/store';
import { extendFileMenu } from '../lib/shale/menus';
import { api, type TreeNode } from '../lib/api';
import { findNode, pruneDescendants } from '../lib/tree';
import { hasDraggedPaths, readDraggedPaths, writeDraggedPaths } from '../lib/filePathDrag';
import { nativeBatchTagMenuItems, openTagOperation } from '../lib/tags/actions';
import { menuModifiers } from '../lib/configuredMenus/transform';
import Icon from './Icon';
import { formatUserError } from '../lib/userError';
import { fileManagerMenuItems } from '../lib/revealInFileManager';
import SelectionBar from './SelectionBar';
import { useSyncConflict, useSyncConflicts, withIncomingConflicts } from '../lib/syncConflicts';
import SyncChanges from './SyncChanges';
import LoadingIndicator from './LoadingIndicator';

/** Inline rename box shown in place of a tree row's name (Shale-style). */
function RenameInput({ node, onDone }: { node: TreeNode; onDone: () => void }) {
  const renamePath = useStore((s) => s.renamePath);
  const notify = useStore((s) => s.notify);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    // Select the name but not the extension, like Shale.
    const dot = node.type === 'file' ? node.name.lastIndexOf('.') : -1;
    el.setSelectionRange(0, dot > 0 ? dot : node.name.length);
  }, [node.name, node.type]);

  const finish = (commit: boolean) => async () => {
    if (done.current) return;
    done.current = true;
    const name = (ref.current?.value ?? '').trim();
    onDone();
    if (!commit || !name || name === node.name) return;
    const dir = parentDir(node.path);
    const to = dir ? `${dir}/${name}` : name;
    if (to === node.path) return;
    try {
      await renamePath(node.path, to);
    } catch (e: any) {
      notify(e?.message ?? "重命名失败");
    }
  };

  return (
    <input
      ref={ref}
      className="tree-rename"
      defaultValue={node.name}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); void finish(true)(); }
        else if (e.key === 'Escape') { e.preventDefault(); void finish(false)(); }
      }}
      onBlur={finish(true)}
    />
  );
}

function fileIcon(node: TreeNode): string | null {
  const ext = node.ext ?? '';
  if (/\.(md|markdown)$/.test(ext)) return null; // markdown: text only, like Shale
  if (/\.(png|jpe?g|gif|svg|webp)$/.test(ext)) return 'image';
  if (ext === '.pdf') return 'file-pdf';
  if (/^\.pptx?$/.test(ext)) return 'presentation';
  return 'paperclip';
}

/** Files covered by a selection; folders include their saved descendants. */
function selectedFiles(selection: string[]): string[] {
  return useStore.getState().filePaths.filter(path => selection.some(parent => path === parent || path.startsWith(parent + '/')));
}

async function deleteSelected(captured: string[]) {
  const { removePath, notify, setSelected } = useStore.getState();
  const paths = pruneDescendants(captured);
  if (!paths.length || !await confirmAction(`删除 ${paths.length} 项？`, { confirmText: '删除', warning: true })) return;
  let n = 0;
  for (const p of paths) {
    try { await removePath(p); n++; }
    catch (error) { notify(String(error)); }
  }
  setSelected([]);
  notify(`已删除 ${n} 项`);
}

/** Move every path into targetDir ('' = vault root). Skips no-ops and self/descendant moves. */
async function moveItemsTo(paths: string[], targetDir: string): Promise<void> {
  const { movePaths, setSelected, notify } = useStore.getState();
  const items: { from: string; to: string }[] = [];
  for (const from of pruneDescendants(paths)) {
    if (!from) continue;
    const base = from.split('/').pop()!;
    const to = targetDir ? `${targetDir}/${base}` : base;
    if (to === from) continue; // already there
    if (targetDir === from || targetDir.startsWith(`${from}/`)) continue; // into self/descendant
    items.push({ from, to });
  }
  if (!items.length) {
    setSelected([]);
    return;
  }
  try {
    const { moved, failed } = await movePaths(items);
    setSelected([]);
    if (failed.length) {
      const first = failed[0];
      const reason = formatUserError(first.error, '移动失败');
      notify(moved.length
        ? `已移动 ${moved.length} 项，${failed.length} 项失败：${first.from}（${reason}）`
        : failed.length === 1 ? reason : `${failed.length} 项移动失败：${first.from}（${reason}）`);
    } else if (moved.length > 1) {
      notify(`已移动 ${moved.length} 项`);
    }
  } catch (err) {
    notify(formatUserError(err, '移动失败'));
  }
}

/** Visible tree rows in display order — used to resolve a Shift-click range. */
function visibleOrder(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.tree-row[data-path]')]
    .map((el) => el.dataset.path!)
    .filter(Boolean);
}

function Node({ node, depth }: { node: TreeNode; depth: number }) {
  const expanded = useStore((s) => s.expanded);
  const toggleFolder = useStore((s) => s.toggleFolder);
  const open = expanded.includes(node.path); // persisted across reloads
  const activePath = useStore((s) => s.panes.main.path);
  const openFile = useStore((s) => s.openFile);
  const openToSide = useStore((s) => s.openToSide);
  const loadTree = useStore((s) => s.loadTree);
  const renamePath = useStore((s) => s.renamePath);
  const removePath = useStore((s) => s.removePath);
  const openContextMenu = useStore((s) => s.openContextMenu);
  const setMovePath = useStore((s) => s.setMovePath);
  const clipboard = useStore((s) => s.clipboard);
  const setClipboard = useStore((s) => s.setClipboard);
  const newNote = useStore((s) => s.newNote);
  const newFolder = useStore((s) => s.newFolder);
  const renamingPath = useStore((s) => s.renamingPath);
  const setRenamingPath = useStore((s) => s.setRenamingPath);
  const toggleBookmark = useStore((s) => s.toggleBookmark);
  const bookmarks = useStore((s) => s.bookmarks);
  const notify = useStore((s) => s.notify);
  const isSelected = useStore((s) => s.selected.includes(node.path));
  const setSelected = useStore((s) => s.setSelected);
  const setSelectAnchor = useStore((s) => s.setSelectAnchor);
  const conflict = useSyncConflict(node.path);

  const isFolder = node.type === 'folder';
  const editing = renamingPath === node.path;
  const isCut = clipboard?.mode === 'cut' && clipboard.path === node.path;

  // Click selection: plain = single (+open/toggle), Cmd/Ctrl = toggle one,
  // Shift = range from the anchor across the visible rows (like Shale/Finder).
  const onRowClick = (e: React.MouseEvent) => {
    // Option/Alt is the explicit background-open gesture. Keep ordinary
    // clicks focused on replacing the current page and leave folders to their
    // normal expand/collapse behavior.
    if (e.altKey && (!isFolder || node.virtualDocument)) {
      setSelected([node.path]);
      setSelectAnchor(node.path);
      void useStore.getState().navigate(node.path, { disposition: 'background' });
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const cur = useStore.getState().selected;
      setSelected(cur.includes(node.path) ? cur.filter((p) => p !== node.path) : [...cur, node.path]);
      setSelectAnchor(node.path);
      return;
    }
    if (e.shiftKey) {
      e.preventDefault(); // don't text-select across rows
      const order = visibleOrder();
      const anchor = useStore.getState().selectAnchor ?? node.path;
      const a = order.indexOf(anchor);
      const b = order.indexOf(node.path);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        setSelected(order.slice(lo, hi + 1));
      } else {
        setSelected([node.path]);
      }
      return;
    }
    setSelected([node.path]);
    setSelectAnchor(node.path);
    if (isFolder && !node.virtualDocument) toggleFolder(node.path);
    else void openFile(node.path, true, undefined, { replaceCurrent: true });
  };

  const doRename = () => setRenamingPath(node.path);
  const doDelete = () => deleteWorkspaceFile(node.path);

  const doMove = () => setMovePath(node.path);

  const doClipboard = (mode: 'copy' | 'cut') => () => {
    setClipboard({ path: node.path, mode });
    notify(mode === 'cut' ? "已剪切" : "已复制");
  };
  const doPaste = async () => {
    const clip = useStore.getState().clipboard;
    if (!clip) return;
    const targetDir = isFolder ? node.path : parentDir(node.path);
    // Never paste a folder into itself or one of its own descendants.
    if (clip.path === targetDir || targetDir.startsWith(`${clip.path}/`)) {
      notify("无法粘贴至其自身");
      return;
    }
    const base = clip.path.split('/').pop()!;
    const srcDir = parentDir(clip.path);
    if (clip.mode === 'cut') {
      if (targetDir === srcDir) { setClipboard(null); return; } // already here — no-op
      const to = targetDir ? `${targetDir}/${base}` : base;
      try {
        await renamePath(clip.path, to);
        setClipboard(null);
        notify("已移动");
      } catch (e) {
        notify(formatUserError(e, "粘贴失败"));
      }
      return;
    }
    // copy — recursive server-side copy (works for both files and folders).
    try {
      await copyWorkspaceFile(clip.path, targetDir);
      notify("已粘贴");
    } catch (error) {
      notify(`${clip.path}：粘贴失败（${formatUserError(error)}）`);
    }
  };

  const copyPath = () => {
    navigator.clipboard?.writeText(node.path).catch(() => {});
    notify("路径已复制");
  };

  const onContext = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const sel = useStore.getState().selected;
    const menuContext = (paths: string[]) => ({ kind: paths.length === 1 && isFolder ? 'folder' : 'file', source: 'file-explorer', paths,
      activePath: useStore.getState().panes.main.path ?? undefined, modifiers: menuModifiers(e.nativeEvent),
      fileTypes: paths.map(path => findNode(useStore.getState().tree, path)?.type === 'folder' ? '' : path.split('.').at(-1) ?? '') });
    // Right-clicking a row that's part of a multi-selection → bulk actions.
    if (sel.length > 1 && sel.includes(node.path)) {
      openContextMenu({
        x: e.clientX,
        y: e.clientY,
        items: extendFileMenu([
          { id: 'file:move-selected', label: `移动 ${sel.length} 项至…`, onClick: () => setMovePath(sel) },
          { id: 'file:archive-selected', label: `归档 ${sel.length} 项至 99 归档`, onClick: () => { void archiveWorkspacePaths(sel); } },
          ...nativeBatchTagMenuItems({ kind: 'files', paths: selectedFiles(sel) }),
          { label: '', separator: true },
          { id: 'file:delete-selected', label: `删除 ${sel.length} 项`, danger: true, onClick: () => { void deleteSelected(sel); } },
        ], sel, menuContext(sel)),
      });
      return;
    }
    // Right-clicking outside the selection collapses it onto this single row.
    if (!sel.includes(node.path)) { setSelected([node.path]); setSelectAnchor(node.path); }
    const items: ContextMenuItem[] = isFolder
      ? [
          ...(node.virtualDocument ? [
            { id: 'file:open', label: '打开', onClick: () => openFile(node.path) },
            { id: 'file:open-to-side', label: '在右侧打开', onClick: () => openToSide(node.path) },
          ] : []),
          { id: 'file:virtual-document', label: node.virtualDocument ? '停用连续文档' : '设为连续文档', onClick: async () => {
            try {
              if (node.virtualDocument) await api.disableVirtualDocument(node.path, node.virtualDocument.revision);
              else await api.enableVirtualDocument(node.path);
              await loadTree();
              if (!node.virtualDocument) await openFile(node.path);
            } catch (error) { notify(formatUserError(error)); }
          } },
          { id: 'file:new-note', label: "新建笔记", onClick: () => newNote(node.path) },
          { id: 'file:new-board', label: '新建白板', onClick: () => newNote(node.path, undefined, 'board') },
          { id: 'file:new-agent', label: '新建 Agent Page', icon: 'sparkles', onClick: () => newNote(node.path, undefined, 'agent') },
          { id: 'file:new-folder', label: "新建文件夹", onClick: () => newFolder(node.path) },
          { label: '', separator: true },
          { id: 'file:copy', label: "复制", onClick: doClipboard('copy') },
          { id: 'file:cut', label: "剪切", onClick: doClipboard('cut') },
          ...(clipboard ? [{ id: 'file:paste', label: "粘贴", onClick: doPaste }] : []),
          { label: '', separator: true },
          { id: 'file:rename', label: "重命名…", onClick: doRename },
          { id: 'file:toggle-pin', label: isPinnedPath(node.path) ? '取消置顶' : '置顶', onClick: () => { void togglePinWorkspaceFile(node.path); } },
          { id: 'file:move', label: "移动文件夹至…", onClick: doMove },
          ...(archiveTargetPath(node.path) ? [{ id: 'file:archive', label: '归档至 99 归档', onClick: () => { void archiveWorkspaceFile(node.path); } }] : []),
          { id: 'file:copy-path', label: "复制路径", onClick: copyPath },
          { label: '', separator: true },
          { id: 'file:delete', label: "删除", danger: true, onClick: doDelete },
        ]
      : [
          { id: 'file:open', label: "打开", onClick: () => openFile(node.path) },
          { id: 'file:open-to-side', label: "在右侧打开", onClick: () => openToSide(node.path) },
          { id: 'file:open-floating', label: '在浮窗中打开', icon: 'external-link', onClick: () => void useStore.getState().openFloatingWindow(node.path) },
          { label: '', separator: true },
          { id: 'file:bookmark', label: bookmarks.includes(node.path) ? "移除书签" : "添加书签", onClick: () => toggleBookmark(node.path) },
          { id: 'file:duplicate', label: "创建副本", onClick: () => duplicateWorkspaceFile(node.path) },
          ...(/\.(?:md|markdown)$/i.test(node.path) ? [{
            id: 'file:export-pdf',
            label: '导出为 PDF…',
            icon: 'file-pdf',
            onClick: () => {
              void exportMarkdownToPdf(node.path).catch(error => {
                if (!(error instanceof Error && error.name === 'AbortError')) notify(formatUserError(error));
              });
            },
          }] : []),
          { label: '', separator: true },
          { id: 'file:copy', label: "复制", onClick: doClipboard('copy') },
          { id: 'file:cut', label: "剪切", onClick: doClipboard('cut') },
          ...(clipboard ? [{ id: 'file:paste', label: "粘贴", onClick: doPaste }] : []),
          { label: '', separator: true },
          { id: 'file:rename', label: "重命名…", onClick: doRename },
          { id: 'file:toggle-pin', label: isPinnedPath(node.path) ? '取消置顶' : '置顶', onClick: () => { void togglePinWorkspaceFile(node.path); } },
          { id: 'file:move', label: "移动文件至…", onClick: doMove },
          ...(archiveTargetPath(node.path) ? [{ id: 'file:archive', label: '归档至 99 归档', onClick: () => { void archiveWorkspaceFile(node.path); } }] : []),
          { label: '', separator: true },
          { id: 'file:delete', label: "删除", danger: true, onClick: doDelete },
        ];
    items.push(...fileManagerMenuItems(node.path, isFolder, notify));
    items.push(...nativeBatchTagMenuItems(isFolder ? { kind: 'folder', path: node.path } : { kind: 'files', paths: [node.path] }));
    openContextMenu({ x: e.clientX, y: e.clientY, items: extendFileMenu(items,[node.path], menuContext([node.path])) });
  };

  const onDragStart = (e: React.DragEvent) => {
    // Drag the whole selection if this row is part of it; otherwise drag just it
    // (and make it the selection, so the highlight matches what's being dragged).
    const sel = useStore.getState().selected;
    const paths = sel.includes(node.path) && sel.length > 1 ? sel : [node.path];
    if (!sel.includes(node.path)) { setSelected([node.path]); setSelectAnchor(node.path); }
    writeDraggedPaths(e.dataTransfer, paths);
  };

  if (isFolder && !node.virtualDocument) {
    return (
      <div className="tree-item">
        <div
          className={`tree-row folder ${isSelected ? 'selected' : ''}`}
          style={isCut ? { opacity: 0.5 } : undefined}
          data-path={node.path}
          draggable
          onDragStart={onDragStart}
          onClick={onRowClick}
          onContextMenu={onContext}
        >
          <span className="twisty">
            <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
          </span>
          {editing ? (
            <RenameInput node={node} onDone={() => setRenamingPath(null)} />
          ) : (
            <span className="name">{node.name}</span>
          )}
        </div>
        {open && (
          <div className="tree-children">
            {(node.children ?? []).map((c) => (
              <Node key={c.path} node={c} depth={depth + 1} />
            ))}
          </div>
        )}
      </div>
    );
  }

  const fi = node.virtualDocument ? 'book-open' : fileIcon(node);
  return (
    <div className="tree-item">
      <div
        className={`tree-row ${activePath === node.path ? 'active' : ''} ${isSelected ? 'selected' : ''}${conflict ? ` sync-conflict is-${conflict.action}` : ''}`}
        style={isCut ? { opacity: 0.5 } : undefined}
        data-path={node.path}
        draggable
        onDragStart={onDragStart}
        onClick={onRowClick}
        onContextMenu={onContext}
        // A file is a valid drop target too: dropping onto it moves the dragged
        // item into the file's parent folder (Shale behaviour). Without this,
        // drops on a file — or anywhere inside an expanded folder's contents —
        // bubble up to the root handler and either no-op or move to the vault root.
        title={node.path}
      >
        <span className="twisty leaf" />
        {fi && <span className="twisty"><Icon name={fi} size={14} /></span>}
        {editing ? (
          <RenameInput node={node} onDone={() => setRenamingPath(null)} />
        ) : (
          <span className="name">{node.virtualDocument?.title ?? node.name.replace(/\.(md|markdown)$/, '')}</span>
        )}
        {bookmarks.includes(node.path) && <Icon name="bookmark" size={12} className="bm-star" />}
        {conflict && <span className="sync-conflict-letter" title={conflict.action === 'add' ? '同步冲突：服务器新增' : conflict.action === 'delete' ? '同步冲突：服务器删除' : '同步冲突：双方修改'}>{conflict.action === 'add' ? 'A' : conflict.action === 'delete' ? 'D' : 'M'}</span>}
      </div>
    </div>
  );
}

/** All folder paths in the tree (used by the header's Expand-all button). */
export function collectFolderPaths(root: TreeNode | null): string[] {
  if (!root) return [];
  const out: string[] = [];
  const walk = (n: TreeNode) => {
    for (const c of n.children ?? []) {
      if (c.type === 'folder') { out.push(c.path); walk(c); }
    }
  };
  walk(root);
  return out;
}

/**
 * Recursively sort a tree's children by the chosen order. Folders are always
 * grouped first and ordered by name (like Shale); the time/name criterion
 * applies to files. Only rendered (expanded) folders' children are shown, so
 * this naturally sorts just what's visible in the panel.
 */
function sortTree(node: TreeNode, order: TreeSort): TreeNode {
  if (!node.children) return node;
  const cmp = (a: TreeNode, b: TreeNode): number => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    if (a.type === 'folder') return a.name.localeCompare(b.name);
    switch (order) {
      case 'name-desc': return -a.name.localeCompare(b.name);
      case 'mtime-desc': return (b.mtime ?? 0) - (a.mtime ?? 0);
      case 'mtime-asc': return (a.mtime ?? 0) - (b.mtime ?? 0);
      case 'ctime-desc': return (b.ctime ?? 0) - (a.ctime ?? 0);
      case 'ctime-asc': return (a.ctime ?? 0) - (b.ctime ?? 0);
      default: return a.name.localeCompare(b.name); // name-asc
    }
  };
  const children = node.children
    .map((c) => (c.type === 'folder' ? sortTree(c, order) : c))
    .sort(cmp);
  return { ...node, children };
}

export default function FileTree() {
  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<{ row?: HTMLElement; directory?: string; hover?: number; frame?: number; scroll?: HTMLElement; speed: number }>({ speed: 0 });
  const clearDrag = () => {
    const state = drag.current;
    state.row?.classList.remove('drop-target'); host.current?.classList.remove('drop-target');
    if (state.hover) window.clearTimeout(state.hover);
    if (state.frame) cancelAnimationFrame(state.frame);
    drag.current = { speed: 0 };
  };
  useEffect(() => {
    const finish = () => clearDrag();
    window.addEventListener('dragend', finish); window.addEventListener('drop', finish); window.addEventListener('blur', finish);
    return () => { finish(); window.removeEventListener('dragend', finish); window.removeEventListener('drop', finish); window.removeEventListener('blur', finish); };
  }, []);
  const targetDirectory = (target: EventTarget) => {
    const element = target instanceof Element ? target : null;
    // The indentation beside expanded descendants belongs to their containing folder.
    const row = element?.closest<HTMLElement>('.tree-row[data-path]')
      ?? element?.closest('.tree-item')?.querySelector<HTMLElement>(':scope > .tree-row[data-path]');
    const path = row?.dataset.path ?? '';
    const node = findNode(useStore.getState().tree, path);
    return node?.type === 'folder' ? path : parentDir(path);
  };
  const onTreeDragOver = (event: React.DragEvent) => {
    if (!hasDraggedPaths(event.dataTransfer)) return;
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'move';
    const directory = targetDirectory(event.target), state = drag.current;
    if (directory !== state.directory) {
      state.row?.classList.remove('drop-target'); host.current?.classList.remove('drop-target');
      if (state.hover) window.clearTimeout(state.hover);
      state.directory = directory;
      state.row = directory ? host.current?.querySelector<HTMLElement>(`.tree-row[data-path="${CSS.escape(directory)}"]`) ?? undefined : undefined;
      (state.row ?? host.current)?.classList.add('drop-target');
      if (directory && !useStore.getState().expanded.includes(directory)) state.hover = window.setTimeout(() => {
        const store = useStore.getState();
        if (drag.current.directory === directory && !store.expanded.includes(directory)) store.setExpanded([...store.expanded, directory]);
      }, 550);
    }
    let scroll = host.current?.parentElement;
    while (scroll && !/auto|scroll/.test(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
    if (scroll) {
      const rect = scroll.getBoundingClientRect(), edge = 32;
      state.scroll = scroll;
      state.speed = event.clientY < rect.top + edge ? -Math.max(2, (rect.top + edge - event.clientY) / 3)
        : event.clientY > rect.bottom - edge ? Math.max(2, (event.clientY - rect.bottom + edge) / 3) : 0;
      if (state.speed && !state.frame) {
        const step = () => {
          if (drag.current !== state || !state.speed) { state.frame = undefined; return; }
          state.scroll?.scrollBy(0, state.speed); state.frame = requestAnimationFrame(step);
        };
        state.frame = requestAnimationFrame(step);
      }
    }
  };
  const rawTree = useStore((s) => s.tree);
  const treeSort = useStore((s) => s.treeSort);
  const syncConflicts = useSyncConflicts();
  const tree = useMemo(() => rawTree ? sortTree(withIncomingConflicts(rawTree, syncConflicts), treeSort) : rawTree,
    [rawTree, syncConflicts, treeSort]);
  const notify = useStore((s) => s.notify);
  const clipboard = useStore((s) => s.clipboard);
  const setClipboard = useStore((s) => s.setClipboard);
  const openContextMenu = useStore((s) => s.openContextMenu);
  const newNote = useStore((s) => s.newNote);
  const newFolder = useStore((s) => s.newFolder);
  const selected = useStore((s) => s.selected);
  const setMovePath = useStore((s) => s.setMovePath);

  // "Reveal file in navigation": scroll + flash the row once its folders expand.
  useEffect(() => {
    let previous: HTMLElement | undefined, timer = 0, frame = 0;
    const onReveal = (e: Event) => {
      const path = (e as CustomEvent<{ path: string }>).detail?.path;
      if (!path) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = document.querySelector<HTMLElement>(`.tree-row[data-path="${CSS.escape(path)}"]`);
        if (!el) return;
        window.clearTimeout(timer);
        previous?.classList.remove('reveal-flash');
        previous = el;
        el.scrollIntoView({ block: 'center' });
        el.classList.add('reveal-flash');
        timer = window.setTimeout(() => el.classList.remove('reveal-flash'), 1200);
      });
    };
    window.addEventListener('wo-reveal-file', onReveal);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); window.removeEventListener('wo-reveal-file', onReveal); };
  }, []);

  const setSelected = useStore((s) => s.setSelected);

  const onRootDrop = async (e: React.DragEvent) => {
    const paths = readDraggedPaths(e.dataTransfer);
    if (!paths.length) return;
    e.preventDefault(); e.stopPropagation();
    const directory = targetDirectory(e.target); clearDrag();
    await moveItemsTo(paths, directory);
  };

  // Paste into the vault root (right-click on the empty area of the file tree).
  const pasteToRoot = async () => {
    const clip = useStore.getState().clipboard;
    if (!clip) return;
    const base = clip.path.split('/').pop()!;
    if (clip.mode === 'cut') {
      if (!clip.path.includes('/')) { setClipboard(null); return; } // already at root — no-op
      try {
        await useStore.getState().renamePath(clip.path, base);
        setClipboard(null);
        notify("已移动");
      } catch (e) {
        notify(formatUserError(e, "粘贴失败"));
      }
      return;
    }
    try {
      await copyWorkspaceFile(clip.path, '');
      notify("已粘贴");
    } catch (error) {
      notify(`${clip.path}：粘贴失败（${formatUserError(error)}）`);
    }
  };

  const onRootContext = (e: React.MouseEvent) => {
    e.preventDefault();
    openContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { id: 'file:new-note', label: "新建笔记", onClick: () => newNote('') },
        { id: 'file:new-board', label: '新建白板', onClick: () => newNote('', undefined, 'board') },
          { id: 'file:new-agent', label: '新建 Agent Page', icon: 'sparkles', onClick: () => newNote(undefined, undefined, 'agent') },
        { id: 'file:new-folder', label: "新建文件夹", onClick: () => newFolder('') },
        ...(clipboard
          ? [{ label: '', separator: true }, { id: 'file:paste', label: "粘贴", onClick: pasteToRoot }]
          : []),
      ],
    });
  };

  if (!tree) return <div className="panel-empty"><LoadingIndicator label="正在读取文件列表" compact /></div>;
  if (!tree.children?.length)
    return (
      <div className="panel-empty" onContextMenu={onRootContext} style={{ minHeight: '100%' }}>
        仓库为空
      </div>
    );
  return (
    <div
      ref={host}
      className="file-tree"
      onDragEnter={onTreeDragOver}
      onDragOver={onTreeDragOver}
      onDragLeave={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX <= rect.left || event.clientX >= rect.right || event.clientY <= rect.top || event.clientY >= rect.bottom) clearDrag();
      }}
      onDrop={onRootDrop}
      onContextMenu={onRootContext}
      // Click on the empty area below the rows clears the selection.
      onClick={(e) => { if (e.target === e.currentTarget) setSelected([]); }}
      style={{ minHeight: '100%' }}
    >
      {selected.length > 1 && <SelectionBar label="所选文件操作" count={selected.length} onClose={() => setSelected([])}>
        <button type="button" onClick={() => setMovePath(selected)}><Icon name="folder" size={13} />移动</button>
        <button type="button" onClick={() => { void archiveWorkspacePaths(selected); }}><Icon name="folder" size={13} />归档</button>
        <button type="button" onClick={() => openTagOperation({ scope: { kind: 'files', paths: selectedFiles(selected) }, title: '修改所选文件的标签' })}><Icon name="hash" size={13} />标签</button>
        <button type="button" className="mod-warning" onClick={() => { void deleteSelected(selected); }}><Icon name="trash" size={13} />删除</button>
      </SelectionBar>}
      <SyncChanges />
      {tree.children.map((c) => (
        <Node key={c.path} node={c} depth={0} />
      ))}
    </div>
  );
}
