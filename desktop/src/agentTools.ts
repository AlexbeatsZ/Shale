import { prepareFolder, saveArtifact, workspacePaths } from './agentWorkspace';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { z } from 'zod/v4';
import { withFileWrite } from '../../server/src/services/textFile';

type Mode = 'vault' | 'machine' | 'ask' | 'full';
interface Context {
  mode: Mode;
  root: string;
  pageId: string;
  signal: AbortSignal;
  approve(description: string): Promise<boolean>;
}

const windows = process.platform === 'win32';
const filePath = z.string().min(1).max(4096).regex(/^[^\0]+$/);
const offset = z.int().nonnegative().optional();
const page = { path: filePath.optional(), offset, limit: z.int().min(1).max(100).optional() };
const body = z.string().max(200000);
const schemas = {
  list_dir: z.strictObject(page),
  search_files: z.strictObject({ ...page, query: z.string().trim().min(1).max(1024) }),
  read_file: z.strictObject({ path: filePath, offset, limit: z.int().min(4).max(16384).optional(),
    encoding: z.enum(['utf8', 'base64']).optional() }),
  save_artifact: z.strictObject({ name: filePath, content: body.optional(), source: filePath.optional() }),
  write_file: z.strictObject({ path: filePath, content: body, overwrite: z.boolean().optional() }),
  edit_file: z.strictObject({ path: filePath, old_text: body.min(1), new_text: body }),
  run_command: z.strictObject({ command: z.string().min(1).max(32768).regex(/^[^\0]+$/), cwd: filePath.optional(),
    timeout_ms: z.int().min(1).max(600000).optional() }),
};
const descriptions: Record<keyof typeof schemas, string> = {
  list_dir: '列出目录，未指定 path 时从当前仓库开始。用 next 作为 offset 翻页。',
  search_files: '在目录中递归搜索文件名和 UTF-8 正文，不区分大小写，返回每个文件的首处命中。超过 4 MiB 的文件只搜索文件名。用 next 作为 offset 翻页。',
  read_file: '读取文件，默认 UTF-8，二进制指定 base64。offset 与 limit 单位为字节，用 next 作为 offset 续读。',
  save_artifact: '保存独立成品到本对话生成文件夹，交给笔记库同步和备份。name 为单个文件名，提供 content 文本或 source 相对工作目录的文件路径，二选一。返回实际路径。同名另存新版本。',
  write_file: '写入 UTF-8 文本，默认新建，替换现有文件须传 overwrite=true。',
  edit_file: '替换 UTF-8 文本中唯一的 old_text，找不到或有多处命中时不写入。',
  run_command: '在本机' + (windows ? ' PowerShell' : ' shell') + '中执行命令，cwd 默认本对话的本机工作目录，默认超时 60 秒。',
};
const tools = (Object.keys(schemas) as (keyof typeof schemas)[]).map(name => {
  const { $schema, ...parameters } = z.toJSONSchema(schemas[name]);
  return { name, description: descriptions[name], parameters };
});
export function toolsFor(mode: Mode) {
  if (mode === 'ask' || mode === 'full') return tools;
  if (mode === 'vault' || mode === 'machine')
    return tools.filter(t => t.name === 'list_dir' || t.name === 'read_file' || t.name === 'search_files');
  return [];
}

function parse<T extends z.ZodType>(schema: T, args: unknown): z.output<T> {
  const parsed = schema.safeParse(args);
  if (!parsed.success) throw Error('工具参数无效，请检查 ' + parsed.error.issues.map(i => i.path.join('.')).join('、'));
  return parsed.data;
}

function resolve(ctx: Context, input = '.') {
  if (/^[~]([/\\]|$)/.test(input)) input = path.join(homedir(), input.slice(1));
  const { work, outputs } = workspacePaths(ctx);
  const alias = /^@(work|outputs)(?:\/|$)/.exec(input);
  const base = alias ? (alias[1] === 'work' ? work : outputs) : ctx.root;
  const file = path.resolve(base, input.slice(alias?.[0].length ?? 0));
  if (alias) {
    const relative = path.relative(base, file);
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
      throw Error('请使用对话目录内的相对路径。');
  }
  if (ctx.mode === 'vault') {
    const relative = path.relative(file === outputs || file.startsWith(outputs + path.sep) ? outputs : ctx.root, file);
    if (path.isAbsolute(relative) || relative.split(path.sep).some(s => s.startsWith('.') || s === 'node_modules') ||
        (windows && /:|[. ](?:\\|$)/.test(relative))) throw Error('超出当前仓库可读范围。');
  }
  return file;
}

async function checked(ctx: Context, file: string) {
  ctx.signal.throwIfAborted();
  if (ctx.mode === 'vault' && path.relative(file, await fs.realpath(file))) throw Error('仓库只读模式不支持链接。');
  return file;
}

