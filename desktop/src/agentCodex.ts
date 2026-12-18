import type { TurnMeter } from './agentUsage';
import { ContextExceeded } from './agentResponses';
import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { studyInstructions, type AgentModel, type AgentTurn } from './agentTypes';

// Fixed locations only. Do not use the shell, login environment, a project checkout or the user's normal Codex home.
function executable() {
  const options = process.platform === 'win32'
    ? [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Codex', 'resources', 'codex.exe')]
    : ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
      '/Applications/Codex.app/Contents/Resources/codex', '/opt/homebrew/bin/codex', '/usr/local/bin/codex'];
  const found = options.find(p => path.isAbsolute(p) && existsSync(p));
  if (!found) throw Error('未找到受支持的本机 Codex，请使用 ChatGPT 登录。');
  return found;
}
export async function runCodex(home: string, signal: AbortSignal, turn?: AgentTurn, delta?: (s: string) => void, windowSize?: (n: number) => void, instructions = studyInstructions, meter?: TurnMeter): Promise<AgentModel[]> {
  const cwd = path.join(home, 'study');
  await fs.mkdir(cwd, { recursive: true, mode: 0o700 });
  const settings = ['cli_auth_credentials_store="file"', 'project_doc_max_bytes=0', 'web_search="disabled"',
    'include_environment_context=false', 'skills.include_instructions=false', 'features.skip_host_skill_discovery=true',
    'features.memories=false', 'features.shell_tool=false', 'features.shell_snapshot=false', 'features.goals=false',
    'features.view_image=false', 'features.multi_agent=false', 'features.multi_agent_v2=false', 'features.apps=false',
    'features.plugins=false', 'features.hooks=false', 'features.skill_search=false', 'features.code_mode=false'];
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, CODEX_HOME: home, TMPDIR: cwd, TEMP: cwd, TMP: cwd,
    PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' };
  if (process.platform === 'win32') {
    env.SystemRoot = process.env.SystemRoot; env.PATH = path.join(env.SystemRoot!, 'System32');
    env.APPDATA = env.LOCALAPPDATA = home;
  }
  signal.throwIfAborted();
  const proc = spawn(executable(), ['app-server', '--stdio', ...settings.flatMap(x => ['-c', x])],
    { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: proc.stdout });
  const iterator = lines[Symbol.asyncIterator]();
  const stop = () => { lines.close(); proc.kill(); };
  proc.once('error', stop);
  proc.stdin.on('error', stop);
  signal.addEventListener('abort', stop, { once: true });
  let seq = 0, length = 0;
  const write = (obj: object) => proc.stdin.write(JSON.stringify(obj) + '\n');
  async function next() {
    const line = await iterator.next();
    if (line.done || signal.aborted) throw Error('Codex 运行中断，请检查本机版本和账号。');
    const event = JSON.parse(line.value);
    if (event.method && event.id !== undefined) throw Error('学习对话已阻止额外工具或权限请求。');
    return event;
  }
  async function rpc(method: string, params: object) {
    const id = ++seq;
    write({ id, method, params });
    for (;;) {
      const msg = await next();
      if (msg.id !== id) continue;
      if (msg.error) throw Error('Codex 无法完成 ' + method + '，请检查版本、授权或模型。');
      return msg.result;
    }
  }
  try {
    await rpc('initialize', { clientInfo: { name: 'Shale', title: 'Shale', version: '1' }, capabilities: { experimentalApi: true } });
    write({ method: 'initialized', params: {} });
    const account = await rpc('account/read', { refreshToken: false });
    if (account.account?.type !== 'chatgpt') throw Error('请重新导入有效的 ChatGPT 登录文件。');
    if (!turn) {
      const models = await rpc('model/list', { limit: 100 });
      return models.data.filter((m: { hidden?: boolean }) => !m.hidden).map((m: { model: string; supportedReasoningEfforts?: { reasoningEffort: string }[] }) =>
        ({ id: m.model, efforts: m.supportedReasoningEfforts?.map(e => e.reasoningEffort) ?? [] }));
    }
    const started = await rpc('thread/start', { ephemeral: true, baseInstructions: instructions,
      approvalPolicy: 'never', sandbox: 'read-only', environments: [], model: turn.model });
    const threadId = started.thread.id;
    const items = turn.messages.slice(0, -1).map(({ role, text, images = [] }) =>
      ({ type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text },
        ...images.map(image_url => ({ type: 'input_image', image_url }))] }));
    if (items.length) await rpc('thread/inject_items', { threadId, items });
    const { text, images = [] } = turn.messages.at(-1)!;
    await rpc('turn/start', { threadId, input: [{ type: 'text', text }, ...images.map(url => ({ type: 'image', url }))],
      ...(turn.effort ? { effort: turn.effort } : {}) });
    for (;;) {
      const { method, params } = await next();
      if (params?.threadId !== threadId) continue;
      if (method === 'thread/tokenUsage/updated') {
        windowSize?.(params.tokenUsage?.modelContextWindow);
        const last = params.tokenUsage?.last;
        if (last) meter?.record({ input_tokens: last.inputTokens, output_tokens: last.outputTokens,
          input_tokens_details: { cached_tokens: last.cachedInputTokens } });
      }
      if (method === 'item/agentMessage/delta' && typeof params.delta === 'string') {
        length += params.delta.length;
        if (length > 250000) throw Error('回答过长，已停止。');
        delta?.(params.delta);
      }
      if (method === 'turn/completed') {
        if (params.turn?.error?.codexErrorInfo === 'contextWindowExceeded') throw new ContextExceeded();
        if (params.turn?.status !== 'completed' || !length) throw Error('Codex 未完成回答，请核对授权或额度。');
        return [];
      }
    }
  } finally { signal.removeEventListener('abort', stop); stop(); }
}
