import { requestAccountManage, type AccountManageRequest } from './agentAccountManage';
import { requestModelTest, type TestRequest } from './agentModelTest';
import type { TurnMeter } from './agentUsage';
import type { Functions, InputItem } from './agentFunctions';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { validWindow } from './agentContext';
import { requestAnswer, type Recovery, type RequestDiagnostic, type RouteDiagnostic } from './agentRetry';
import { MINIMAL_RESPONSES_INSTRUCTIONS, type Transport } from './agentResponses';
import { studyInstructions, type AgentAccount, type AgentModel, type AgentTurn } from './agentTypes';

export const plus: AgentAccount = { id: 'codex-plus', kind: 'plus', label: 'codex-plus · 自动', enabled: true };
export const external: AgentAccount = { ...plus, id: 'codex-plus-api', label: 'codex-plus · 外部 API' };
export const shared = (id: string) => id === plus.id || id === external.id;
const folder = process.platform === 'win32' ? 'source/repos' : process.platform === 'darwin' ? 'Developer' : 'Projects';
export const endpointFile = path.join(homedir(), folder, 'codex-plus', '.codex-plus', 'shale-endpoint.json');
const unavailable = '无法连接 codex-plus，请启动支持学习对话的版本后刷新服务。';

interface Route extends AgentModel { subscription: boolean; contextWindow: number; label: string }
// The per-process key is used for deduplication only. It never leaves the main process.
function responseSeat(headers: Headers) {
  const match = /^([a-f0-9]{64})\.([A-Za-z0-9_-]{1,704})$/.exec(headers.get('x-shale-account') ?? '');
  if (!match) return;
  const name = Buffer.from(match[2], 'base64url').toString('utf8').trim();
  if (!name || /[\u0000-\u001f\u007f\ufffd]/.test(name) || Array.from(name).length > 128) return;
  return { key: match[1], name };
}
// Strictly decode only the local broker's anonymous routing metadata.
export function readRouteDiagnostic(value: string | null): RouteDiagnostic | undefined {
  const match = /^([a-f0-9]{32})\.(new|same|changed)\.([01])$/.exec(value ?? '');
  if (!match) return;
  return { sample: match[1], binding: match[2] as RouteDiagnostic['binding'], turnStateSent: match[3] === '1' };
}
export async function connectPlus(fetch: Transport, signal: AbortSignal, file = endpointFile) {
  // The endpoint is private to the desktop host. Never take an origin or credential from Markdown or IPC.
  const stat = await fs.lstat(file).catch(() => null);
  if (!stat?.isFile() || stat.size > 1024 || (process.platform !== 'win32' &&
      (stat.uid !== process.getuid?.() || (stat.mode & 0o077)))) throw Error(unavailable);
  const { port, secret, version } = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => ({}));
  if (version !== 1 || !Number.isInteger(port) || port < 1 || port > 65535 ||
      typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) throw Error(unavailable);
  const base = 'http://127.0.0.1:' + port + '/shale/v1/';
  const nonce = randomUUID();
  const mac = (side: string) => createHmac('sha256', secret).update(side + ':' + nonce).digest('hex');
  // A stale port must not receive the secret, notes or history.
  const res = await fetch(base + 'models', { redirect: 'error', credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    headers: { Authorization: 'Bearer ' + mac('client'), 'x-shale-nonce': nonce } }).catch(() => null);
  const data = res?.ok && await res.json().catch(() => null);
  if (data?.proof !== mac('server') || !Array.isArray(data.models)) throw Error(unavailable);
  const routes: Route[] = data.models.filter((m: Route) => m && typeof m.id === 'string' && m.id.length <= 250 &&
    typeof m.label === 'string' && typeof m.subscription === 'boolean' && validWindow(m.contextWindow) &&
    Array.isArray(m.efforts) && m.efforts.every(s => typeof s === 'string'));
  const models = (id: string) => routes.filter(m => m.subscription === (id === plus.id));
  const seats = new Map<string, string>();
  return {
    async modelTest(request: TestRequest) {
      if (data.modelTest !== true) throw Error('请启动 codex-plus 0.3.55 或更高版本，再刷新测试面板。');
      if (request.action === 'astraCheck' && data.astraCheck !== true) {
        throw Error('请启动支持 Astra 快测的新版 codex-plus，再刷新测试面板。');
      }
      return requestModelTest(fetch, base, secret, request);
    },
    async accountManage(request: AccountManageRequest) {
      if (data.accountManagement !== true) {
        throw Error('请启动支持账户管理的新版 codex-plus 后重试。');
      }
      return requestAccountManage(fetch, base, secret, request);
    },
    get accounts() { return [...seats.values()]; },
    models, quotas: Array.isArray(data.quotas) ? data.quotas : [],
    functionTools: data.functionTools === true,
    imageInput: data.imageInput === true,
    developerInput: data.developerInput === true,
    orderedInput: data.orderedInput === true,
    turnState: data.turnState === true,
    async send(turn: AgentTurn, page: string, delta: (text: string) => void, instructions = studyInstructions, functions?: Functions,
      meter?: TurnMeter, final?: (isFinal: boolean) => void, recovery?: Recovery, diagnose?: (event: RequestDiagnostic) => void,
      onAccounts?: (names: string[]) => void, orderedItems?: InputItem[]) {
      const route = models(turn.account).find(m => m.id === turn.model);
      if (!route || (turn.effort && !route.efforts.includes(turn.effort))) throw Error('模型配置已变化，请刷新服务。');
      const useOrdered = !!orderedItems?.length && data.developerInput === true && data.orderedInput === true;
      let body: string;
      if (useOrdered) {
        const items = data.assistantCommentary === true
          ? orderedItems
          : orderedItems.filter(item => !(item.type === 'message' && 'phase' in item && item.phase === 'commentary'));
        body = JSON.stringify({
          ...(functions && { tools: functions.tools }),
          page: createHash('sha256').update(page).digest('hex'),
          model: turn.model,
          instructions: MINIMAL_RESPONSES_INSTRUCTIONS,
          items,
          ...(data.turnState === true && /^[\da-f-]{36}$/i.test(turn.id) ? { turnId: turn.id } : {}),
          effort: turn.effort,
          ...(route.verbosity ? { verbosity: turn.verbosity || 'high' } : {}),
        });
      } else {
        // Legacy handshake compatibility while an older codex-plus process is still running.
        const legacyImages = (functions?.toolItems ?? [])
          .filter(item => item.type === 'message' && item.role === 'user')
          .map(item => ({ role: 'user' as const, content: item.content, images: item.images }));
        const legacyToolItems = (functions?.toolItems ?? []).filter(item =>
          !(item.type === 'message' && item.role === 'user') &&
          (data.assistantCommentary === true || item.type !== 'message'));
        body = JSON.stringify({
          ...(functions && { tools: functions.tools, toolItems: legacyToolItems }),
          page: createHash('sha256').update(page).digest('hex'), model: turn.model, instructions,
          input: [...turn.messages.map(({role, text, images}) => ({ role, content: text, images })), ...legacyImages], effort: turn.effort,
          ...(route.verbosity ? { verbosity: turn.verbosity || 'high' } : {}),
        });
      }
      let diagnostic: RouteDiagnostic | undefined;
      const post: Transport = async (url, init) => {
        diagnostic = undefined;
        const response = await fetch(url, init);
        if (response.ok) {
          if (route.subscription) diagnostic = readRouteDiagnostic(response.headers.get('x-shale-route'));
          const seat = route.subscription ? responseSeat(response.headers) : { key: route.id, name: route.label };
          if (seat && !seats.has(seat.key)) {
            seats.set(seat.key, seat.name);
            onAccounts?.([...seats.values()]);
          }
        }
        return response;
      };
      return requestAnswer(post, base + 'responses', { method: 'POST', redirect: 'error', credentials: 'omit',
        headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body },
        { signal, plan: true, broker: true, subscription: route.subscription, tools: !!functions, delta, meter, final, recovery,
          diagnose: event => diagnose?.(diagnostic ? { ...event, route: diagnostic } : event) });
    },
  };
}
