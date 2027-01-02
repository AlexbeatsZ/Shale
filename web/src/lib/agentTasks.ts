import { agentPage, changesBetween, parentFolder, setAgentTasks, taskFolder, taskFolders, taskName, withTaskPages,
  type DocumentSession } from '@shale/markdown-core';
import { api, vaultRequestIdentity, type TreeNode } from './api';
import { documents } from './documents';
import { findNode } from './tree';

export function taskFiles(tree: TreeNode | null, folder: string) {
  return (findNode(tree, folder)?.children ?? []).filter(node => node.type === 'file' && taskName(node.path))
    .sort((a, b) => Number(!!taskName(b.path)?.[1]) - Number(!!taskName(a.path)?.[1]) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }))
    .map(file => file.path);
}

export async function availableTasks(tree: TreeNode | null, page: string, local = false) {
  const nearest = taskFolders(page, '')[0];
  if (local && !findNode(tree, nearest)) return [];
  const root: string = (await api.getSettings()).vault.agentFolder ?? '';
  const folders = taskFolders(page, root);
  return (local ? folders.slice(0, 1) : folders).flatMap(dir => taskFiles(tree, dir));
}

// Only called while constructing a new document, never when opening or sending.
export async function initialTasks(tree: TreeNode | null, page: string) {
  const pinned = (await availableTasks(tree, page, true)).find(file => taskName(file)?.[1]);
  return pinned ? [pinned] : [];
}

export function normalizeTaskName(path: string) {
  const parent = parentFolder(path);
  if (!taskFolder(parent) || !/\.md$/i.test(path)) return path;
  const title = path.slice(parent.length + 1, -3).trim();
  const name = title.replace(/^_/, '').replace(/^Task\s+/i, '').trim();
  if (!name || /[\[\]#|]/.test(name)) throw Error('请输入有效的任务名称。');
  return parent + '/' + (title.startsWith('_') ? '_' : '') + 'Task ' + name + '.md';
}

export async function taskContext(page: string, tasks: string[]) {
  if (!tasks.length) return [];
  const root: string = (await api.getSettings()).vault.agentFolder ?? '';
  const allowed = taskFolders(page, root);
  const entries = [];
  for (const path of tasks) {
    if (!taskName(path) || !allowed.includes(parentFolder(path))) throw Error('任务已超出当前目录范围，请先退出该任务：' + path);
    const { session, release } = await documents.acquire(path);
    try {
      if (session.id !== path || session.snapshot.conflict || session.snapshot.locked) throw Error('请先处理任务文件的变更：' + path);
      entries.push({ path, label: path.split('/').at(-1)!, text: session.snapshot.text });
    } finally { release(); }
  }
  return entries;
}

type Move = { from: string; to?: string };
function moved(file: string, moves: Move[]) {
  const change = moves.find(m => file === m.from || file.startsWith(m.from + '/'));
  return change ? change.to && change.to + file.slice(change.from.length) : file;
}

let updates = Promise.resolve();
function serialized<T>(action: () => Promise<T>) {
  const result = updates.then(action);
  updates = result.then(() => {}, () => {});
  return result;
}

async function changeHeader(doc: DocumentSession, tasks: string[], keep: boolean) {
  const { version, dirty, locked, conflict } = doc.snapshot;
  if (locked || conflict) throw Error('请先处理对话文件的变更：' + doc.id);
  const temporary = documents.isTemporary(doc.id);
  doc.edit(version, setAgentTasks(doc.analysis, tasks), 'agent-settings');
  if (temporary && !keep && !dirty) doc.rebase(doc.snapshot.raw, undefined);
  else await doc.save();
}

// Membership lives only in the page. The materialized list can be rebuilt from
// the catalog after a move or a retry, without reading conversation bodies.
async function reconcile(files: string[], moves: Move[] = []) {
  const vault = await vaultRequestIdentity();
  const rows = await api.agentTaskLinks(vault);
  const affected = new Set(files);
  if (moves.length) {
    const taskMoves = moves.filter(m => taskName(m.from) || !/\.(?:md|markdown)$/i.test(m.from));
    for (const snap of documents.snapshots()) {
      if (!documents.isTemporary(snap.id)) continue;
      const session = documents.get(snap.id)!;
      const tasks = agentPage(session.analysis)?.tasks;
      if (tasks) rows.push({ page: snap.id, tasks });
    }
    for (const row of rows) {
      const next = row.tasks.map(file => moved(file, taskMoves)).filter((file): file is string => !!file && !!taskName(file));
      if (next.some((file, i) => file !== row.tasks[i]) || next.length !== row.tasks.length) {
        const { session, release } = await documents.acquire(row.page);
        try {
          const current = agentPage(session.analysis)?.tasks ?? [];
          if (JSON.stringify(current) !== JSON.stringify(row.tasks)) throw Error('任务关联已改变，请检查 ' + row.page);
          await changeHeader(session, next, false);
          row.tasks = next;
        } finally { release(); }
        next.forEach(file => affected.add(file));
      }
      if (moves.some(m => m.to && (row.page === m.to || row.page.startsWith(m.to + '/'))))
        row.tasks.forEach(file => affected.add(file));
    }
  }
  for (const path of affected) {
    const members = rows.filter(row => row.tasks.includes(path) && !documents.isTemporary(row.page)).map(row => row.page);
    const { session, release } = await documents.acquire(path);
    try {
      const { text, version, conflict, locked, dirty } = session.snapshot;
      if (conflict || locked || session.id !== path) throw Error('请先处理任务文件的变更：' + path);
      const next = withTaskPages(text, members);
      if (text === next) continue;
      session.edit(version, changesBetween(text, next), 'task-links');
      if (!dirty) await session.save();
    } finally { release(); }
  }
}

export function refreshTaskPages(tasks: string[], moves: Move[] = []) {
  return serialized(() => reconcile(tasks, moves));
}

export function toggleTask(doc: DocumentSession, file: string, join: boolean) {
  const original = doc.id;
  return serialized(async () => {
    if (doc.id !== original || doc !== documents.get(original)) throw Error('对话已切换。');
    const version = doc.snapshot.version;
    const tasks = agentPage(doc.analysis)?.tasks ?? [];
    if (tasks.includes(file) === join) return;
    if (join) await taskContext(original, [file]);
    if (doc.id !== original || doc !== documents.get(original)) throw Error('对话已切换。');
    if (version !== doc.snapshot.version) throw Error('对话已更新，请重新选择任务。');
    await changeHeader(doc, join ? [...tasks, file] : tasks.filter(item => item !== file), join);
    if (!documents.isTemporary(original)) {
      try { await reconcile([file]); }
      catch (error) { if (join || (error as { status?: number }).status !== 404) throw error; }
    }
  });
}
