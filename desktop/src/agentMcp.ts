import { createHash } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

interface Pack { id: string; label: string; error?: string; fingerprint?: string }
interface Descriptor { name: string; description: string; parameters: Record<string, unknown> }
const validId = (id: string) => typeof id === 'string' && id !== 'NONE' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_-]{0,63}$/u.test(id);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const string = (v: unknown): v is string => typeof v === 'string' && !v.includes('\0');

// Bind local approval to the exact file and directory, including the configured
// learning folder. Only the parsed bytes from this same read can launch a process.
async function manifest(root: string, id: string) {
  if (!validId(id) || !path.isAbsolute(root)) throw Error();
  const dir = path.join(root, id);
  const file = path.join(dir, 'tool.json');
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size > 65536) throw Error();
  const real = await fs.realpath(file);
  const target = await fs.stat(real);
  if (!target.isFile() || target.nlink !== 1 || target.size > 65536) throw Error();
  const handle = await fs.open(real, constants.O_RDONLY | (process.platform === 'win32' ? 0 : constants.O_NOFOLLOW | constants.O_NONBLOCK));
  let bytes: Buffer;
  try {
    const opened = await handle.stat();
    if (opened.dev !== target.dev || opened.ino !== target.ino || opened.size > 65536) throw Error();
    bytes = await handle.readFile();
  } finally { await handle.close(); }
  if (bytes.length > 65536) throw Error();
  // Approval follows the parsed launch configuration. Formatting and JSON key
  // order changes do not require re-enabling an unchanged tool.
  const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!object(value)) throw Error();
  const { command, args = [], env = {}, label = id, cwd = '.' } = value;
  if (!string(command) || !command.trim() || !Array.isArray(args) || !args.every(string) ||
      !object(env) || !Object.entries(env).every(([k, v]) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(k) && string(v)) ||
      !string(cwd) || !string(label) || !label.trim() || label.length > 128) throw Error();
  const fingerprint = createHash('sha256').update(JSON.stringify({ command, args, env, label, cwd: path.resolve(dir, cwd) })).digest('base64url');
  return { fingerprint, label, command, args, env: env as Record<string, string>, cwd: path.resolve(dir, cwd) };
}

export async function listMcpPacks(root: string): Promise<Pack[]> {
  const stat = await fs.lstat(root).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw Error('无法读取工具目录。');
  });
  if (!stat) return [];
  if (!(await fs.stat(await fs.realpath(root))).isDirectory()) throw Error('工具目录必须指向目录。');
  const entries = await fs.readdir(root, { withFileTypes: true });
  const packs: Pack[] = [];
  for (const item of entries) {
    const id = item.name;
    if (!item.isDirectory() || !validId(id)) continue;
    try {
      const { label, fingerprint } = await manifest(root, id);
      packs.push({ id, label, fingerprint });
    } catch (e) {
      // A prompt-only skill has no MCP manifest.
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        packs.push({ id, label: id, error: '请检查 tool.json 的格式、大小和文件路径。' });
    }
  }
  return packs.sort((a, b) => a.id.localeCompare(b.id));
}

// The SDK also closes asynchronously when initialization fails. Join that same close before returning.
class PackTransport extends StdioClientTransport {
  private closing?: Promise<void>;
  override close() { return this.closing ??= super.close(); }
}

export async function connectMcpPacks(root: string, ids: string[], signal: AbortSignal, approved?: Record<string, string>) {
  signal.throwIfAborted();
  const active = new Set<PackTransport>();
  const errors: { id: string; error: string }[] = [];
  const tools: Descriptor[] = [];
  const routes = new Map<string, { client: Client; name: string }>();
  let closing: Promise<void> | undefined;
  const close = () => {
    signal.removeEventListener('abort', close);
    return closing ??= Promise.allSettled([...active].map(t => t.close())).then(() => { routes.clear(); });
  };
  signal.addEventListener('abort', close, { once: true });

  async function open(id: string) {
    let transport: PackTransport | undefined;
    let stderr = '';
    try {
      const { command, args, cwd, env, fingerprint } = await manifest(root, id);
      if (approved?.[id] !== fingerprint) throw Error();
      signal.throwIfAborted();
      const client = new Client({ name: 'shale', version: '1' });
      transport = new PackTransport({ command, args, cwd, env, stderr: 'pipe', maxBufferSize: 4 * 1024 * 1024 });
      active.add(transport);
      transport.stderr?.on('data', (chunk: Buffer) => { if (stderr.length < 4000) stderr += chunk.toString('utf8'); });
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
      await client.connect(transport, { signal: deadline });
      const entries: Tool[] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      do {
        deadline.throwIfAborted();
        const page = await client.listTools({ cursor }, { signal: deadline });
        entries.push(...page.tools);
        cursor = page.nextCursor;
        if (cursor && cursors.has(cursor)) throw Error();
        if (cursor) cursors.add(cursor);
      } while (cursor);
      return { id, client, entries };
    } catch (error) {
      if (transport) {
        await transport.close();
        active.delete(transport);
      }
      const detail = error instanceof Error ? error.message : String(error);
      return { id, error: '工具服务启动或读取失败：' + (detail || stderr).slice(0, 240) };
    }
  }

  const packs = await Promise.all([...new Set(ids)].sort((a, b) => a.localeCompare(b)).map(open));
  if (signal.aborted) { await close(); signal.throwIfAborted(); }
  for (const pack of packs) {
    if (!pack.client) {
      errors.push({ id: pack.id, error: pack.error });
      continue;
    }
    const sortedEntries = [...pack.entries].sort((a, b) => a.name.localeCompare(b.name));
    for (const tool of sortedEntries) {
      const base = ('mcp__' + pack.id + '__' + tool.name).replace(/[^A-Za-z0-9_-]/g, '_');
      let name = base.slice(0, 64);
      for (let n = 2; routes.has(name); n++) {
        const suffix = '_' + n;
        name = base.slice(0, 64 - suffix.length) + suffix;
      }
      routes.set(name, { client: pack.client, name: tool.name });
      tools.push({ name, description: tool.description || tool.name, parameters: tool.inputSchema });
    }
  }
  return {
    tools, errors, close,
    async call(name: string, args: unknown): Promise<unknown> {
      signal.throwIfAborted();
      const route = routes.get(name);
      if (closing || !route || !object(args)) throw Error('工具不可用或参数无效。');
      try {
        const result = await route.client.callTool({ name: route.name, arguments: args }, undefined,
          { signal, timeout: 120000 });
        return { content: result.content, structuredContent: result.structuredContent, isError: result.isError };
      } catch {
        signal.throwIfAborted();
        throw Error('工具调用失败或超时。');
      }
    },
  };
}
