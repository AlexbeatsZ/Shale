import { taskTool } from './agentStudyTasks';
import { historyTool, readHistory } from './agentStudyHistory';
import { randomUUID } from 'node:crypto';
import type { AgentActivity, AgentMode, AgentInput, AgentChecklist, AgentQuestion } from './agentTypes';
import { executeVisual, type PdfClient } from './agentVisual';
import { discover, parsePlan, parseQuestions } from './agentInteraction';
import { executeWeb } from './agentWeb';
import { executeTool, closeTerminals, commandPreview } from './agentTools';
import { toolPrompts } from './agentToolPrompts';
import { connectMcpPacks } from './agentMcp';
import { ToolsUnavailable, type FunctionTool, type Functions, type Item, type ToolImageItem } from './agentFunctions';

function compactOutput(raw: string, budget: number) {
  if (raw.length <= budget) return raw;
  if (budget < 32) return '{"truncated":true}';
  let target = Math.max(16, budget - 96);
  let output = '';
  while (true) {
    let head = Math.floor(target / 2);
    let tail = raw.length - (target - head);
    if (/[\uDC00-\uDFFF]/.test(raw[head])) head--;
    if (/[\uDC00-\uDFFF]/.test(raw[tail])) tail++;
    const preview = raw.slice(0, head) + '\n…（中间省略 ' + (tail - head) + ' 字符）…\n' + raw.slice(tail);
    output = JSON.stringify({ truncated: true, originalLength: raw.length, preview });
    if (output.length <= budget || target <= 16) break;
    target = Math.max(16, Math.floor(target * 0.8));
  }
  // Keep the envelope valid JSON so the next request can still reason about
  // the result as structured data. The preview itself deliberately preserves
  // both the beginning and the end where diagnostics and conclusions live.
  return output.length <= budget ? output : '{"truncated":true}';
}

