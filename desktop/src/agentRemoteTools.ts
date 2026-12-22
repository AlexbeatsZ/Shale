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
import { executeWeb } from './agentWeb';
import { discover, parsePlan, parseQuestions } from './agentInteraction';
import { connectMcpPacks, listMcpPacks } from './agentMcp';
import { connectPlus, plus, external } from './agentPlus';

const request = z.strictObject({ account: z.enum(['codex-plus', 'codex-plus-api']), model: z.string().min(1).max(250),
  effort: z.string().max(32).optional(), prompt: z.string().min(1).max(100000) });
const { $schema, ...parameters } = z.toJSONSchema(request);
const modelTools = [
  { name: 'codex_plus_models', description: '列出本机 codex-plus 订阅和外部 API 可用模型、推理等级及额度快照。', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'codex_plus_ask', description: '仅在用户要求调用其他模型时，将 prompt 发送到指定 codex-plus 模型。会消耗所选服务额度。单轮，不附带文件、工具或历史。', parameters },
];
const readOnly = new Set(['read_file', 'search_files', 'list_dir', 'view_image', 'view_document', 'tool_search', 'codex_plus_models']);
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
      session = { controller, key, last: Date.now(), packs: packs(), active: 0 };
      sessions.set(id, session);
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
    const packs = await session.packs;
    const routes = new Map<string, Pack>();
    const extensions: Pack['tools'] = [];
    for (const pack of packs) for (const tool of pack.tools) {
      if (routes.has(tool.name)) throw Error('扩展工具名称冲突。');
      routes.set(tool.name, pack);
      extensions.push(tool);
    }
    const prompts = toolPrompts(await runtimeTemplates(vault, { role: 'user', text: '' }, ''));
    const tools = [...prompts.functions(mode, !!extensions.length), ...extensions,
      ...(plusEnabled ? modelTools : [])];
    const instructions = prompts.instructions(mode, packs.flatMap(p => p.errors.map(e => e.id))) +
      '\n这是远程连接。请将计划和问题直接展示在当前聊天中，等待用户在聊天中回答。不要索取任何配对码。';
    const catalog: Tool[] = tools.map(({ name, description, parameters }) => {
      const read = readOnly.has(name) || /^mcp__codex_plus__(?:(?:mac|rog|omen)_)?(?:machine_info|workspace_info|list_files|read_file|read_image|search_text|git_status|git_diff|codex_instructions|list_codex_skills|load_codex_skill|read_codex_skill_resource)$/.test(name);
      const interactive = name === 'update_plan' || name === 'request_user_input';
      const dangerous = /(?:apply_patch|exec_command|write_stdin|run_command)$/.test(name) || (!read && routes.has(name));
      return { name, description, inputSchema: parameters as Tool['inputSchema'],
        annotations: { readOnlyHint: read, destructiveHint: dangerous, openWorldHint: !interactive && name !== 'tool_search' },
        _meta: { securitySchemes: [{ type: 'oauth2', scopes: ['shale'] }] } };
    });
    const ctx = { root: vault.root, pageId: id, mode, approve, signal, pdf: env.pdf,
      operationsUrl: new URL('/api/operations/call', env.server).href };
    async function call(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
      await check();
      if (!catalog.some(t => t.name === name)) throw Error('工具不存在或当前权限不足。');
      const pack = routes.get(name);
      if (pack || name === 'web_search' || name.startsWith('codex_plus_')) {
        if (!await approve(name + '\n' + JSON.stringify(args))) throw Error('未授权操作。');
        if (pack) return await pack.call(name, args) as CallToolResult;
        if (name === 'web_search') return result(await executeWeb(args, ctx));
        const service = await connectPlus(fetch, signal);
        if (name === 'codex_plus_models') {
          const models = (account: string) => service.models(account).map(({ id, label, efforts, contextWindow }) => ({ id, label, efforts, contextWindow }));
          const quotas = z.array(z.object({ label: z.string(), updatedAt: z.number().optional(),
            windows: z.array(z.object({ name: z.string(), remaining: z.number(), resetsAt: z.number().optional() })) })).safeParse(service.quotas);
          return result({ [plus.id]: models(plus.id), [external.id]: models(external.id), quotas: quotas.success ? quotas.data : [] });
        }
        const { prompt, account, model, effort = '' } = request.parse(args);
        let answer = '';
        await service.send({ id: randomUUID(), model, account, effort, messages: [{ role: 'user', text: prompt }] },
          id, text => { answer += text; });
        return result({ answer });
      }
      if (name === 'tool_search') return result(discover(args, extensions));
      if (name === 'update_plan') return result({ plan: parsePlan(args), display: '在当前聊天中展示进度。' });
      if (name === 'request_user_input') return result({ questions: parseQuestions(args), display: '请在当前聊天中提问，等待用户回复。' });
      if (name === 'view_image' || name === 'view_document') {
        const out = await executeVisual(name, args, ctx);
        return result(JSON.parse(out.text), out.images);
      }
      return result(await executeTool(name, args, ctx));
    }
    await check();
    const owner = session;
    return { catalog, instructions, async call(name: string, args: Record<string, unknown>) {
      if (owner.active >= 8) throw Error('并发调用过多。');
      owner.active++;
      try {
        const out = await call(name, args);
        await check();
        return out;
      } finally { owner.active--; owner.last = Date.now(); }
    } };
  }
  return { open, drop, close() { clearInterval(interval); for (const id of sessions.keys()) drop(id); } };
}
