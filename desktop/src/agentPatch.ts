import { randomUUID } from 'node:crypto';
import { promises as fs, type Stats } from 'node:fs';
import path from 'node:path';
import { readTextFile, withFileWrite } from '../../server/src/services/textFile';

interface Change {
  action: 'Add' | 'Update' | 'Delete';
  file: string;
  to?: string;
  lines: string[];
}

export function parsePatch(patch: string, resolve: (name: string) => string) {
  const lines = patch.trim().split(/\r?\n/);
  if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch' || !lines.length || patch.includes('\0'))
    throw Error('缺少有效的 *** Begin Patch 与 *** End Patch。');
  const changes: Change[] = [];
  const paths = new Set<string>();
  const target = (name: string) => {
    if (!name.trim()) throw Error('补丁文件名不能为空。');
    const file = resolve(name.trim());
    const key = process.platform === 'linux' ? file : file.toLowerCase();
    if (paths.has(key)) throw Error('补丁路径重复，请合并同一文件的修改。');
    paths.add(key);
    return file;
  };
  for (let i = 0; i < lines.length;) {
    const match = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(lines[i++]);
    if (!match) throw Error('补丁文件头格式错误。');
    const change: Change = { action: match[1] as Change['action'], file: target(match[2]), lines: [] };
    if (change.action === 'Update' && lines[i]?.startsWith('*** Move to: '))
      change.to = target(lines[i++].slice('*** Move to: '.length));
    while (i < lines.length && (!lines[i].startsWith('*** ') || lines[i] === '*** End of File'))
      change.lines.push(lines[i++]);
    if ((change.action === 'Delete' && change.lines.length) ||
        (change.action === 'Add' && change.lines.some(s => !s.startsWith('+'))))
      throw Error('删除文件不需要正文，新建文件的每一行应以 + 开头。');
    changes.push(change);
  }
  return changes;
}

function update(original: string, change: Change) {
  if (change.to && !change.lines.length) return original;
  const eol = original.includes('\r\n') ? '\r\n' : '\n';
  const source = original ? original.split(/\r?\n/) : [];
  const newline = original.endsWith('\n');
  if (newline) source.pop();
  const result: string[] = [];
  const lines = change.lines;
  let cursor = 0;
  if (!lines.length) throw Error('补丁没有修改内容。');
  for (let i = 0; i < lines.length;) {
    const marker = /^@@(?: (.*))?$/.exec(lines[i]);
    if (marker) i++;
    let begin = cursor;
    if (marker?.[1]) {
      const anchor = source.indexOf(marker[1], cursor);
      if (anchor < 0) throw Error('找不到补丁定位行 ' + marker[1]);
      begin = anchor + 1;
    }
    const before: string[] = [], after: string[] = [];
    let eof = false, modified = false;
    while (i < lines.length && !lines[i].startsWith('@@')) {
      const line = lines[i++];
      if (line === '*** End of File') { eof = true; break; }
      if (!/^[ +\-]/.test(line)) throw Error('补丁正文每一行应以空格、+ 或 - 开头。');
      if (!line.startsWith('+')) before.push(line.slice(1));
      if (!line.startsWith('-')) after.push(line.slice(1));
      if (!line.startsWith(' ')) modified = true;
    }
    if (!modified) throw Error('补丁分段没有修改内容。');
    // Exact, ordered matching only. Ambiguous context must be expanded by the caller.
    let found = -1;
    const end = source.length - before.length;
    for (let at = eof || !before.length ? Math.max(begin, end) : begin; at <= end; at++) {
      if (!before.every((text, j) => source[at + j] === text)) continue;
      if (found >= 0) throw Error('补丁匹配多处，请增加上下文 ' + change.file);
      found = at;
    }
    if (found < 0) throw Error('补丁上下文不匹配 ' + change.file);
    for (; cursor < found; cursor++) result.push(source[cursor]);
    for (const text of after) result.push(text);
    cursor += before.length;
  }
  return result.concat(source.slice(cursor)).join(eol) + (newline && (result.length || cursor < source.length) ? eol : '');
}

