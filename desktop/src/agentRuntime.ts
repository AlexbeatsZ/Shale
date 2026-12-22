import type { AgentActivity, AgentMode, AgentInput, AgentChecklist, AgentQuestion } from './agentTypes';
import { executeVisual, type PdfClient } from './agentVisual';
import { discover, parsePlan, parseQuestions } from './agentInteraction';
import { executeWeb } from './agentWeb';
import { executeTool, closeTerminals, commandPreview } from './agentTools';
import { toolPrompts } from './agentToolPrompts';
import { connectMcpPacks } from './agentMcp';
import { ToolsUnavailable, type Functions, type Item } from './agentFunctions';

interface Environment {
  pageId: string; mode: AgentMode; root: string; signal: AbortSignal; packs: string; enabled: string[];
  pdf?: PdfClient;
  canSee?: boolean;
  operationsUrl?: string;
  toolPrompts?: Record<string, string>;
  pinnedBytes?: number;
  updatePlan(data: AgentChecklist): void;
  ask(questions: AgentQuestion[]): Promise<unknown>;
  approved?: Record<string, string>;
  approve(description: string): Promise<boolean>;
  check(): Promise<void>;
  progress(row: AgentActivity): void;
}

export async function openRuntime(env: Environment, native: boolean) {
  const { mode, signal } = env;
  const interactive = mode === 'ask' || mode === 'full';
  const ids = native && interactive && env.enabled.length && (mode === 'full' ||
    await env.approve('启动以下本机 MCP 服务并读取工具列表\n' + env.enabled.join('、'))) ? env.enabled : [];
  signal.throwIfAborted();
  const mcp = await connectMcpPacks(env.packs, ids, signal, env.approved);
  const prompts = toolPrompts(env.toolPrompts);
  const tools = prompts.functions(mode, mcp.tools.length > 0);
  const chatOnly = prompts.note('ChatOnly') + '\n' + prompts.note('Citations');
  const instructions = native ? prompts.instructions(mode, mcp.errors.map(e => e.id)) : chatOnly;
  let enabled = native;
  function disable(reason: string) {
    enabled = false;
    env.progress({ status: 'notice', text: reason + '，本轮改为直接回答' });
    return true;
  }
  const history: Item[] = [];
  const pictures: AgentInput[] = [];
  let pictureBytes = 0;
  const sources = new Set<string>(), results = new Set<string>();
  const seen = new Set<string>();
  async function step(
    infer: (emit: (s: string) => void, functions?: Functions) => Promise<Item[]>,
    delta: (s: string) => void, budget: number,
  ) {
    await env.check();
    signal.throwIfAborted();
    let items: Item[];
    try {
      items = await infer(delta, enabled ? { tools, toolItems: history } : undefined);
    } catch (error) {
      signal.throwIfAborted();
      if (enabled && error instanceof ToolsUnavailable) return disable('服务未能使用原生工具');
      throw error;
    }
    if (!enabled || !items.length) return false;
    // Reject the entire batch before any side effects if it cannot be replayed as valid pairs.
    const ids = new Set(seen);
    for (const item of items) {
      if (item.type === 'reasoning' || item.type === 'message') continue;
      if (item.type !== 'function_call' || !item.call_id.trim() || ids.has(item.call_id) || !tools.some(t => t.name === item.name))
        return disable('已拦截不可用或重复的工具请求');
      ids.add(item.call_id);
    }
    if (ids.size > 96) return disable('已达到工具调用上限');
    const preceding: Item[] = [];
    for (const item of items) {
      if (item.type === 'reasoning' || item.type === 'message') { preceding.push(item); continue; }
      if (item.type !== 'function_call') continue;
      await env.check();
      signal.throwIfAborted();
      seen.add(item.call_id);
      let args;
      try { args = JSON.parse(item.arguments); } catch { /* Report as a tool error below. */ }
      const target = ['read_file', 'view_image', 'view_document'].includes(item.name) ? args?.path
        : item.name === 'save_artifact' ? args?.name : undefined;
      const file = typeof target === 'string' ? target.split(/[\\/]/).pop()?.slice(0, 120) : undefined;
      const row = { tool: item.name, file, command: item.name === 'exec_command' ? commandPreview(args) : undefined };
      env.progress({ ...row, status: 'running' });
      let result: unknown;
      let toolError: string | undefined;
      try {
        if (!args || typeof args !== 'object' || Array.isArray(args))
          throw Error(prompts.note('InvalidArguments'));
        if (item.name === 'tool_search') {
          const matches = discover(args, mcp.tools);
          for (const tool of matches.tools)
            if (!tools.some(t => t.name === tool.name)) tools.push({ ...tool, type: 'function', strict: false });
          result = matches;
        } else if (item.name === 'update_plan') {
          env.updatePlan(parsePlan(args));
          result = { updated: true };
        } else if (item.name === 'request_user_input') {
          result = await env.ask(parseQuestions(args));
        } else if (item.name === 'web_search') {
          if (mode !== 'full' && !await env.approve('访问公开网页\n' + JSON.stringify(args, null, 2))) throw Error('用户拒绝联网。');
          await env.check();
          const page = await executeWeb(args, env);
          if (page.url) sources.add(page.url);
          for (const entry of page.results ?? []) results.add(entry.url);
          result = page;
        } else if (item.name === 'view_image' || item.name === 'view_document') {
          if (env.canSee === false && (item.name === 'view_image' || args.action === 'render'))
            throw Error('当前服务无法接收图片，请使用文字读取。');
          const visual = await executeVisual(item.name, args, env);
          result = JSON.parse(visual.text);
          if (visual.images) {
            const bytes = visual.images.reduce((sum, url) => sum + Buffer.byteLength(url.slice(url.indexOf(',') + 1), 'base64'), 0);
            const text = prompts.note('ImageResult') + '\n' +
              JSON.stringify({ call_id: item.call_id, path: args.path, pages: args.pages });
            pictures.push({ role: 'user', text, images: visual.images });
            pictureBytes += bytes;
          }
        } else if (item.name.startsWith('mcp__')) {
          if (mode !== 'full' && !await env.approve(item.name + '\n' + JSON.stringify(args, null, 2))) throw Error('用户拒绝调用。');
          await env.check();
          result = await mcp.call(item.name, args);
        } else result = await executeTool(item.name, args, env);
      } catch (e) {
        signal.throwIfAborted();
        const code = (e as NodeJS.ErrnoException)?.code;
        toolError = code || (e instanceof Error ? e.message : '调用失败。');
        result = { error: toolError };
      }
      signal.throwIfAborted();
      const failed = !!result && typeof result === 'object' && ('error' in result ||
        ('isError' in result && result.isError === true) || ('exit_code' in result && typeof result.exit_code === 'number' && result.exit_code !== 0));
      env.progress({ ...row, status: failed ? 'failed' : 'done', ...(toolError ? { error: toolError } : {}) });
      const raw = JSON.stringify(result) ?? 'null';
      const output = raw.length <= budget ? raw : raw.slice(0, budget) + '\n' + prompts.note('Truncated');
      history.push(...preceding.splice(0), item, { type: 'function_call_output', call_id: item.call_id, output });
    }
    // A failed document lookup or a slow renderer must not disable every
    // other tool in the turn. The model receives the concrete error result
    // and can correct the path or use list_dir/search_files next.
    if (seen.size >= 96) return disable('已达到工具调用上限');
    return true;
  }
  async function close() {
    pictures.length = 0;
    await Promise.all([closeTerminals(signal), mcp.close()]);
  }
  function fallbackChatOnly(reason: string) {
    enabled = false;
    // A context rejection means the tool envelope or rendered tool material
    // may be the oversized part. Do not replay it into the direct-answer turn.
    history.length = 0;
    pictures.length = 0;
    pictureBytes = 0;
    env.progress({ status: 'notice', text: reason });
  }
  return { instructions, chatOnly, priorResults: prompts.priorResults, history, pictures, get pictureBytes() { return pictureBytes; }, sources, results, step, close, fallbackChatOnly };
}
