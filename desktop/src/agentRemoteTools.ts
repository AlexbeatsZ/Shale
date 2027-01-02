import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod/v4';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import { accessStore, packsDirectory } from './agentAccess';
import { agentVault } from './agentPrompts';
import { runtimeTemplates } from './agentPromptLibrary';
import { toolPrompts } from './agentToolPrompts';
import { executeTool, closeTerminals } from './agentTools';
import { executeVisual, type PdfClient } from './agentVisual';
import { discover } from './agentInteraction';
import { connectMcpPacks, listMcpPacks } from './agentMcp';
import { connectPlus, plus, external } from './agentPlus';

const toSchema = (schema: z.ZodType) => {
  const { $schema: _ignored, ...parameters } = z.toJSONSchema(schema);
  return parameters;
};

const plusAskSchema = z.strictObject({
  account: z.enum(['codex-plus', 'codex-plus-api']),
  model: z.string().min(1).max(250),
  effort: z.string().max(32).optional(),
  prompt: z.string().min(1).max(100000),
});
const modelTools = [
  { name: 'codex_plus_models', description: '列出本机 codex-plus 订阅和外部 API 可用模型、推理等级及额度快照。', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'codex_plus_ask', description: '仅在用户要求调用其他模型时，将 prompt 发送到指定 codex-plus 模型。会消耗所选服务额度。单轮，不附带文件、工具或历史。', parameters: toSchema(plusAskSchema) },
];

const notePath = z.string().min(1).max(1024);
const point = z.strictObject({ line: z.int().min(1), ch: z.int().min(0) });
const proposalOperation = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('edit'),
    path: notePath,
    base_revision: z.string().min(1),
    edits: z.array(z.strictObject({
      from: point,
      to: point,
      expected_text: z.string().max(1024 * 1024),
      replacement: z.string().max(1024 * 1024),
    })).min(1).max(200),
  }),
  z.strictObject({ kind: z.literal('create'), path: notePath, content: z.string().max(1024 * 1024) }),
  z.strictObject({ kind: z.literal('rename'), path: notePath, to: notePath, base_revision: z.string().min(1) }),
]);

const noteSchemas = {
  get_context: z.strictObject({ nearby_lines: z.int().min(0).max(100).optional() }),
  search_notes: z.strictObject({
    query: z.string().trim().min(1).max(500),
    path: z.string().max(1024).optional(),
    max_results: z.int().min(1).max(100).optional(),
    mode: z.enum(['literal', 'pinyin']).optional(),
  }),
  read_note: z.strictObject({
    path: notePath,
    start_line: z.int().min(1).optional(),
    line_count: z.int().min(1).max(2000).optional(),
  }),
  find_targets: z.strictObject({
    query: z.string().trim().max(500).optional(),
    id: z.string().trim().min(1).max(256).optional(),
    kind: z.enum(['all', 'figure', 'heading', 'equation', 'code', 'callout', 'table', 'html', 'range']).optional(),
    path: z.string().max(1024).optional(),
    limit: z.int().min(1).max(100).optional(),
  }),
  propose_changes: z.strictObject({
    request_id: z.string().min(1).max(128),
    title: z.string().max(200).optional(),
    operations: z.array(proposalOperation).length(1),
  }),
  get_change_status: z.strictObject({ proposal_id: z.string().uuid() }),
};

const noteOperationMap: Record<keyof typeof noteSchemas, string> = {
  get_context: 'shale_get_context',
  search_notes: 'shale_search',
  read_note: 'shale_read_file',
  find_targets: 'shale_find_targets',
  propose_changes: 'shale_propose_changes',
  get_change_status: 'shale_get_change_status',
};

