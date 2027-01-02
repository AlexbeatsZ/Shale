import { constants, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod/v4';
import { prepareFolder, saveArtifact, workspacePaths } from './agentWorkspace';
import { runTerminal, continueTerminal } from './agentTerminal';
import { boardEditSchema, boardEditDescription, editBoard } from './agentBoardEdit';
import { applyPatch, parsePatch } from './agentPatch';
export { closeTerminals } from './agentTerminal';

type Mode = 'vault' | 'machine' | 'ask' | 'full';
export interface Context {
  mode: Mode;
  operationsUrl?: string;
  vaultId?: string;
  check?(): Promise<void>;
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
const wait = { yield_time_ms: z.int().min(0).max(300000).optional(), max_output_tokens: z.int().min(1).max(32768).optional() };
const schemas = {
  list_dir: z.strictObject(page),
  search_files: z.strictObject({ ...page, query: z.string().trim().min(1).max(1024) }),
  read_file: z.strictObject({ path: filePath, offset, limit: z.int().min(4).max(32768).optional(),
    encoding: z.enum(['utf8', 'base64']).optional() }),
  save_artifact: z.strictObject({ name: filePath, content: body.optional(), source: filePath.optional() }),
  edit_board: boardEditSchema,
  apply_patch: z.strictObject({ patch: body.min(1) }),
  exec_command: z.strictObject({ cmd: z.string().min(1).max(32768).regex(/^[^\0]+$/), workdir: filePath.optional(),
    timeout_ms: z.int().min(1).max(86400000).optional(), ...wait }),
  write_stdin: z.strictObject({ session_id: z.int().positive(), chars: body, ...wait }),
};
export function commandPreview(args: unknown) {
  const parsed = schemas.exec_command.safeParse(args);
  if (parsed.success) return { cmd: parsed.data.cmd, workdir: parsed.data.workdir ?? '_work' };
}
const descriptions: Record<keyof typeof schemas, string> = {
  list_dir: '列出目录，未指定 path 时从当前仓库开始。用 next 作为 offset 翻页。',
  search_files: '在目录中递归搜索文件名和 UTF-8 正文，不区分大小写，返回每个文件的首处命中。超过 4 MiB 的文件只搜索文件名。用 next 作为 offset 翻页。',
  read_file: '读取文件，默认 UTF-8，二进制指定 base64。offset 与 limit 单位为字节，用 next 作为 offset 续读。',
  save_artifact: '保存独立成品到本对话生成文件夹，交给笔记库同步和备份。name 为单个文件名，提供 content 文本或 source 相对工作目录的文件路径，二选一。返回实际路径。同名另存新版本。',
  edit_board: boardEditDescription,
  apply_patch: '用 patch 字符串修改一个或多个 UTF-8 文件。首尾行 *** Begin Patch 和 *** End Patch。*** Add File: 路径 后每行以 + 开头。*** Update File: 路径 可紧接 *** Move to: 新路径，@@ 分段，空格保留上下文，- 删除，+ 插入。删除文件用 *** Delete File: 路径。默认相对仓库，支持 _work/文件名。',
  exec_command: '在本机' + (windows ? ' PowerShell' : ' shell') + ' 执行 cmd，默认工作目录为本轮对话的 _work，workdir 为 . 时使用仓库根。yield_time_ms 只控制等待时间，默认 1000。未完成时返回 session_id，可用 write_stdin 继续。timeout_ms 可选，超时终止进程。',
  write_stdin: '向本轮 session_id 写入 chars 并等待新输出。空字符串仅等待，换行提交输入，单个 Ctrl+C (U+0003) 停止，Ctrl+D (U+0004) 关闭输入。',
};
const tools = (Object.keys(schemas) as (keyof typeof schemas)[]).map(name => {
  const { $schema, ...parameters } = z.toJSONSchema(schemas[name]);
  return { name, description: descriptions[name], parameters };
});
export function toolsFor(mode: Mode) {
  if (mode === 'ask') return tools;
  if (mode === 'full') return tools;
  if (mode === 'vault' || mode === 'machine')
    return tools.filter(t => t.name === 'list_dir' || t.name === 'read_file' || t.name === 'search_files');
  return [];
}

function parse<T extends z.ZodType>(schema: T, args: unknown): z.output<T> {
  const parsed = schema.safeParse(args);
  if (!parsed.success) throw Error('工具参数无效，请检查 ' + parsed.error.issues.map(i => i.path.join('.')).join('、'));
  return parsed.data;
}

export function resolve(ctx: Context, input = '.') {
  if (/^file:/i.test(input)) {
    try { input = fileURLToPath(input); }
    catch { throw Error('无法解析本机文件链接。'); }
  }
  if (/^[~]([/\\]|$)/.test(input)) input = path.join(homedir(), input.slice(1));
  const { work, outputs } = workspacePaths(ctx);
  const alias = /^(?:(_work)|@(outputs))(?:\/|$)/.exec(input);
  const base = alias ? (alias[1] ? work : outputs) : ctx.root;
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

export async function read(ctx: Context, file: string, start: number, limit: number) {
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
    case 'edit_board': return editBoard(ctx, parse(schemas.edit_board, args), detail => authorize(ctx, detail));
    case 'apply_patch': {
      const { patch } = parse(schemas.apply_patch, args);
      let work = false;
      const changes = parsePatch(patch, name => {
        if (name.startsWith('_work/')) work = true;
        return resolve(ctx, name);
      });
      await authorize(ctx, '应用补丁，仓库目录 ' + ctx.root + '\n' + patch);
      if (work) await prepareFolder(ctx, 'work');
      return applyPatch(changes, ctx.signal);
    }
    case 'exec_command': {
      const command = parse(schemas.exec_command, args);
      const local = !command.workdir || command.workdir === '_work';
      const cwd = local ? workspacePaths(ctx).work : await fs.realpath(resolve(ctx, command.workdir));
      await authorize(ctx, '工作目录 ' + cwd + '\n执行命令\n' + command.cmd);
      if (local) await prepareFolder(ctx, 'work');
      return runTerminal(ctx, cwd, local, command);
    }
    case 'write_stdin': return continueTerminal(ctx, parse(schemas.write_stdin, args));
    default: throw Error('未知工具。');
  }
}