async function read(ctx: Context, file: string, start: number, limit: number) {
  if (!(await fs.stat(await checked(ctx, file))).isFile()) throw Error('只能读取普通文件。');
  const flags = constants.O_RDONLY | (windows ? 0 : constants.O_NONBLOCK | (ctx.mode === 'vault' ? constants.O_NOFOLLOW : 0));
  const handle = await fs.open(file, flags);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || (ctx.mode === 'vault' && stat.nlink > 1)) throw Error('无法读取此文件或链接。');
    await checked(ctx, file);
    const buffer = Buffer.alloc(Math.min(limit, Math.max(0, stat.size - start)));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
    return { bytes: buffer.subarray(0, bytesRead), size: stat.size };
  } finally { await handle.close(); }
}

async function readFile(ctx: Context, args: unknown) {
  const { path: name, offset = 0, limit = 8192, encoding = 'utf8' } = parse(schemas.read_file, args);
  const { bytes, size } = await read(ctx, resolve(ctx, name), offset, limit);
  let length = bytes.length;
  if (encoding === 'utf8' && offset + length < size) {
    // Do not split a UTF-8 code point when paging.
    let i = length - 1;
    while (i > 0 && (bytes[i] & 192) === 128) i--;
    const width = bytes[i] >= 240 ? 4 : bytes[i] >= 224 ? 3 : bytes[i] >= 192 ? 2 : 1;
    if (length - i < width) length = i;
  }
  const end = offset + length;
  return { path: name, encoding, size, content: bytes.toString(encoding, 0, length), next: end < size && length ? end : undefined };
}

const fold = (s: string) => s.normalize().toLowerCase();
async function browse(ctx: Context, { path: dir, offset = 0, limit = 40 }: z.infer<typeof schemas.list_dir>, query?: string) {
  const base = resolve(ctx, dir);
  const term = query && fold(query);
  const entries: { path: string; type: string; snippet?: string }[] = [];
  let count = 0, length = 0, skipped = 0;
  async function visit(folder: string): Promise<boolean> {
    const children = await fs.readdir(await checked(ctx, folder), { withFileTypes: true });
    for (const item of children.sort((a, b) => a.name.localeCompare(b.name))) {
      ctx.signal.throwIfAborted();
      if (ctx.mode === 'vault' && (item.name.startsWith('.') || item.name === 'node_modules' || item.isSymbolicLink())) continue;
      const file = path.join(folder, item.name);
      const name = ctx.mode === 'vault' ? path.relative(ctx.root, file).split(path.sep).join('/') : file;
      let snippet: string | undefined;
      if (term) {
        if (item.isDirectory()) {
          try { if (await visit(file)) return true; }
          catch { ctx.signal.throwIfAborted(); skipped++; }
          continue;
        }
        if (!item.isFile()) continue;
        try {
          if ((await fs.stat(await checked(ctx, file))).size <= 4 * 1024 * 1024) {
            const { bytes } = await read(ctx, file, 0, 4 * 1024 * 1024);
            if (!bytes.includes(0)) {
              const text = bytes.toString('utf8'), index = fold(text).indexOf(term);
              if (index >= 0) snippet = text.slice(Math.max(0, index - 80), index + 160);
            }
          } else skipped++;
        } catch { ctx.signal.throwIfAborted(); skipped++; }
        if (!snippet && !fold(item.name).includes(term)) continue;
      }
      if (count++ < offset) continue;
      if (entries.length >= limit || length > 12000) return true;
      entries.push({ path: name, type: item.isDirectory() ? 'directory' : item.isFile() ? 'file' : 'other', snippet });
      length += name.length + (snippet?.length ?? 0);
    }
    return false;
  }
  const more = await visit(base).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' && base === workspacePaths(ctx).outputs) return false;
    throw error;
  });
  return { entries, next: more ? offset + entries.length : undefined, skipped };
}

async function authorize(ctx: Context, description: string) {
  if (ctx.mode !== 'full' && (ctx.mode !== 'ask' || !await ctx.approve(description))) throw Error('未获授权，操作未执行。');
  ctx.signal.throwIfAborted();
}

