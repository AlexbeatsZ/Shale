import type {
  AccountReserveRule,
  AccountTemporaryRule,
  AccountUsageRaw,
  ManagedAccount,
  PoolConfig,
  PoolFallback,
  PoolModelConfig,
  PoolSlot,
  PoolSnapshot,
  ResetCreditRule,
  UsageWindowRaw,
} from '../../../desktop/src/agentAccountManage';

export interface UsageEntry {
  status: 'loading' | 'ok' | 'error';
  usage?: AccountUsageRaw;
  message?: string;
  updatedAt?: number;
}

export interface PoolStateItem {
  recordId: string;
  activeSessions?: number;
  model?: string;
  status?: string;
  reason?: string;
  retryAt?: number;
  blocked?: boolean;
  reserve?: boolean;
}

export interface TemporaryGhost {
  recordId: string;
  displayName: string;
  label: string;
}

export interface AstraEntry {
  busy?: boolean;
  text: string;
  warn?: boolean;
  time?: string;
}

const UTC8_OFFSET_MINUTES = 480;
const pad2 = (value: number) => String(value).padStart(2, '0');

export function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function utc8Parts(value: string | number | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const shifted = new Date(date.getTime() + UTC8_OFFSET_MINUTES * 60000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  };
}

export function formatUtc8DateTime(value: string | number | Date): string {
  const parts = utc8Parts(value);
  if (!parts) return '';
  return `${parts.month}月${parts.day}日 ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function formatUtc8Reset(resetSeconds: number | undefined, nowMs = Date.now(), compact = false): string {
  const num = Number(resetSeconds);
  if (!Number.isFinite(num) || num <= 0) return '';
  const resetMs = num * 1000;
  const parts = utc8Parts(resetMs);
  if (!parts) return '';
  if (compact) {
    const nowParts = utc8Parts(nowMs);
    if (nowParts && parts.year === nowParts.year && parts.month === nowParts.month && parts.day === nowParts.day) {
      return `${pad2(parts.hour)}:${pad2(parts.minute)}`;
    }
  }
  return `${parts.month}月${parts.day}日 ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

export function formatForceBeforeExpiry(expiresAt: string | number | null | undefined): string {
  if (!expiresAt) return '';
  const ms = typeof expiresAt === 'number'
    ? (expiresAt > 1e11 ? expiresAt : expiresAt * 1000)
    : Date.parse(String(expiresAt));
  if (!Number.isFinite(ms)) return '';
  return formatUtc8DateTime(new Date(ms - 5 * 60 * 1000));
}

export function minuteToTime(value: number | undefined): string {
  const minutes = Number(value);
  if (!Number.isFinite(minutes) || minutes < 0 || minutes >= 24 * 60) return '';
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

export function accountDisplay(account: ManagedAccount | undefined) {
  const realName = String(account?.name || account?.email || '未命名账户').trim();
  const alias = String(account?.alias || '').trim();
  const displayName = alias || realName;
  const fullName = alias ? `${alias} (${realName})` : realName;
  const secondary = account?.email && account.email !== realName ? account.email : '';
  return { realName, alias, displayName, fullName, secondary };
}

export function usageWindows(usage: AccountUsageRaw | undefined): UsageWindowRaw[] {
  const rate = usage?.rate_limit ?? usage?.rateLimit;
  if (!rate) return [];
  if (Array.isArray(rate.windows) && rate.windows.length) return rate.windows.filter(Boolean);
  return [rate.primary_window, rate.secondary_window].filter((w): w is UsageWindowRaw => !!w);
}

export function remainingPercent(windowValue: UsageWindowRaw | undefined): number | null {
  if (!windowValue) return null;
  const direct = windowValue.remaining_percent ?? windowValue.remainingPercent;
  if (direct != null && Number.isFinite(Number(direct))) {
    return Math.max(0, Math.min(100, Number(direct)));
  }
  const used = windowValue.used_percent ?? windowValue.usedPercent;
  if (used != null && Number.isFinite(Number(used))) {
    return Math.max(0, Math.min(100, 100 - Number(used)));
  }
  return null;
}

export function windowKind(windowValue: UsageWindowRaw | undefined): 'short' | 'long' | null {
  const seconds = Number(windowValue?.limit_window_seconds ?? windowValue?.limitWindowSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return seconds <= 86400 ? 'short' : 'long';
}

export function accountWindowPair(usage: AccountUsageRaw | undefined) {
  const windows = usageWindows(usage);
  const pick = (kind: 'short' | 'long') => {
    const w = windows.find(item => windowKind(item) === kind);
    if (!w) return null;
    const rem = remainingPercent(w);
    const resetAt = Number(w.reset_at ?? w.resetAt);
    return {
      remaining: rem,
      resetAt: Number.isFinite(resetAt) && resetAt > 0 ? resetAt : undefined,
    };
  };
  return { short: pick('short'), long: pick('long') };
}

export function quotaTone(remaining: number | null | undefined): 'ok' | 'warn' | 'low' | 'unknown' {
  if (remaining == null) return 'unknown';
  if (remaining <= 10) return 'low';
  if (remaining <= 30) return 'warn';
  return 'ok';
}

export function creditsText(credits: AccountUsageRaw['credits']): string {
  if (!credits || typeof credits !== 'object') return '';
  if (credits.unlimited === true) return '不限';
  const balance = Number(credits.balance);
  if (!Number.isFinite(balance)) return credits.has_credits ? '有' : '';
  return balance.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

export function resetCount(usage: AccountUsageRaw | undefined): { count: number; applicable: number | null } | null {
  const value = usage?.rate_limit_reset_credits;
  const count = Number(value?.available_count);
  if (!Number.isFinite(count)) return null;
  const applicable = Number(value?.applicable_available_count);
  return { count, applicable: Number.isFinite(applicable) ? applicable : null };
}

export function hasTemporaryCondition(temp: AccountTemporaryRule | undefined | null): boolean {
  return temp?.shortRemainingPercent != null
    || temp?.weeklyRemainingPercent != null
    || temp?.shortTermPercent != null
    || temp?.longTermPercent != null
    || temp?.durationMinutes != null
    || temp?.untilReset === 'short'
    || temp?.untilReset === 'long'
    || (Array.isArray(temp?.timeRanges) && temp.timeRanges.length > 0);
}

export function isPoolTemporary(config: PoolConfig | null | undefined, id: string): boolean {
  return Object.prototype.hasOwnProperty.call(config?.accountTemporary || {}, id);
}

export function syncLegacyFromSlots(config: PoolConfig): void {
  const order: string[] = [];
  const priority: string[] = [];
  const seen = new Set<string>();
  for (const slot of config.poolSlots) {
    if (slot.kind === 'account' && slot.recordId) {
      const id = String(slot.recordId);
      if (!seen.has(id)) {
        seen.add(id);
        order.push(id);
        priority.push(id);
      }
    } else if (slot.kind === 'group') {
      const nextMembers: string[] = [];
      for (const m of slot.members || []) {
        const id = String(m);
        if (!seen.has(id)) {
          seen.add(id);
          nextMembers.push(id);
          order.push(id);
        }
      }
      slot.members = nextMembers;
    }
  }
  config.accountOrder = order;
  config.accountPriority = priority;
}

export function normalizePoolConfig(config: Partial<PoolConfig> | undefined, accounts: ManagedAccount[] = []): PoolConfig {
  const validIds = new Set(accounts.map(a => String(a.recordId)));
  const filterMap = <T,>(map: Record<string, T> | undefined): Record<string, T> =>
    Object.fromEntries(Object.entries(map || {}).filter(([id]) => validIds.has(id)));
  const rawOrder = Array.isArray(config?.accountOrder)
    ? [...new Set(config.accountOrder.map(String).filter(id => validIds.has(id)))]
    : [];
  const rawPriority = Array.isArray(config?.accountPriority)
    ? config.accountPriority.map(String).filter(id => rawOrder.includes(id))
    : [];
  const slots: PoolSlot[] = [];
  const seenAccounts = new Set<string>();
  const seenGroups = new Set<string>();
  if (Array.isArray(config?.poolSlots) && config.poolSlots.length > 0) {
    for (const raw of config.poolSlots) {
      if (raw?.kind === 'account') {
        const id = String(raw.recordId || '');
        if (validIds.has(id) && !seenAccounts.has(id)) {
          seenAccounts.add(id);
          slots.push({ kind: 'account', recordId: id });
        }
      } else if (raw?.kind === 'group') {
        const gid = String(raw.id || '').trim();
        const name = String(raw.name || '').trim() || '自动分配组';
        if (!gid || seenGroups.has(gid)) continue;
        seenGroups.add(gid);
        const members: string[] = [];
        for (const m of Array.isArray(raw.members) ? raw.members : []) {
          const id = String(m);
          if (validIds.has(id) && !seenAccounts.has(id)) {
            seenAccounts.add(id);
            members.push(id);
          }
        }
        slots.push({ kind: 'group', id: gid, name, members });
      }
    }
  } else {
    for (const id of rawPriority) {
      if (!seenAccounts.has(id)) {
        seenAccounts.add(id);
        slots.push({ kind: 'account', recordId: id });
      }
    }
    const autoMembers = rawOrder.filter(id => !seenAccounts.has(id));
    if (autoMembers.length > 0) {
      autoMembers.forEach(id => seenAccounts.add(id));
      slots.push({ kind: 'group', id: 'auto', name: '自动分配组', members: autoMembers });
    }
  }
  const accountTemporary = filterMap<AccountTemporaryRule>(cloneJson(config?.accountTemporary || {}));
  const accountPriorityExit = filterMap<AccountTemporaryRule>(cloneJson(config?.accountPriorityExit || {}));
  for (const [id, exit] of Object.entries(accountPriorityExit)) {
    if (!accountTemporary[id] && hasTemporaryCondition(exit)) {
      accountTemporary[id] = { ...cloneJson(exit), fallback: { kind: 'auto' } };
      delete accountPriorityExit[id];
    }
  }
  const normalized: PoolConfig = {
    enabled: config?.enabled === true,
    autoActivate: config?.autoActivate === true,
    forcePriority: config?.forcePriority === true,
    proxyUrl: String(config?.proxyUrl || ''),
    accountOrder: [],
    accountPriority: [],
    poolSlots: slots,
    accountPriorityExit,
    accountTemporary,
    accountReserves: filterMap<AccountReserveRule>(cloneJson(config?.accountReserves || {})),
    modelAccounts: Object.fromEntries(
      Object.entries(config?.modelAccounts || {}).map(([model, ids]) => [
        model,
        Array.isArray(ids) ? ids.filter(id => validIds.has(id)) : [],
      ]),
    ),
    models: (config?.models || []).map(model => ({ ...model })),
  };
  syncLegacyFromSlots(normalized);
  return normalized;
}

export function poolGroups(config: PoolConfig | null | undefined) {
  return (config?.poolSlots || []).filter((slot): slot is Extract<PoolSlot, { kind: 'group' }> => slot.kind === 'group');
}

export function findAccountSlot(config: PoolConfig | null | undefined, recordId: string) {
  const id = String(recordId || '');
  const slots = config?.poolSlots || [];
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    if (slot.kind === 'account' && slot.recordId === id) {
      return { slotIndex: i, kind: 'account' as const, slot, groupId: null, groupName: null };
    }
    if (slot.kind === 'group' && slot.members.includes(id)) {
      return { slotIndex: i, kind: 'group' as const, slot, groupId: slot.id, groupName: slot.name };
    }
  }
  return null;
}

export function removeAccountFromSlots(config: PoolConfig, recordId: string): void {
  const id = String(recordId || '');
  config.poolSlots = config.poolSlots.filter(slot => !(slot.kind === 'account' && slot.recordId === id));
  for (const slot of config.poolSlots) {
    if (slot.kind === 'group') slot.members = slot.members.filter(m => m !== id);
  }
  syncLegacyFromSlots(config);
}

export function accountOrigin(config: PoolConfig | null | undefined, id: string): PoolFallback {
  const current = findAccountSlot(config, id);
  if (!current) return { kind: 'leave' };
  return current.groupId ? { kind: 'group', groupId: current.groupId } : { kind: 'position', index: current.slotIndex };
}

export function sameTemporaryOrigin(current: ReturnType<typeof findAccountSlot>, fallback: PoolFallback | undefined): boolean {
  if (!fallback || fallback.kind === 'leave') return current == null;
  if (!current) return false;
  if (fallback.kind === 'group') return current.groupId === fallback.groupId;
  return current.kind === 'account' && current.slotIndex === Number(fallback.index);
}

export function placeAccount(config: PoolConfig, id: string, target: PoolFallback): void {
  const group = target.kind === 'group' ? poolGroups(config).find(g => g.id === target.groupId) : undefined;
  if (group && group.members.includes(id)) return;
  removeAccountFromSlots(config, id);
  if (group) {
    group.members.push(id);
  } else if (target.kind === 'position') {
    const idx = Math.max(0, Math.min(Number(target.index) || 0, config.poolSlots.length));
    config.poolSlots.splice(idx, 0, { kind: 'account', recordId: id });
  }
  syncLegacyFromSlots(config);
}

export function createPoolGroup(config: PoolConfig): string {
  const existingIds = new Set(poolGroups(config).map(g => g.id));
  const existingNames = new Set(poolGroups(config).map(g => g.name));
  let id = `group-${Date.now().toString(36)}`;
  let suffix = 2;
  while (existingIds.has(id)) { id = `group-${Date.now().toString(36)}-${suffix}`; suffix += 1; }
  let n = poolGroups(config).length + 1;
  let name = `自动小组 ${n}`;
  while (existingNames.has(name)) { n += 1; name = `自动小组 ${n}`; }
  config.poolSlots.push({ kind: 'group', id, name, members: [] });
  syncLegacyFromSlots(config);
  return id;
}

export function deletePoolGroup(config: PoolConfig, groupId: string): void {
  const group = poolGroups(config).find(g => g.id === groupId);
  if (!group) return;
  for (const m of group.members) {
    delete config.accountTemporary[m];
    delete config.accountPriorityExit[m];
  }
  config.poolSlots = config.poolSlots.filter(s => !(s.kind === 'group' && s.id === groupId));
  for (const temp of Object.values(config.accountTemporary)) {
    if (temp?.fallback?.kind === 'group' && temp.fallback.groupId === groupId) {
      temp.fallback = { kind: 'leave' };
    }
  }
  syncLegacyFromSlots(config);
}

export function movePoolSlot(config: PoolConfig, fromIndex: number, toIndex: number): boolean {
  const slots = config.poolSlots;
  if (fromIndex < 0 || fromIndex >= slots.length || toIndex < 0 || toIndex >= slots.length || fromIndex === toIndex) return false;
  const [moved] = slots.splice(fromIndex, 1);
  slots.splice(toIndex, 0, moved);
  syncLegacyFromSlots(config);
  return true;
}

export function fallbackLabel(config: PoolConfig | null | undefined, fallback: PoolFallback | undefined, compact = false): string {
  if (!fallback || fallback.kind === 'leave') return '未参与';
  if (fallback.kind === 'position') return `第 ${(fallback.index ?? 0) + 1} 位`;
  if (fallback.kind === 'auto') return compact ? '自动池' : '自动分配池';
  if (fallback.kind === 'priority') return compact ? '优先位' : '优先顺序位';
  if (fallback.kind === 'group' && fallback.groupId) {
    const group = poolGroups(config).find(g => g.id === fallback.groupId);
    const name = group ? group.name : fallback.groupId;
    return compact ? name : `小组「${name}」`;
  }
  return compact ? '移出池' : '移出聚合池（不参与）';
}

export function temporaryGhostState(config: PoolConfig, byId: ReadonlyMap<string, ManagedAccount>) {
  const positions = new Map<number, TemporaryGhost[]>();
  const groups = new Map<string, TemporaryGhost[]>();
  const unassigned: TemporaryGhost[] = [];
  const slots = config.poolSlots;
  for (const [id, rule] of Object.entries(config.accountTemporary)) {
    const account = byId.get(id);
    const fallback = rule?.fallback;
    if (!account || !fallback) continue;
    const current = findAccountSlot(config, id);
    if (sameTemporaryOrigin(current, fallback)) continue;
    const { displayName } = accountDisplay(account);
    const label = fallback.kind === 'group'
      ? '原小组'
      : fallback.kind === 'leave'
        ? '原位置：未参与'
        : `原顺位 #${Number(fallback.index ?? 0) + 1}`;
    const ghost: TemporaryGhost = { recordId: id, displayName, label };
    if (fallback.kind === 'group' && fallback.groupId) {
      const list = groups.get(fallback.groupId) || [];
      list.push(ghost);
      groups.set(fallback.groupId, list);
    } else if (fallback.kind === 'leave') {
      unassigned.push(ghost);
    } else {
      const rawIndex = Math.max(0, Number(fallback.index) || 0);
      const visualIndex = current?.kind === 'account' && current.slotIndex < rawIndex
        ? Math.min(rawIndex + 1, slots.length)
        : Math.min(rawIndex, slots.length);
      const list = positions.get(visualIndex) || [];
      list.push(ghost);
      positions.set(visualIndex, list);
    }
  }
  return { positions, groups, unassigned };
}

export function extractPoolStates(snapshot: PoolSnapshot | undefined): PoolStateItem[] {
  return [
    ...(snapshot?.schedulingStates || []).map(({ recordId, activeSessions }) => ({ recordId, activeSessions: activeSessions ?? 0 })),
    ...(snapshot?.accountStates || []),
    ...(snapshot?.blockedAccounts || []),
    ...(snapshot?.quotaStates || []).map(item => ({ ...item, reserve: true })),
  ];
}

export function poolHealthItems(id: string, poolStates: readonly PoolStateItem[]) {
  return poolStates
    .filter(item => item.recordId === id && item.activeSessions == null)
    .map(item => {
      if (item.status === 'temporary' || item.status === 'priority_exit') return { kind: 'temporary' as const, text: item.reason || '' };
      if (item.status === 'temporary_completed' || item.status === 'priority_exit_completed') return { kind: 'temporary_completed' as const, text: item.reason || '' };
      if (item.blocked) return { kind: 'error' as const, text: item.reason || '' };
      if (item.reserve) return { kind: item.status === 'reserved' ? 'temporary_completed' as const : 'muted' as const, text: item.reason || '' };
      const retryAt = Number(item.retryAt);
      const retryText = Number.isFinite(retryAt) && retryAt > 0 ? formatUtc8DateTime(retryAt * 1000) : '稍后';
      return { kind: 'error' as const, text: `${item.model === '*' || !item.model ? '账户' : item.model}：${item.reason || '受限'}，${retryText} 后重试` };
    })
    .filter(item => !!item.text);
}

export function temporaryHintText(
  id: string,
  temp: AccountTemporaryRule | undefined,
  config: PoolConfig,
  usageMap: ReadonlyMap<string, UsageEntry>,
): string {
  if (!temp) return '';
  const entry = usageMap.get(id);
  const pair = accountWindowPair(entry?.usage);
  const parts: string[] = [];
  if (temp.shortTermPercent != null && Number.isFinite(Number(temp.shortTermPercent))) {
    parts.push(pair.short?.remaining != null
      ? `5h 剩余 ≤ ${Math.max(0, pair.short.remaining - Number(temp.shortTermPercent)).toFixed(0)}%`
      : `5h 用 ≥ ${temp.shortTermPercent}%`);
  }
  if (temp.shortRemainingPercent != null && Number.isFinite(Number(temp.shortRemainingPercent))) {
    parts.push(`5h 剩余 ≤ ${temp.shortRemainingPercent}%`);
  }
  if (temp.longTermPercent != null && Number.isFinite(Number(temp.longTermPercent))) {
    parts.push(pair.long?.remaining != null
      ? `周剩余 ≤ ${Math.max(0, pair.long.remaining - Number(temp.longTermPercent)).toFixed(0)}%`
      : `周用 ≥ ${temp.longTermPercent}%`);
  }
  if (temp.weeklyRemainingPercent != null && Number.isFinite(Number(temp.weeklyRemainingPercent))) {
    parts.push(`周剩余 ≤ ${temp.weeklyRemainingPercent}%`);
  }
  if (temp.durationMinutes != null && Number.isFinite(Number(temp.durationMinutes))) {
    parts.push(`限时 ${Number(temp.durationMinutes)} min`);
  }
  if (temp.untilReset === 'short') {
    parts.push(pair.short?.resetAt ? `下次 5h 重置（${formatUtc8Reset(pair.short.resetAt)}）` : '下次 5h 重置');
  } else if (temp.untilReset === 'long') {
    parts.push(pair.long?.resetAt ? `下次周重置（${formatUtc8Reset(pair.long.resetAt)}）` : '下次周重置');
  }
  if (Array.isArray(temp.timeRanges) && temp.timeRanges.length) {
    parts.push(`时间段 ${temp.timeRanges.map(r => `${minuteToTime(r.startMinutes) || '--:--'}-${minuteToTime(r.endMinutes) || '--:--'}`).join('、')}（UTC+8）`);
  }
  if (temp.autoJoin) parts.push('自动加入');
  if (!parts.length) return '';
  return `${parts.join(' · ')} → ${fallbackLabel(config, temp.fallback, false)}`;
}

export function poolRoutingInfo(
  id: string,
  config: PoolConfig | null,
  usageMap: ReadonlyMap<string, UsageEntry>,
  poolStates: readonly PoolStateItem[],
) {
  const entry = usageMap.get(id);
  const quota = entry?.usage;
  const windows = usageWindows(quota);
  const week = windows.find(w => Number(w.limit_window_seconds ?? w.limitWindowSeconds) === 604800)
    || windows.find(w => windowKind(w) === 'long');
  const reset = Number(week?.reset_at ?? week?.resetAt);
  const seconds = reset - Date.now() / 1000;
  const remaining = week ? remainingPercent(week) : null;
  const score = remaining != null && seconds > 0 ? remaining * 86400 / seconds : null;
  const rate = quota?.rate_limit ?? quota?.rateLimit;
  const reserve = config?.accountReserves?.[id];
  const health = poolStates.filter(item => item.recordId === id);
  const blocked = health.some(item => item.blocked || Number(item.retryAt) > Date.now() / 1000);
  const coversReserve = (reserve?.shortTermPercent == null || windows.some(w => windowKind(w) === 'short'))
    && (reserve?.longTermPercent == null || windows.some(w => windowKind(w) === 'long'));
  const known = coversReserve && entry?.status === 'ok' && windows.length > 0 && windows.every(w => {
    const resetAt = Number(w.reset_at ?? w.resetAt);
    return windowKind(w) != null && remainingPercent(w) != null && resetAt > Date.now() / 1000;
  });
  const exhausted = rate?.allowed === false || rate?.limit_reached === true || windows.some(w => remainingPercent(w) === 0);
  const reserved = windows.some(w => {
    const threshold = windowKind(w) === 'short' ? reserve?.shortTermPercent : reserve?.longTermPercent;
    return threshold != null && remainingPercent(w) != null && remainingPercent(w)! <= threshold;
  });
  const ready = !blocked && known && !exhausted && !reserved;
  const reason = blocked ? '暂不可用' : !known ? '额度待确认' : exhausted ? '额度耗尽' : reserved ? '已达保留额度' : '可用';
  const active = health.find(item => item.activeSessions != null)?.activeSessions ?? 0;
  return {
    ready,
    score,
    active,
    text: `${reason}${active ? ` · ${active} 个活跃对话` : ''}${score != null ? ` · ${score.toFixed(1)}%/天` : ''}`,
  };
}

export function modelSeats(
  model: PoolModelConfig,
  modelAccounts: Record<string, string[]>,
  accounts: readonly ManagedAccount[],
): string[] {
  if (!model.visible) return [];
  return Object.prototype.hasOwnProperty.call(modelAccounts, model.modelId)
    ? modelAccounts[model.modelId]
    : accounts.map(a => a.recordId);
}

export function poolNextSummary(
  config: PoolConfig,
  accounts: readonly ManagedAccount[],
  models: readonly PoolModelConfig[],
  usageMap: ReadonlyMap<string, UsageEntry>,
  poolStates: readonly PoolStateItem[],
): { text: string; highlight?: string; suffix?: string } {
  if (!config.enabled) return { text: '已停用 · 打开左侧开关即可启用多账户聚合调度' };
  if (Object.keys(config.modelAccounts).length) {
    const active = models.filter(m => modelSeats(m, config.modelAccounts, accounts).some(id => config.accountOrder.includes(id)));
    return {
      text: active.length ? `按模型分配 · ${active.length} 个模型有参与账户 · 按顺位和小组调度` : '暂无可调度模型 · 请给参与账户分配模型',
    };
  }
  const existing = new Set(accounts.map(a => a.recordId));
  let winner: string | null = null;
  let source = '';
  for (let i = 0; i < config.poolSlots.length; i += 1) {
    const slot = config.poolSlots[i];
    if (slot.kind === 'account' && existing.has(slot.recordId)) {
      if (poolRoutingInfo(slot.recordId, config, usageMap, poolStates).ready) {
        winner = slot.recordId;
        source = `顺序位 #${i + 1}`;
        break;
      }
    } else if (slot.kind === 'group') {
      const readyMembers = slot.members
        .filter(id => existing.has(id) && poolRoutingInfo(id, config, usageMap, poolStates).ready)
        .sort((a, b) => {
          const left = poolRoutingInfo(a, config, usageMap, poolStates);
          const right = poolRoutingInfo(b, config, usageMap, poolStates);
          return left.active - right.active || (right.score ?? -1) - (left.score ?? -1);
        });
      if (readyMembers.length) {
        winner = readyMembers[0];
        source = `小组「${slot.name}」`;
        break;
      }
    }
  }
  if (!winner) return { text: '新会话目标：等待可用账户与额度确认' };
  const account = accounts.find(a => a.recordId === winner);
  const label = account ? accountDisplay(account).fullName : winner;
  return { text: '新会话将使用 ', highlight: label, suffix: ` · ${source}` };
}

export function buildPoolPayload(
  sourceConfig: PoolConfig,
  savedConfig: PoolConfig | null,
  models: readonly PoolModelConfig[],
) {
  let config = sourceConfig;
  let pending = 0;
  for (const [id, temp] of Object.entries(config.accountTemporary)) {
    if (hasTemporaryCondition(temp) && (config.accountOrder.includes(id)
      || temp.autoJoin
      || ['position', 'group'].includes(temp.fallback?.kind || ''))) continue;
    if (!pending++) config = cloneJson(config);
    const original = savedConfig?.accountTemporary?.[id];
    placeAccount(config, id, accountOrigin(savedConfig, id));
    if (original) config.accountTemporary[id] = cloneJson(original);
    else delete config.accountTemporary[id];
  }
  const poolSlots: PoolSlot[] = [];
  const accountOrder: string[] = [];
  const accountPriority: string[] = [];
  const seen = new Set<string>();
  for (const slot of config.poolSlots) {
    if (slot.kind === 'account') {
      if (!seen.has(slot.recordId)) {
        seen.add(slot.recordId);
        poolSlots.push({ kind: 'account', recordId: slot.recordId });
        accountOrder.push(slot.recordId);
        accountPriority.push(slot.recordId);
      }
    } else if (slot.kind === 'group') {
      const members: string[] = [];
      for (const m of slot.members) {
        if (!seen.has(m)) {
          seen.add(m);
          members.push(m);
          accountOrder.push(m);
        }
      }
      poolSlots.push({ kind: 'group', id: slot.id, name: slot.name, members });
    }
  }
  const validGroupIds = new Set(poolSlots.filter((s): s is Extract<PoolSlot, { kind: 'group' }> => s.kind === 'group').map(s => s.id));
  const accountPriorityExit = cloneJson(Object.fromEntries(
    Object.entries(config.accountPriorityExit).filter(([id, exit]) => accountPriority.includes(id) && hasTemporaryCondition(exit)),
  ));
  const accountTemporary: Record<string, AccountTemporaryRule> = {};
  for (const [id, temp] of Object.entries(config.accountTemporary)) {
    if (!hasTemporaryCondition(temp)) continue;
    const copy = cloneJson(temp);
    if (copy.fallback?.kind === 'group' && copy.fallback.groupId && !validGroupIds.has(copy.fallback.groupId)) {
      copy.fallback = { kind: 'leave' };
    }
    accountTemporary[id] = copy;
  }
  return {
    payload: {
      enabled: config.enabled === true && (accountOrder.length > 0 || Object.keys(accountTemporary).length > 0),
      autoActivate: config.autoActivate === true,
      forcePriority: config.forcePriority === true,
      proxyUrl: String(config.proxyUrl || ''),
      accountOrder,
      accountPriority,
      poolSlots,
      accountPriorityExit,
      accountTemporary,
      accountReserves: cloneJson(config.accountReserves || {}),
      modelAccounts: cloneJson(config.modelAccounts || {}),
      models: models.map(m => ({ modelId: m.modelId, displayName: m.displayName || '', visible: m.visible })),
    },
    pending,
  };
}

export function formatAstraOutcome(reply: { topP?: { status?: string; value?: number; message?: string }; audio?: { status?: string; http?: number; stream?: boolean; message?: string } }): Pick<AstraEntry, 'text' | 'warn'> {
  const p = reply.topP?.value;
  const audio = reply.audio;
  const top = p === 1 ? 'top_p 1.0' : p === 0.98 ? 'top_p 0.98（异常）'
    : p != null ? `top_p ${p}` : `top_p 未获取（${reply.topP?.message || '无返回值'}）`;
  let sound = `请求失败（${audio?.message || '无返回值'}）`;
  if (audio?.status === 'ok') sound = `通过（HTTP ${audio.http}）`;
  if (audio?.status === 'rejected') {
    sound = audio.stream ? `被拒（HTTP ${audio.http}，流内拒绝）` : `被拒（HTTP ${audio.http}）`;
  }
  return { text: `${top} · 1 秒静音${sound}`, warn: p === 0.98 || audio?.status === 'rejected' };
}

export function resetRejectionMessage(code: string | undefined): string {
  if (code === 'already_redeemed') return '这张重置卡已经用过了';
  if (code === 'no_credit') return '没有可用的重置卡';
  if (code === 'nothing_to_reset') return '该账户当前额度无需重置（通常要接近或达到额度上限后才能使用）';
  return `重置未完成（${code || '未知结果'}）`;
}

export function accountArmedCount(recordId: string, rules: ReadonlyMap<string, ResetCreditRule>): number {
  let count = 0;
  for (const rule of rules.values()) {
    if (rule.recordId === recordId && (rule.onShortExhausted || rule.onLongExhausted)) count += 1;
  }
  return count;
}