const noteTools = [
  {
    name: 'get_context',
    description: '获取用户在 Shale 中固定到上下文队列（Cmd+Shift+M）的选区或页面路径，以及当前激活笔记、光标附近文本和用户配置的常驻说明笔记（standing_instructions）。收到与当前笔记或“这里/这段”相关的请求时优先调用。未固定的队列条目在成功投递后会出队。',
    parameters: toSchema(noteSchemas.get_context),
  },
  {
    name: 'search_notes',
    description: '使用 Shale 原生全文索引搜索当前仓库内的已保存 Markdown 笔记，支持拼音（mode="pinyin"）、标签和字段检索语法。',
    parameters: toSchema(noteSchemas.search_notes),
  },
  {
    name: 'read_note',
    description: '按 1-based 行号分段读取当前仓库内 Markdown 笔记，优先读取编辑器未保存草稿，并返回全文 revision（供 propose_changes 校验基线）。',
    parameters: toSchema(noteSchemas.read_note),
  },
  {
    name: 'find_targets',
    description: '检索当前仓库全局可引用目标 ID：公式（eq-）、标题（heading-）、图（fig-）、代码（code-）、表格（table-）、html-、range- 及实际 Callout 类型块。传入 id 可精确检查是否已被占用。',
    parameters: toSchema(noteSchemas.find_targets),
  },
  {
    name: 'propose_changes',
    description: '向 Shale 右侧「候选修改」面板提交单篇 Markdown 笔记的编辑、新建或重命名提案，供用户在本地逐块审阅并决定是否接受（不会直接写盘）。需先用 read_note 获取最新 base_revision 与精确行号（1-based）/UTF-16 列号（0-based）。',
    parameters: toSchema(noteSchemas.propose_changes),
  },
  {
    name: 'get_change_status',
    description: '查询已提交候选修改的本地审阅状态（pending/accepted/rejected）、冲突信息和最新 expected revision。请勿循环轮询。',
    parameters: toSchema(noteSchemas.get_change_status),
  },
];

// Remote clients already provide their own chat interaction, planning, and web search.
const omittedForRemote = new Set(['update_plan', 'request_user_input', 'web_search']);
const readOnly = new Set([
  'read_file', 'search_files', 'list_dir', 'view_image', 'view_document', 'tool_search',
  'codex_plus_models', 'get_context', 'search_notes', 'read_note', 'find_targets', 'get_change_status',
]);

type Pack = Awaited<ReturnType<typeof connectMcpPacks>>;
export interface RemoteEnvironment {
  dir: string; dataDir: string; vault: string; server: string; plusFingerprint?: string;
  pdf: PdfClient;
  approve(detail: string, signal: AbortSignal): Promise<boolean>;
  authorized(id: string): boolean;
}

function result(value: unknown, images: string[] = []): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) ?? 'null' }, ...images.map(url => {
    const [header, data] = url.split(',');
    return { type: 'image' as const, mimeType: header.slice(5, -7), data };
  })] };
}

async function callNativeOperation(server: string, name: string, args: unknown, signal: AbortSignal) {
  const response = await fetch(new URL('/api/operations/call', server), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, arguments: args ?? {} }),
    signal,
  });
  const text = await response.text();
  let parsed: unknown;
  try { parsed = text ? JSON.parse(text) : undefined; } catch { /* fall through */ }
  if (!response.ok) {
    const message = parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error?: unknown }).error === 'string'
      ? (parsed as { error: string }).error : text.slice(0, 300) || `HTTP ${response.status}`;
    throw Error(message);
  }
  return parsed;
}

async function fetchStandingNotes(server: string, signal: AbortSignal): Promise<string[]> {
  try {
    const response = await fetch(new URL('/api/operations/instructions', server), { signal });
    if (!response.ok) return [];
    const data = await response.json() as { notes?: { path?: string }[] };
    return (data.notes ?? []).map(n => n.path).filter((p): p is string => typeof p === 'string' && !!p);
  } catch {
    return [];
  }
}