async function write(ctx: Context, action: z.infer<typeof schemas.edit_file> | z.infer<typeof schemas.write_file>) {
  const file = resolve(ctx, action.path);
  const edit = 'old_text' in action;
  const operation = edit ? '替换' : action.overwrite ? '写入或覆盖' : '新建';
  await authorize(ctx, operation + '文件 ' + file + '\n' + (edit ? action.old_text + '\n→\n' + action.new_text : action.content));
  if (action.path.startsWith('@work/')) await prepareFolder(ctx, 'work');
  await withFileWrite(file, async () => {
    ctx.signal.throwIfAborted();
    const stat = await fs.lstat(file).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e;
    });
    if (stat && !stat.isFile()) throw Error('只能写入普通文件。');
    let text: string;
    if (edit) {
      if (!stat || stat.size > 16 * 1024 * 1024) throw Error('文件不存在或超过 16 MiB。');
      const bytes = await fs.readFile(file, { signal: ctx.signal });
      const original = bytes.toString('utf8');
      if (!Buffer.from(original).equals(bytes) || bytes.includes(0)) throw Error('仅支持编辑 UTF-8 文本。');
      const pos = original.indexOf(action.old_text);
      if (pos < 0 || pos !== original.lastIndexOf(action.old_text)) throw Error('原文必须恰好匹配一次。');
      text = original.replace(action.old_text, () => action.new_text);
    } else {
      if (stat && !action.overwrite) throw Error('文件已存在。');
      text = action.content;
    }
    ctx.signal.throwIfAborted();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const temp = file + '.tmp-' + randomUUID();
    try {
      await fs.writeFile(temp, text, { signal: ctx.signal, flag: 'wx', mode: stat ? stat.mode & 0o777 : 0o600 });
      ctx.signal.throwIfAborted();
      if (!stat) await fs.link(temp, file);
      else {
        const current = await fs.lstat(file);
        if (current.ino !== stat.ino || current.ctimeMs !== stat.ctimeMs) throw Error('文件已变化，请重新读取。');
        await fs.rename(temp, file);
      }
    } finally { await fs.rm(temp, { force: true }); }
  });
  return { path: file, written: true };
}

async function run(ctx: Context, args: unknown) {
  const { command, cwd: directory, timeout_ms = 60000 } = parse(schemas.run_command, args);
  const local = !directory || directory === '@work';
  const cwd = local ? workspacePaths(ctx).work : await fs.realpath(resolve(ctx, directory));
  await authorize(ctx, '工作目录 ' + cwd + '\n执行命令\n' + command);
  if (local) await prepareFolder(ctx, 'work');
  ctx.signal.throwIfAborted();
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32');
  const shell = windows ? path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe') : process.env.SHELL || '/bin/sh';
  const argv = windows ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command];
  const env = { ...process.env };
  if (local) Object.assign(env, {
    TMPDIR: cwd, TMP: cwd, TEMP: cwd, SHALE_VAULT: ctx.root,
    UV_PROJECT_ENVIRONMENT: path.join(cwd, '.venv'),
    MPLCONFIGDIR: path.join(cwd, '.cache', 'matplotlib'),
    PYTHONPYCACHEPREFIX: path.join(cwd, '.cache', 'pycache'),
  });
  if (!windows) env.PATH = [env.PATH, path.join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(':');
  return new Promise((resolve, reject) => {
    const child = spawn(shell, argv, { cwd, env, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = Buffer.alloc(16384);
    let total = 0, timedOut = false;
    const collect = (chunk: Buffer) => {
      if (total < output.length) chunk.copy(output, total);
      total += chunk.length;
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const stop = () => {
      if (!child.pid) return;
      if (windows) {
        spawn(path.join(system, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
          { windowsHide: true, stdio: 'ignore' })
          .once('error', () => child.kill())
          .once('exit', code => { if (code) child.kill(); });
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill(); }
      }
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeout_ms);
    ctx.signal.addEventListener('abort', stop, { once: true });
    child.once('error', reject);
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer);
      ctx.signal.removeEventListener('abort', stop);
      if (ctx.signal.aborted) reject(ctx.signal.reason);
      else resolve({ exitCode, signal, timedOut, output: output.toString('utf8', 0, total), truncated: total > output.length });
    });
  });
}

export async function executeTool(name: string, args: unknown, ctx: Context): Promise<unknown> {
  ctx.signal.throwIfAborted();
  if (!toolsFor(ctx.mode).some(t => t.name === name)) throw Error('当前权限不允许使用此工具。');
  switch (name) {
    case 'read_file': return readFile(ctx, args);
    case 'list_dir': return browse(ctx, parse(schemas.list_dir, args));
    case 'search_files': {
      const parsed = parse(schemas.search_files, args);
      return browse(ctx, parsed, parsed.query);
    }
    case 'save_artifact': {
      const artifact = parse(schemas.save_artifact, args);
      await authorize(ctx, '保存并同步成品 ' + artifact.name + '\n' +
        (artifact.source === undefined ? artifact.content : '工作目录文件 ' + artifact.source));
      return saveArtifact(ctx, artifact, ctx.signal);
    }
    case 'write_file': return write(ctx, parse(schemas.write_file, args));
    case 'edit_file': return write(ctx, parse(schemas.edit_file, args));
    case 'run_command': return run(ctx, args);
    default: throw Error('未知工具。');
  }
}
