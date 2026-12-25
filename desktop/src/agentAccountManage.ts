import { z } from 'zod/v4';
import type { Transport } from './agentResponses';

const recordId = z.string().regex(/^[0-9a-f]{64}$/);
const uuid = z.string().uuid();

export const accountManageRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('activity') }),
  z.strictObject({ action: z.literal('usage'), recordId }),
  z.strictObject({ action: z.literal('astraCheck'), recordId, batch: z.boolean().optional() }),
  z.strictObject({ action: z.literal('rename'), recordId, alias: z.string().max(80).nullable().optional() }),
  z.strictObject({ action: z.literal('delete'), recordId }),
  z.strictObject({ action: z.literal('import'), authContents: z.string().min(1).max(384 * 1024) }),
  z.strictObject({ action: z.literal('resetCredits'), recordId }),
  z.strictObject({ action: z.literal('consumeResetCredit'), recordId, creditId: z.string().min(1).max(200).optional(), redeemRequestId: uuid }),
  z.strictObject({
    action: z.literal('setResetCreditRule'),
    recordId,
    creditId: z.string().min(1).max(200),
    expiresAt: z.union([z.string(), z.number()]).nullable().optional(),
    onShortExhausted: z.boolean(),
    onLongExhausted: z.boolean(),
  }),
  z.strictObject({ action: z.literal('saveSubscription'), config: z.record(z.string(), z.unknown()) }),
  z.strictObject({ action: z.literal('discoverSubscription'), config: z.record(z.string(), z.unknown()) }),
]);

export type AccountManageRequest = z.infer<typeof accountManageRequest>;

export interface PoolTimeRange {
  startMinutes: number;
  endMinutes: number;
}

export interface PoolFallback {
  kind: 'leave' | 'position' | 'group' | 'auto' | 'priority';
  index?: number;
  groupId?: string;
}

export interface AccountTemporaryRule {
  shortTermPercent?: number | null;
  shortRemainingPercent?: number | null;
  longTermPercent?: number | null;
  weeklyRemainingPercent?: number | null;
  durationMinutes?: number | null;
  untilReset?: 'short' | 'long' | null;
  timeRanges?: PoolTimeRange[];
  autoJoin?: boolean;
  fallback?: PoolFallback;
}

export interface AccountReserveRule {
  shortTermPercent?: number | null;
  longTermPercent?: number | null;
}

export type PoolSlot =
  | { kind: 'account'; recordId: string }
  | { kind: 'group'; id: string; name: string; members: string[] };

export interface PoolModelConfig {
  modelId: string;
  displayName?: string;
  visible: boolean;
}

export interface PoolConfig {
  enabled: boolean;
  autoActivate: boolean;
  forcePriority: boolean;
  proxyUrl: string;
  accountOrder: string[];
  accountPriority: string[];
  poolSlots: PoolSlot[];
  accountPriorityExit: Record<string, AccountTemporaryRule>;
  accountTemporary: Record<string, AccountTemporaryRule>;
  accountReserves: Record<string, AccountReserveRule>;
  modelAccounts: Record<string, string[]>;
  models: PoolModelConfig[];
}

export interface ManagedAccount {
  recordId: string;
  name?: string | null;
  email?: string | null;
  alias?: string | null;
  plan?: string | null;
  active?: boolean;
  quotaInUse?: boolean;
  activeTasks?: number;
}

export interface ResetCreditRule {
  recordId: string;
  creditId: string;
  expiresAt?: string | number | null;
  onShortExhausted?: boolean;
  onLongExhausted?: boolean;
  lastMessage?: string;
}

export interface ResetCreditItem {
  id?: string;
  title?: string;
  status?: string;
  expires_at?: string | number | null;
  is_supported_by_plan?: boolean;
}

export interface UsageWindowRaw {
  used_percent?: number;
  usedPercent?: number;
  remaining_percent?: number;
  remainingPercent?: number;
  limit_window_seconds?: number;
  limitWindowSeconds?: number;
  reset_at?: number;
  resetAt?: number;
  reset_after_seconds?: number;
  resetAfterSeconds?: number;
}

export interface AccountUsageRaw {
  rate_limit?: {
    allowed?: boolean;
    limit_reached?: boolean;
    primary_window?: UsageWindowRaw;
    secondary_window?: UsageWindowRaw;
    windows?: UsageWindowRaw[];
  };
  rateLimit?: {
    allowed?: boolean;
    limit_reached?: boolean;
    primary_window?: UsageWindowRaw;
    secondary_window?: UsageWindowRaw;
    windows?: UsageWindowRaw[];
  };
  credits?: {
    unlimited?: boolean;
    balance?: number | string;
    has_credits?: boolean;
  };
  rate_limit_reset_credits?: {
    available_count?: number;
    applicable_available_count?: number;
  };
}

export interface PoolSnapshot {
  config?: Partial<PoolConfig>;
  schedulingStates?: { recordId: string; activeSessions?: number }[];
  accountStates?: { recordId: string; model?: string; status?: string; reason?: string; retryAt?: number; blocked?: boolean }[];
  blockedAccounts?: { recordId: string; reason?: string; blocked?: boolean }[];
  quotaStates?: { recordId: string; status?: string; reason?: string }[];
}

export interface AccountManageReply {
  status: string;
  message?: string;
  accounts?: ManagedAccount[];
  account?: ManagedAccount;
  resetCreditRules?: ResetCreditRule[];
  rules?: ResetCreditRule[];
  subscription?: PoolSnapshot;
  config?: Partial<PoolConfig>;
  schedulingStates?: PoolSnapshot['schedulingStates'];
  accountStates?: PoolSnapshot['accountStates'];
  blockedAccounts?: PoolSnapshot['blockedAccounts'];
  quotaStates?: PoolSnapshot['quotaStates'];
  models?: PoolModelConfig[];
  recordId?: string;
  usage?: AccountUsageRaw;
  resetCredits?: { credits?: ResetCreditItem[] };
  outcome?: { code?: string };
  topP?: { status?: string; value?: number; message?: string };
  audio?: { status?: string; http?: number; stream?: boolean; message?: string };
  model?: string;
  recordIds?: string[];
  activeTasks?: Record<string, number>;
}

export async function requestAccountManage(
  fetch: Transport,
  base: string,
  secret: string,
  request: AccountManageRequest,
): Promise<AccountManageReply> {
  const timeout = request.action === 'astraCheck' ? 95000
    : request.action === 'discoverSubscription' ? 45000
    : request.action === 'usage' || request.action === 'resetCredits' || request.action === 'consumeResetCredit' ? 30000
    : 15000;
  const res = await fetch(base + 'accounts', {
    method: 'POST',
    redirect: 'error',
    credentials: 'omit',
    body: JSON.stringify(request),
    headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeout),
  }).catch(() => null);
  if (!res) throw Error('无法连接 codex-plus，请检查其是否正在运行。');
  const data = await res.json().catch(() => null) as AccountManageReply | null;
  if (!res.ok || !data || typeof data !== 'object') {
    throw Error(res.status === 401 ? 'codex-plus 凭证已变化，请刷新账户管理。' : '账户管理请求失败，请检查 codex-plus 版本。');
  }
  if (data.status === 'failed') {
    throw Error(typeof data.message === 'string' && data.message ? data.message : '操作失败');
  }
  return data;
}