export function remoteTools(env: RemoteEnvironment) {
  const policy = accessStore(path.join(path.dirname(env.dataDir), 'agent'), env.dataDir, () => {});
  const sessions = new Map<string, { controller: AbortController; key: string; last: number; packs: Promise<Pack[]>; active: number }>();
  function drop(id: string) {
    const session = sessions.get(id);
    sessions.delete(id);
    session?.controller.abort();
    if (session) void closeTerminals(session.controller.signal);
  }
  async function state(id: string) {
    if (!env.authorized(id)) throw Error('连接已撤销。');
    const vault = await agentVault(env.dataDir, env.vault);
    const current = await policy.read(env.vault);
    const enabled = current.mode === 'full' || current.mode === 'ask';
    const ext = path.join(env.dir, 'extensions');
    const plusEnabled = enabled && !!env.plusFingerprint &&
      (await listMcpPacks(ext)).some(p => p.id === 'codex_plus' && p.fingerprint === env.plusFingerprint);
    const key = JSON.stringify([vault, current.mode, current.approved, plusEnabled]);
    return { key, vault, current, enabled, plusEnabled, ext };
  }
  const interval = setInterval(() => {
    for (const [id, session] of sessions) {
      if (!session.active && Date.now() - session.last > 1800000) { drop(id); continue; }
      void state(id).then(s => s.key === session.key, () => false).then(valid => {
        if (!valid && sessions.get(id) === session) drop(id);
      });
    }
  }, 2000);
  interval.unref();
  async function open(id: string, label: string) {
    const { vault, current, enabled, key, plusEnabled, ext } = await state(id);
    const { mode, approved } = current;
    if (sessions.get(id)?.key !== key) drop(id);
    let session = sessions.get(id);
    if (!session) {
      const controller = new AbortController();
      const { signal } = controller;
      const packs = async () => {
        const all: Promise<Pack>[] = [];
        if (enabled && (plusEnabled || current.enabled.length)) {
          if (mode === 'ask' && !await env.approve('远程连接 ' + label + ' 请求启动已启用的扩展工具。', signal)) return [];
          if (current.enabled.length) {
            const dir = await packsDirectory(env.dataDir, env.vault);
            if (dir) all.push(connectMcpPacks(dir, current.enabled, signal, approved));
          }
          if (plusEnabled) all.push(connectMcpPacks(ext, ['codex_plus'], signal, { codex_plus: env.plusFingerprint! }));
        }
        return Promise.all(all);
      };
      const packsPromise = packs();
      session = { controller, key, last: Date.now(), packs: packsPromise, active: 0 };
      sessions.set(id, session);
      void packsPromise.catch(() => {
        if (sessions.get(id) === session) drop(id);
      });
    }
    session.last = Date.now();
    const { signal } = session.controller;
    async function check() {
      signal.throwIfAborted();
      if ((await state(id)).key !== key) throw Error('本机权限或仓库已更改。');
      signal.throwIfAborted();
    }
    async function approve(detail: string) {
      await check();
      const yes = mode === 'full' || (mode === 'ask' && await env.approve('远程连接 ' + label + '\n' + detail, signal));
      await check();
      return yes;
    }
    const [packs, standingNotes] = await Promise.all([session.packs, fetchStandingNotes(env.server, signal)]);
    const routes = new Map<string, Pack>();
    const extensions: Pack['tools'] = [];
    for (const pack of packs) for (const tool of pack.tools) {
      if (routes.has(tool.name)) throw Error('扩展工具名称冲突。');
      routes.set(tool.name, pack);
      extensions.push(tool);
    }
    const prompts = toolPrompts(await runtimeTemplates(vault, { role: 'user', text: '' }, ''));
    const baseTools = prompts.functions(mode, !!extensions.length).filter(t => !omittedForRemote.has(t.name));
    const tools = [...noteTools, ...baseTools, ...extensions, ...(plusEnabled ? modelTools : [])];
    const standingLine = standingNotes.length
      ? `\n用户已指定常驻说明笔记：${standingNotes.join('、')}。调用 get_context 获取最新完整说明并遵守。`
      : '';
    const instructions = prompts.instructions(mode, packs.flatMap(p => p.errors.map(e => e.id)), { review: false }) +
      '\n这是 Shale 学习助手 MCP。用户提及当前笔记、选区或“这里/这段”时先调用 get_context；搜索已保存 Markdown 笔记和公式/图表 ID 优先用 search_notes 和 find_targets；需要提交 diff 审阅改笔记时，先用 read_note 读取行号和 revision，再用 propose_changes 提交给用户本地审阅，切勿循环轮询 get_change_status。不要索取任何配对码或本机令牌。' +
      standingLine;
    const catalog: Tool[] = tools.map(({ name, description, parameters }) => {
      const read = readOnly.has(name) || /^mcp__codex_plus__(?:(?:mac|rog|omen)_)?(?:machine_info|workspace_info|list_files|read_file|read_image|search_text|git_status|git_diff|codex_instructions|list_codex_skills|load_codex_skill|read_codex_skill_resource)$/.test(name);
      const isNoteTool = name in noteOperationMap;
      const dangerous = /(?:edit_board|apply_patch|exec_command|write_stdin|run_command)$/.test(name) || (!read && routes.has(name));
      return {
        name,
        description,
        inputSchema: parameters as Tool['inputSchema'],
        annotations: {
          readOnlyHint: read,
          destructiveHint: dangerous,
          ...(name === 'get_context' ? { idempotentHint: false } : {}),
          openWorldHint: !isNoteTool && name !== 'tool_search' && name !== 'edit_board',
        },
        _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['shale'] }] },
      };
    });
    const ctx = {
      root: vault.root,
      vaultId: env.vault, check,
      pageId: id,
      mode,
      approve,
      signal,
      pdf: env.pdf,
      operationsUrl: new URL('/api/operations/call', env.server).href,
    };
    async function call(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
      await check();
      if (!catalog.some(t => t.name === name)) throw Error('工具不存在或当前权限不足。');
      if (name in noteOperationMap) {
        const keyName = name as keyof typeof noteSchemas;
        const parsed = noteSchemas[keyName].parse(args);
        return result(await callNativeOperation(env.server, noteOperationMap[keyName], parsed, signal));
      }
      const pack = routes.get(name);
      if (pack || name.startsWith('codex_plus_')) {
        if (!await approve(name + '\n' + JSON.stringify(args))) throw Error('未授权操作。');
        if (pack) return await pack.call(name, args) as CallToolResult;
        const service = await connectPlus(fetch, signal);
        if (name === 'codex_plus_models') {
          const models = (account: string) => service.models(account).map(({ id, label, efforts, contextWindow }) => ({ id, label, efforts, contextWindow }));
          const quotas = z.array(z.object({
            label: z.string(),
            updatedAt: z.number().optional(),
            windows: z.array(z.object({ name: z.string(), remaining: z.number(), resetsAt: z.number().optional() })),
          })).safeParse(service.quotas);
          return result({ [plus.id]: models(plus.id), [external.id]: models(external.id), quotas: quotas.success ? quotas.data : [] });
        }
        const { prompt, account, model, effort = '' } = plusAskSchema.parse(args);
        let answer = '';
        await service.send({ id: randomUUID(), model, account, effort, messages: [{ role: 'user', text: prompt }] },
          id, text => { answer += text; });
        return result({ answer });
      }
      if (name === 'tool_search') return result(discover(args, extensions));
      if (name === 'view_image' || name === 'view_document') {
        const out = await executeVisual(name, args, ctx);
        return result(JSON.parse(out.text), out.images);
      }
      return result(await executeTool(name, args, ctx));
    }
    await check();
    const owner = session;
    return {
      catalog,
      instructions,
      async call(name: string, args: Record<string, unknown>) {
        if (owner.active >= 8) throw Error('并发调用过多。');
        owner.active++;
        try {
          const out = await call(name, args);
          await check();
          return out;
        } finally { owner.active--; owner.last = Date.now(); }
      },
    };
  }
  return { open, drop, close() { clearInterval(interval); for (const id of sessions.keys()) drop(id); } };
}