interface Mutation {
  file: string;
  before?: Stats;
  text?: string;
  mode?: number;
  staged?: string;
  backup?: string;
}

async function inspect(file: string) {
  return fs.lstat(file).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
    return undefined;
  });
}

async function prepare(changes: Change[], signal: AbortSignal) {
  const writes: Mutation[] = [];
  for (const change of changes) {
    signal.throwIfAborted();
    const { file, action, to } = change;
    const before = await inspect(file);
    if (action === 'Add') {
      if (before) throw Error('文件已存在 ' + file);
      writes.push({ file, text: change.lines.map(s => s.slice(1) + '\n').join('') });
      continue;
    }
    if (!before?.isFile() || before.size > 16 * 1024 * 1024) throw Error('只能修改已有的普通文本文件，最大 16 MiB。');
    const { content } = await readTextFile(file);
    if (action === 'Delete') writes.push({ file, before });
    else {
      const text = update(content, change);
      const mode = before.mode & 0o777;
      if (to) {
        if (await inspect(to)) throw Error('目标文件已存在 ' + to);
        writes.push({ file: to, text, mode }, { file, before });
      } else writes.push({ file, before, text, mode });
    }
  }
  return writes;
}

// Stage every file before publishing, and retain the old inode for guarded rollback.
// Other applications can still observe a partially published batch during a crash.
async function publish(writes: Mutation[], signal: AbortSignal) {
  const applied: Mutation[] = [];
  try {
    for (const w of writes) {
      signal.throwIfAborted();
      if (w.text === undefined) continue;
      await fs.mkdir(path.dirname(w.file), { recursive: true });
      w.staged = w.file + '.tmp-' + randomUUID();
      await fs.writeFile(w.staged, w.text, { flag: 'wx', signal, mode: w.mode ?? 0o600 });
    }
    for (const w of writes) {
      signal.throwIfAborted();
      if (w.before) {
        const now = await fs.lstat(w.file);
        if (now.ino !== w.before.ino || now.dev !== w.before.dev || now.ctimeMs !== w.before.ctimeMs)
          throw Error('文件已变化，请重新读取 ' + w.file);
        const backup = w.file + '.tmp-' + randomUUID();
        await fs.link(w.file, backup);
        w.backup = backup;
        if (w.staged) await fs.rename(w.staged, w.file);
        else await fs.unlink(w.file);
      } else await fs.link(w.staged!, w.file);
      applied.push(w);
    }
  } catch (error) {
    const failed: string[] = [];
    for (const w of applied.reverse()) {
      try {
        if (w.staged && !(await fs.readFile(w.file)).equals(Buffer.from(w.text!))) throw Error();
        if (!w.backup) await fs.unlink(w.file);
        else if (w.staged) await fs.rename(w.backup, w.file);
        else await fs.link(w.backup, w.file);
      } catch {
        failed.push(w.backup ?? w.file);
        w.backup = undefined; // Never remove the only recoverable copy.
      }
    }
    if (failed.length) throw Error('补丁未完整回滚，请检查 ' + failed.join('、'));
    throw error;
  } finally {
    for (const w of writes) {
      if (w.staged) await fs.rm(w.staged, { force: true });
      if (w.backup) await fs.rm(w.backup, { force: true });
    }
  }
}

export async function applyPatch(changes: Change[], signal: AbortSignal) {
  const files = changes.flatMap(c => c.to ? [c.file, c.to] : [c.file]);
  // Use the same lock ordering for every patch to avoid deadlocks between concurrent turns.
  const order = files.map(file => process.platform === 'win32' ? file.toLowerCase() : file).sort();
  async function locked(index: number): Promise<void> {
    signal.throwIfAborted();
    if (index < order.length) return withFileWrite(order[index], () => locked(index + 1));
    await publish(await prepare(changes, signal), signal);
  }
  await locked(0);
  return { files, applied: true };
}