interface Environment {
  pageId: string; mode: AgentMode; root: string; signal: AbortSignal; packs: string; enabled: string[];
  pdf?: PdfClient;
  canSee?: boolean;
  operationsUrl?: string;
  vaultId?: string;
  toolPrompts?: Record<string, string>;
  pinnedBytes?: number;
  priorCallIds?: Iterable<string>;
  historySource?: AgentInput[];
  searchTask?: (input: unknown) => Promise<unknown>;
  priorDiscoveredTools?: FunctionTool[];
  updatePlan(data: AgentChecklist): void;
  ask(questions: AgentQuestion[]): Promise<unknown>;
  approved?: Record<string, string>;
  approve(description: string): Promise<boolean>;
  check(): Promise<void>;
  progress(row: AgentActivity): void;
  toolFinished?(durationMs: number, failed: boolean): void;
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
  if (native && env.searchTask) tools.push(taskTool);
  if (native && env.historySource) tools.push(historyTool);
  const discoveredTools: FunctionTool[] = [];
  if (native && env.priorDiscoveredTools?.length && mcp.tools.length > 0) {
    const availableMcp = new Map(mcp.tools.map(t => [t.name, t]));
    for (const prev of env.priorDiscoveredTools) {
      const live = availableMcp.get(prev.name);
      if (live && !tools.some(t => t.name === live.name)) {
        const entry: FunctionTool = { ...live, type: 'function', strict: false };
        tools.push(entry);
        discoveredTools.push(entry);
      }
    }
  }
  const chatOnly = prompts.note('ChatOnly') + '\n' + prompts.note('Citations');
  const instructions = native ? prompts.instructions(mode, mcp.errors.map(e => e.id)) : chatOnly;
  let enabled = native;
  const imageBytes = (url: string) => Buffer.byteLength(url.slice(url.indexOf(',') + 1), 'base64');
  const history: Item[] = [];
  const pictures: AgentInput[] = [];
  let pictureBytes = 0;
  function syncPictures() {
    pictures.length = 0;
    pictureBytes = 0;
    for (const item of history) {
      if (item.type === 'message' && item.role === 'user') {
        pictures.push({ role: 'user', text: item.content, images: item.images });
        for (const img of item.images) pictureBytes += imageBytes(img);
      }
    }
  }
  function disable(reason: string) {
    enabled = false;
    for (let i = history.length - 1; i >= 0; i--) {
      const entry = history[i];
      if (entry.type === 'message' && entry.role === 'user') history.splice(i, 1);
    }
    syncPictures();
    env.progress({ status: 'notice', text: reason + '，本轮改为直接回答' });
    return true;
  }
  const sources = new Set<string>(), results = new Set<string>();
  const seen = new Set<string>(env.priorCallIds);
  let turnCalls = 0;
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
    const preceding: Item[] = [];
    for (const item of items) {
      if (item.type === 'reasoning' || item.type === 'message') { preceding.push(item); continue; }
      // An output without a corresponding local call cannot be replayed.
      if (item.type !== 'function_call') continue;
      await env.check();
      signal.throwIfAborted();
      if (turnCalls >= 96) return disable('已达到工具调用上限');
      const duplicate = !item.call_id.trim() || seen.has(item.call_id);
      const call_id = duplicate ? 'invalid-' + randomUUID() : item.call_id;
      const known = tools.some(t => t.name === item.name);
      seen.add(call_id);
      turnCalls++;
      const started = performance.now();
      let args;
      try { args = JSON.parse(item.arguments); } catch { /* Report as a tool error below. */ }
      const target = ['read_file', 'view_image', 'view_document', 'edit_board'].includes(item.name) ? args?.path
        : item.name === 'save_artifact' ? args?.name : undefined;
      const file = typeof target === 'string' ? target.split(/[\\/]/).pop()?.slice(0, 120) : undefined;
      const row = { tool: item.name, file, command: item.name === 'exec_command' ? commandPreview(args) : undefined };
      env.progress({ ...row, status: 'running' });
      let result: unknown;
      let toolError: string | undefined;
      const producedImages: ToolImageItem[] = [];
      try {
        if (duplicate) throw Error('重复或缺失的 call_id，请生成新的工具调用标识。');
        if (!known) throw Error('未知工具 ' + item.name.slice(0, 64) + '，请改用当前可用工具。');
        if (!args || typeof args !== 'object' || Array.isArray(args))
          throw Error(prompts.note('InvalidArguments'));
        if (item.name === 'search_study_task' && env.searchTask) {
          result = await env.searchTask(args);
        } else if (item.name === 'read_history' && env.historySource) {
          result = readHistory(env.historySource, args);
        } else if (item.name === 'tool_search') {
          const matches = discover(args, mcp.tools);
          for (const tool of [...matches.tools].sort((a, b) => a.name.localeCompare(b.name))) {
            if (!tools.some(t => t.name === tool.name)) {
              const entry: FunctionTool = { ...tool, type: 'function', strict: false };
              tools.push(entry);
              discoveredTools.push(entry);
            }
          }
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
            for (const [index, image] of visual.images.entries()) {
              const pages = Array.isArray(args.pages) ? [args.pages[index]] : undefined;
              const text = prompts.note('ImageResult') + '\n' + JSON.stringify({ call_id, path: args.path, pages });
              producedImages.push({ type: 'message', role: 'user', content: text, images: [image], call_id });
              pictureBytes += imageBytes(image);
            }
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
      env.toolFinished?.(Math.round(performance.now() - started), failed);
      const raw = JSON.stringify(result) ?? 'null';
      const output = compactOutput(raw, budget);
      const replay = { ...item, call_id,
        name: /^[\w-]{1,64}$/.test(item.name) ? item.name : 'invalid_tool',
        arguments: args && typeof args === 'object' && !Array.isArray(args) ? item.arguments : '{}' };
      // Append tool-produced images right after their function_call_output so
      // earlier tool calls/outputs stay prefix-cached instead of being shifted.
      history.push(...preceding.splice(0), replay, { type: 'function_call_output', call_id, output }, ...producedImages);
      if (producedImages.length) syncPictures();
    }
    // A failed document lookup or a slow renderer must not disable every
    // other tool in the turn. The model receives the concrete error result
    // and can correct the path or use list_dir/search_files next.
    if (turnCalls >= 96) return disable('已达到工具调用上限');
    return items.some(item => item.type === 'function_call');
  }
  async function close() {
    pictures.length = 0;
    await Promise.all([closeTerminals(signal), mcp.close()]);
  }
  function reduceContext() {
    const previous = history.length;
    const initialPictures = pictures.length;
    // Drop only complete groups (including inline images following an output),
    // retaining the newest calls and their results.
    const pairs = history.reduce((sum, item) => sum + Number(item.type === 'function_call_output'), 0);
    let discard = pairs > 1 ? Math.ceil(pairs / 2) : 0;
    while (discard > 0 && history.length) {
      const removed = history.shift();
      if (removed?.type === 'function_call_output') {
        discard--;
        while (history[0]?.type === 'message' && history[0].role === 'user') history.shift();
      }
    }
    let changed = previous !== history.length;
    for (const item of history) {
      if (item.type !== 'function_call_output' || item.output.length <= 1024) continue;
      item.output = compactOutput(item.output, Math.min(8000, Math.max(1024, Math.floor(item.output.length / 2))));
      changed = true;
    }
    if (initialPictures) {
      const imageIndices: number[] = [];
      for (let i = 0; i < history.length; i++) {
        const entry = history[i];
        if (entry.type === 'message' && entry.role === 'user') imageIndices.push(i);
      }
      const keptCalls = new Set(history.flatMap(item => item.type === 'function_call' ? [item.call_id] : []));
      const validIndices = imageIndices.filter(i => {
        const img = history[i] as ToolImageItem;
        return !img.call_id || keptCalls.has(img.call_id);
      });
      const limit = Math.min(2, initialPictures - 1);
      const keepSet = new Set(validIndices.slice(Math.max(0, validIndices.length - limit)));
      for (let i = imageIndices.length - 1; i >= 0; i--) {
        const idx = imageIndices[i];
        if (!keepSet.has(idx)) {
          history.splice(idx, 1);
        }
      }
      syncPictures();
      changed = true;
    }
    return changed;
  }
  function recentResults(budget: number) {
    const results: { tool: string; output: string }[] = [];
    for (let i = history.length - 1; i > 0 && budget >= 128; i--) {
      const item = history[i];
      if (item.type !== 'function_call_output') continue;
      const call = history[i - 1];
      if (call.type !== 'function_call') continue;
      const output = compactOutput(item.output, Math.min(12000, budget));
      results.unshift({ tool: call.name, output });
      budget -= output.length;
    }
    return results;
  }
  const baseTools = tools.slice();
  function restoreSession(priorCallIds?: Iterable<string>, priorDiscovered?: readonly FunctionTool[]) {
    if (priorCallIds) {
      for (const id of priorCallIds) seen.add(id);
    }
    if (native && priorDiscovered?.length && mcp.tools.length > 0) {
      const availableMcp = new Map(mcp.tools.map(t => [t.name, t]));
      for (const prev of priorDiscovered) {
        const live = availableMcp.get(prev.name);
        if (live && !tools.some(t => t.name === live.name)) {
          const entry: FunctionTool = { ...live, type: 'function', strict: false };
          tools.push(entry);
          discoveredTools.push(entry);
        }
      }
    }
  }
  return {
    instructions, chatOnly, priorResults: prompts.priorResults, history, tools, baseTools, discoveredTools,
    restoreSession, pictures,
    get pictureBytes() { return pictureBytes; },
    sources, results, step, close, fallbackChatOnly: disable, reduceContext, recentResults,
  };
}
