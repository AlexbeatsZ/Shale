import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type {
  AccountManageRequest,
  AccountTemporaryRule,
  ManagedAccount,
  PoolConfig,
  PoolFallback,
  PoolModelConfig,
  PoolSnapshot,
  ResetCreditItem,
  ResetCreditRule,
} from '../../../desktop/src/agentAccountManage';
import {
  accountArmedCount,
  accountDisplay,
  accountOrigin,
  accountWindowPair,
  buildPoolPayload,
  cloneJson,
  createPoolGroup,
  creditsText,
  deletePoolGroup,
  extractPoolStates,
  fallbackLabel,
  formatAstraOutcome,
  formatForceBeforeExpiry,
  formatUtc8DateTime,
  formatUtc8Reset,
  hasTemporaryCondition,
  isPoolTemporary,
  minuteToTime,
  modelSeats,
  movePoolSlot,
  normalizePoolConfig,
  placeAccount,
  poolGroups,
  poolHealthItems,
  poolNextSummary,
  poolRoutingInfo,
  quotaTone,
  resetCount,
  resetRejectionMessage,
  temporaryGhostState,
  temporaryHintText,
  type AstraEntry,
  type PoolStateItem,
  type TemporaryGhost,
  type UsageEntry,
} from '../lib/agentAccountPool';
import { refreshAgentModels } from '../lib/agentModels';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';
import '../styles/agent-account-manager.css';

interface BatchImportItem {
  id: string;
  name: string;
  contents: string;
  state: 'pending' | 'running' | 'ok' | 'error';
  message?: string;
}

interface ResetPanelState {
  open: boolean;
  loading: boolean;
  error?: string;
  items?: ResetCreditItem[];
  confirmId?: string;
  consumingId?: string;
  message?: string;
  messageType?: 'info' | 'error';
}

interface MoveMenuState {
  recordId: string;
  left: number;
  top: number;
}

type SavePillState = {
  kind: 'idle' | 'pending' | 'saving' | 'saved' | 'draft' | 'error';
  text: string;
};

type DragPayload =
  | { kind: 'account'; id: string }
  | { kind: 'group'; groupId: string };

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error || '操作失败'));

function parseOptionalNumber(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return null;
  return Math.max(min, Math.min(max, num));
}

function parseTimeMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

function BoltIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.2 1.8 3.6 9h4.1l-.9 5.2L12.4 7H8.3l.9-5.2Z" />
    </svg>
  );
}

function Switch({
  checked,
  onChange,
  disabled,
  small,
  tone,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  small?: boolean;
  tone?: 'tertiary';
  label: string;
}) {
  return (
    <label className={`aam-switch${small ? ' is-sm' : ''}`} data-tone={tone}>
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onChange={e => onChange(e.target.checked)}
      />
      <span className="aam-switch-track" aria-hidden="true" />
    </label>
  );
}

function TriCheckbox({
  checked,
  indeterminate,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate: boolean;
  disabled?: boolean;
  onChange: () => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
    />
  );
}

function QuotaChip({ label, remaining, resetAt }: { label: string; remaining: number | null; resetAt?: number }) {
  const tone = quotaTone(remaining);
  const resetText = formatUtc8Reset(resetAt, Date.now(), true);
  return (
    <div className="aam-quota-chip" data-tone={tone} title={resetAt ? `${label}重置：${formatUtc8Reset(resetAt)}` : undefined}>
      <div className="aam-quota-chip-top">
        <span className="aam-quota-chip-label">{label}</span>
        <span className="aam-quota-chip-val">{remaining == null ? '—' : `${Math.round(remaining)}%`}</span>
      </div>
      <div className="aam-quota-bar">
        <span className="aam-quota-fill" style={{ width: `${remaining == null ? 0 : Math.max(0, Math.min(100, remaining))}%` }} />
      </div>
      <div className="aam-quota-reset">{resetText ? `${resetText} 重置` : '—'}</div>
    </div>
  );
}

function GhostRow({ ghost }: { ghost: TemporaryGhost }) {
  return (
    <div className="aam-ghost">
      <strong>{ghost.displayName}</strong>
      <span>{ghost.label}</span>
    </div>
  );
}

export function AgentAccountManagerModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const host = window.shaleDesktop?.agent;
  const accountManage = host?.accountManage;

  const [view, setView] = useState<'list' | 'import'>('list');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const accountsRef = useRef<ManagedAccount[]>([]);
  accountsRef.current = accounts;
  const [config, setConfig] = useState<PoolConfig | null>(null);
  const [poolModels, setPoolModels] = useState<PoolModelConfig[]>([]);
  const [poolStates, setPoolStates] = useState<PoolStateItem[]>([]);
  const [usageMap, setUsageMap] = useState<Map<string, UsageEntry>>(() => new Map());
  const [astraMap, setAstraMap] = useState<Map<string, AstraEntry>>(() => new Map());
  const [resetRules, setResetRules] = useState<Map<string, ResetCreditRule>>(() => new Map());
  const resetRulesRef = useRef<Map<string, ResetCreditRule>>(new Map());
  resetRulesRef.current = resetRules;
  const resetRuleQueuesRef = useRef<Map<string, Promise<void>>>(new Map());
  const [resetPanels, setResetPanels] = useState<Map<string, ResetPanelState>>(() => new Map());

  const [savePill, setSavePill] = useState<SavePillState>({ kind: 'idle', text: '' });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  // null: not opened yet; []: explicitly no accounts selected.
  const [modelTargets, setModelTargets] = useState<string[] | null>(null);
  const [discoveringModels, setDiscoveringModels] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editingAccountAlias, setEditingAccountAlias] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [moveMenu, setMoveMenu] = useState<MoveMenuState | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [batchAstraRunning, setBatchAstraRunning] = useState(false);
  const [batchAstraDone, setBatchAstraDone] = useState(0);

  // Import view state
  const [importJson, setImportJson] = useState('');
  const [batchItems, setBatchItems] = useState<BatchImportItem[]>([]);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Mutable refs for serialized autosave & async safety
  const sessionRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  // The draft refs are authoritative between renders. Update them synchronously
  // before scheduling a write; React state only mirrors them for presentation.
  const configRef = useRef<PoolConfig | null>(null);
  const savedConfigRef = useRef<PoolConfig | null>(null);
  const poolModelsRef = useRef<PoolModelConfig[]>([]);
  const saveTimerRef = useRef<number>();
  const saveInFlightRef = useRef<Promise<boolean> | null>(null);
  const dirtyRef = useRef(false);
  const draftRevisionRef = useRef(0);
  const closingRef = useRef(false);
  const dragRef = useRef<DragPayload | null>(null);
  const batchAstraCancelRef = useRef(false);
  const redeemIdsRef = useRef<Map<string, string>>(new Map());
  const moveMenuRef = useRef<HTMLDivElement>(null);

  const byId = useMemo(() => new Map(accounts.map(a => [a.recordId, a])), [accounts]);

  const callApi = useCallback(async (request: AccountManageRequest) => {
    if (!accountManage) throw Error('当前环境不支持账户管理。');
    return accountManage(request);
  }, [accountManage]);

  const applySnapshot = useCallback((snapshot: PoolSnapshot | undefined, list: ManagedAccount[]) => {
    const normalized = normalizePoolConfig(snapshot?.config, list);
    savedConfigRef.current = cloneJson(normalized);
    configRef.current = normalized;
    setConfig(normalized);
    const models = (snapshot?.config?.models || []).map(m => ({ ...m }));
    poolModelsRef.current = models;
    setPoolModels(models);
    setPoolStates(extractPoolStates(snapshot));
  }, []);

  const fetchUsage = useCallback(async (recordId: string, sessionId: number) => {
    setUsageMap(prev => {
      const next = new Map(prev);
      next.set(recordId, { ...(prev.get(recordId) || {}), status: 'loading' });
      return next;
    });
    try {
      const reply = await callApi({ action: 'usage', recordId });
      if (sessionRef.current !== sessionId || !openRef.current) return;
      setUsageMap(prev => {
        const next = new Map(prev);
        next.set(recordId, { status: 'ok', usage: reply.usage, updatedAt: Date.now() });
        return next;
      });
    } catch (e) {
      if (sessionRef.current !== sessionId || !openRef.current) return;
      setUsageMap(prev => {
        const next = new Map(prev);
        next.set(recordId, { status: 'error', message: errorText(e), updatedAt: Date.now() });
        return next;
      });
    }
  }, [callApi]);

  const fetchAllUsages = useCallback((list: ManagedAccount[], sessionId: number) => {
    if (!list.length) return;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(5, list.length) }, async () => {
      while (cursor < list.length && sessionRef.current === sessionId && openRef.current) {
        const current = list[cursor++];
        if (!current) break;
        await fetchUsage(current.recordId, sessionId);
      }
    });
    void Promise.all(workers);
  }, [fetchUsage]);

  const flushSave = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = undefined;
    // All callers (including close and refresh) wait for the current write,
    // then drain any edits that arrived while it was running.
    for (;;) {
      if (saveInFlightRef.current) {
        if (!await saveInFlightRef.current) return false;
        continue;
      }
      const draft = configRef.current;
      if (!dirtyRef.current || !draft) return true;
      dirtyRef.current = false;
      setSavePill({ kind: 'saving', text: '正在保存…' });
      const sessionId = sessionRef.current;
      const save = (async () => {
        try {
          const { payload, pending } = buildPoolPayload(draft, savedConfigRef.current, poolModelsRef.current);
          const reply = await callApi({ action: 'saveSubscription', config: payload as unknown as Record<string, unknown> });
          if (sessionRef.current !== sessionId) return true;
          const nextSaved = normalizePoolConfig(reply.config ?? payload, accountsRef.current);
          savedConfigRef.current = cloneJson(nextSaved);
          setPoolStates(extractPoolStates({
            schedulingStates: reply.schedulingStates,
            accountStates: reply.accountStates,
            blockedAccounts: reply.blockedAccounts,
            quotaStates: reply.quotaStates,
          }));
          if (Array.isArray(reply.config?.models) && !dirtyRef.current) {
            const models = reply.config.models.map(m => ({ ...m }));
            poolModelsRef.current = models;
            setPoolModels(models);
          }
          if (!dirtyRef.current) {
            setSavePill(pending > 0
              ? { kind: 'draft', text: '临时调整待补充条件' }
              : { kind: 'saved', text: '已自动保存' });
          }
          refreshAgentModels();
          return true;
        } catch (e) {
          // Do not hot-loop on a failed write. Keep the newest draft dirty
          // for the next edit or an explicit retry/close.
          dirtyRef.current = true;
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = undefined;
          if (sessionRef.current === sessionId) {
            setSavePill({ kind: 'error', text: `未保存：${errorText(e)}` });
          }
          return false;
        }
      })().finally(() => { saveInFlightRef.current = null; });
      saveInFlightRef.current = save;
      if (!await save) return false;
    }
  }, [callApi]);

  const loadAll = useCallback(async (refreshUsages = true) => {
    setLoading(true);
    // Never replace a local draft with an older server snapshot.
    if (!await flushSave() || !openRef.current) {
      setLoading(false);
      return;
    }
    const sessionId = ++sessionRef.current;
    const draftRevision = draftRevisionRef.current;
    setBanner(null);
    try {
      const reply = await callApi({ action: 'list' });
      if (sessionRef.current !== sessionId || !openRef.current) return;
      if (draftRevision !== draftRevisionRef.current) {
        if (refreshUsages) fetchAllUsages(accountsRef.current, sessionId);
        return;
      }
      const list = Array.isArray(reply.accounts) ? reply.accounts : [];
      accountsRef.current = list;
      setAccounts(list);
      applySnapshot(reply.subscription, list);
      const nextRules = new Map<string, ResetCreditRule>();
      for (const r of reply.resetCreditRules || []) {
        if (r?.recordId && r?.creditId) nextRules.set(`${r.recordId}:${r.creditId}`, r);
      }
      setResetRules(nextRules);
      dirtyRef.current = false;
      setSavePill({ kind: 'idle', text: '' });
      if (refreshUsages) fetchAllUsages(list, sessionId);
    } catch (e) {
      if (sessionRef.current !== sessionId || !openRef.current) return;
      setBanner({ type: 'error', text: errorText(e) });
    } finally {
      if (sessionRef.current === sessionId) setLoading(false);
    }
  }, [applySnapshot, callApi, fetchAllUsages, flushSave]);

  const scheduleSave = useCallback((delayMs = 0) => {
    draftRevisionRef.current++;
    dirtyRef.current = true;
    window.clearTimeout(saveTimerRef.current);
    if (delayMs <= 0) {
      void flushSave();
    } else {
      setSavePill({ kind: 'pending', text: '即将保存…' });
      saveTimerRef.current = window.setTimeout(() => { void flushSave(); }, delayMs);
    }
  }, [flushSave]);

  const mutateConfig = useCallback((updater: (draft: PoolConfig) => void, delayMs = 0) => {
    if (!configRef.current) return;
    const next = cloneJson(configRef.current);
    updater(next);
    configRef.current = next;
    setConfig(next);
    scheduleSave(delayMs);
  }, [scheduleSave]);

  const updatePoolModels = useCallback((updater: (models: PoolModelConfig[]) => PoolModelConfig[]) => {
    const next = updater(poolModelsRef.current);
    poolModelsRef.current = next;
    setPoolModels(next);
  }, []);

  useEffect(() => {
    if (!open) return;
    batchAstraCancelRef.current = false;
    setView('list');
    setMoveMenu(null);
    setDeleteConfirmId(null);
    setEditingAccountId(null);
    setEditingGroupId(null);
    void loadAll(true);
    return () => {
      batchAstraCancelRef.current = true;
      window.clearTimeout(saveTimerRef.current);
    };
  }, [open, loadAll]);

  const handleClose = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    batchAstraCancelRef.current = true;
    setMoveMenu(null);
    try {
      if (await flushSave() && openRef.current) onClose();
    } finally {
      closingRef.current = false;
    }
  }, [flushSave, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (moveMenu) {
        e.stopPropagation();
        setMoveMenu(null);
        return;
      }
      if (editingAccountId) {
        e.stopPropagation();
        setEditingAccountId(null);
        return;
      }
      if (editingGroupId) {
        e.stopPropagation();
        setEditingGroupId(null);
        return;
      }
      if (deleteConfirmId) {
        e.stopPropagation();
        setDeleteConfirmId(null);
        return;
      }
      e.stopPropagation();
      handleClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, moveMenu, editingAccountId, editingGroupId, deleteConfirmId, handleClose]);

  useEffect(() => {
    if (!moveMenu) return;
    const closeMenu = (e: MouseEvent) => {
      if (moveMenuRef.current && moveMenuRef.current.contains(e.target as Node)) return;
      setMoveMenu(null);
    };
    document.addEventListener('mousedown', closeMenu, true);
    return () => document.removeEventListener('mousedown', closeMenu, true);
  }, [moveMenu]);

  // ---- Account actions ------------------------------------------------------

  const runAstraSingle = useCallback(async (recordId: string, batch = false) => {
    if (!await flushSave()) return;
    const sessionId = sessionRef.current;
    setAstraMap(prev => {
      const next = new Map(prev);
      next.set(recordId, { busy: true, text: '正在执行 Astra 快测…' });
      return next;
    });
    try {
      const reply = await callApi({ action: 'astraCheck', recordId, batch });
      if (sessionRef.current !== sessionId || !openRef.current) return;
      const outcome = formatAstraOutcome(reply);
      setAstraMap(prev => {
        const next = new Map(prev);
        next.set(recordId, { busy: false, ...outcome, time: formatUtc8DateTime(new Date()) });
        return next;
      });
    } catch (e) {
      if (sessionRef.current !== sessionId || !openRef.current) return;
      setAstraMap(prev => {
        const next = new Map(prev);
        next.set(recordId, { busy: false, text: `快测失败：${errorText(e)}`, warn: true });
        return next;
      });
    }
  }, [callApi, flushSave]);

  const runAstraBatch = useCallback(async () => {
    if (batchAstraRunning || !accounts.length) return;
    if (!await flushSave()) return;
    batchAstraCancelRef.current = false;
    setBatchAstraRunning(true);
    setBatchAstraDone(0);
    const ids = accounts.map(a => a.recordId);
    let cursor = 0;
    let finished = 0;
    const workers = Array.from({ length: Math.min(2, ids.length) }, async () => {
      while (cursor < ids.length && !batchAstraCancelRef.current && openRef.current) {
        const id = ids[cursor++];
        if (!id) break;
        await runAstraSingle(id, true);
        finished += 1;
        if (openRef.current) setBatchAstraDone(finished);
      }
    });
    await Promise.all(workers);
    if (openRef.current) setBatchAstraRunning(false);
  }, [accounts, batchAstraRunning, flushSave, runAstraSingle]);

  const commitRenameAccount = useCallback(async (recordId: string) => {
    const alias = editingAccountAlias.trim();
    const sessionId = sessionRef.current;
    setEditingAccountId(null);
    try {
      const reply = await callApi({ action: 'rename', recordId, alias: alias || null });
      if (sessionRef.current !== sessionId || !openRef.current) return;
      const updated = reply.account;
      setAccounts(prev => prev.map(a => a.recordId === recordId
        ? (updated ? { ...a, ...updated } : { ...a, alias: alias || null })
        : a));
      refreshAgentModels();
    } catch (e) {
      if (sessionRef.current !== sessionId || !openRef.current) return;
      setBanner({ type: 'error', text: `修改别名失败：${errorText(e)}` });
    }
  }, [callApi, editingAccountAlias]);

  const confirmDeleteAccount = useCallback(async (recordId: string) => {
    setDeletingId(recordId);
    try {
      if (!await flushSave()) return;
      await callApi({ action: 'delete', recordId });
      setDeleteConfirmId(null);
      refreshAgentModels();
      await loadAll(false);
    } catch (e) {
      setBanner({ type: 'error', text: `删除账户失败：${errorText(e)}` });
    } finally {
      setDeletingId(null);
    }
  }, [callApi, flushSave, loadAll]);

  const discoverModels = useCallback(async () => {
    if (!configRef.current || discoveringModels) return;
    const sessionId = sessionRef.current;
    setDiscoveringModels(true);
    setBanner(null);
    try {
      const { payload } = buildPoolPayload(configRef.current, savedConfigRef.current, poolModelsRef.current);
      const reply = await callApi({ action: 'discoverSubscription', config: payload as unknown as Record<string, unknown> });
      if (sessionRef.current !== sessionId || !openRef.current) return;
      if (Array.isArray(reply.models)) {
        const nextModels = reply.models.map(m => ({ ...m }));
        poolModelsRef.current = nextModels;
        setPoolModels(nextModels);
        scheduleSave(0);
      }
      refreshAgentModels();
    } catch (e) {
      if (sessionRef.current !== sessionId || !openRef.current) return;
      setBanner({ type: 'error', text: `读取模型失败：${errorText(e)}` });
    } finally {
      if (sessionRef.current === sessionId) setDiscoveringModels(false);
    }
  }, [callApi, discoveringModels, scheduleSave]);

  // ---- Reset credits actions ------------------------------------------------

  const toggleResetPanel = useCallback(async (recordId: string) => {
    const current = resetPanels.get(recordId);
    if (current?.open) {
      setResetPanels(prev => {
        const next = new Map(prev);
        next.set(recordId, { ...current, open: false, confirmId: undefined });
        return next;
      });
      return;
    }
    setResetPanels(prev => {
      const next = new Map(prev);
      next.set(recordId, { ...(current || {}), open: true, loading: true, error: undefined, message: undefined });
      return next;
    });
    try {
      const reply = await callApi({ action: 'resetCredits', recordId });
      if (!openRef.current) return;
      const items = reply.resetCredits?.credits || [];
      if (Array.isArray(reply.rules)) {
        setResetRules(prev => {
          const next = new Map(prev);
          for (const key of [...next.keys()]) {
            if (key.startsWith(`${recordId}:`)) next.delete(key);
          }
          for (const rule of reply.rules || []) {
            if (rule?.recordId && rule?.creditId) next.set(`${rule.recordId}:${rule.creditId}`, rule);
          }
          return next;
        });
      }
      setResetPanels(prev => {
        const next = new Map(prev);
        next.set(recordId, { open: true, loading: false, items });
        return next;
      });
    } catch (e) {
      if (!openRef.current) return;
      setResetPanels(prev => {
        const next = new Map(prev);
        next.set(recordId, { open: true, loading: false, error: errorText(e) });
        return next;
      });
    }
  }, [callApi, resetPanels]);

  const consumeResetCard = useCallback(async (recordId: string, creditId: string) => {
    const key = `${recordId}:${creditId}`;
    let redeemRequestId = redeemIdsRef.current.get(key);
    if (!redeemRequestId) {
      redeemRequestId = crypto.randomUUID();
      redeemIdsRef.current.set(key, redeemRequestId);
    }
    setResetPanels(prev => {
      const next = new Map(prev);
      const cur = prev.get(recordId) || { open: true, loading: false };
      next.set(recordId, { ...cur, consumingId: creditId, confirmId: undefined, message: undefined });
      return next;
    });
    try {
      const reply = await callApi({ action: 'consumeResetCredit', recordId, creditId, redeemRequestId });
      if (!openRef.current) return;
      const code = reply.outcome?.code;
      if (!code || code === 'ok' || code === 'redeemed' || code === 'applied') {
        redeemIdsRef.current.delete(key);
        setResetPanels(prev => {
          const next = new Map(prev);
          const cur = prev.get(recordId) || { open: true, loading: false };
          next.set(recordId, { ...cur, consumingId: undefined, message: '已使用重置卡，正在刷新额度…', messageType: 'info' });
          return next;
        });
        void fetchUsage(recordId, sessionRef.current);
        const refreshed = await callApi({ action: 'resetCredits', recordId }).catch(() => null);
        if (refreshed && openRef.current) {
          setResetPanels(prev => {
            const next = new Map(prev);
            const cur = prev.get(recordId) || { open: true, loading: false };
            next.set(recordId, { ...cur, items: refreshed.resetCredits?.credits || [] });
            return next;
          });
        }
      } else {
        if (code === 'already_redeemed' || code === 'no_credit') redeemIdsRef.current.delete(key);
        setResetPanels(prev => {
          const next = new Map(prev);
          const cur = prev.get(recordId) || { open: true, loading: false };
          next.set(recordId, { ...cur, consumingId: undefined, message: resetRejectionMessage(code), messageType: 'error' });
          return next;
        });
      }
    } catch (e) {
      if (!openRef.current) return;
      setResetPanels(prev => {
        const next = new Map(prev);
        const cur = prev.get(recordId) || { open: true, loading: false };
        next.set(recordId, { ...cur, consumingId: undefined, message: errorText(e), messageType: 'error' });
        return next;
      });
    }
  }, [callApi, fetchUsage]);

  const updateResetRule = useCallback((
    recordId: string,
    card: ResetCreditItem,
    patch: { onShortExhausted?: boolean; onLongExhausted?: boolean },
  ) => {
    if (!card.id) return Promise.resolve();
    const key = `${recordId}:${card.id}`;
    const prevQueue = resetRuleQueuesRef.current.get(key) ?? Promise.resolve();
    const run = prevQueue.catch(() => {}).then(async () => {
      const current = resetRulesRef.current.get(key);
      const onShortExhausted = patch.onShortExhausted ?? !!current?.onShortExhausted;
      const onLongExhausted = patch.onLongExhausted ?? !!current?.onLongExhausted;
      try {
        const reply = await callApi({
          action: 'setResetCreditRule',
          recordId,
          creditId: card.id!,
          expiresAt: card.expires_at ?? null,
          onShortExhausted,
          onLongExhausted,
        });
        if (!openRef.current) return;
        setResetRules(prev => {
          const next = new Map(prev);
          if (Array.isArray(reply.rules)) {
            for (const k of [...next.keys()]) {
              if (k.startsWith(`${recordId}:`)) next.delete(k);
            }
            for (const rule of reply.rules) {
              if (rule?.recordId && rule?.creditId) next.set(`${rule.recordId}:${rule.creditId}`, rule);
            }
          } else if (!onShortExhausted && !onLongExhausted) {
            next.delete(key);
          } else {
            next.set(key, {
              recordId,
              creditId: card.id!,
              expiresAt: card.expires_at ?? null,
              onShortExhausted,
              onLongExhausted,
            });
          }
          resetRulesRef.current = next;
          return next;
        });
      } catch (e) {
        if (!openRef.current) return;
        setBanner({ type: 'error', text: `保存重置卡规则失败：${errorText(e)}` });
      }
    }).finally(() => {
      if (resetRuleQueuesRef.current.get(key) === run) resetRuleQueuesRef.current.delete(key);
    });
    resetRuleQueuesRef.current.set(key, run);
    return run;
  }, [callApi]);

  // ---- Model assignment helpers ---------------------------------------------

  const activeModelTargets = useMemo(
    () => (modelTargets ?? []).filter(id => byId.has(id)),
    [byId, modelTargets],
  );

  const accountModelCount = useCallback((recordId: string) => {
    if (!config) return 0;
    return poolModels.filter(m => modelSeats(m, config.modelAccounts, accounts).includes(recordId)).length;
  }, [accounts, config, poolModels]);

  const toggleModelForTargets = useCallback((modelId: string) => {
    if (!config) return;
    const targetIds = activeModelTargets;
    if (!targetIds.length) return;
    const model = poolModels.find(m => m.modelId === modelId);
    if (!model) return;
    const currentSeats = new Set(modelSeats(model, config.modelAccounts, accounts));
    const allHave = targetIds.every(id => currentSeats.has(id));
    if (allHave) targetIds.forEach(id => currentSeats.delete(id));
    else targetIds.forEach(id => currentSeats.add(id));

    const nextVisible = currentSeats.size > 0;
    const allIds = accounts.map(a => a.recordId);
    const allSelected = nextVisible && allIds.length > 0 && allIds.every(id => currentSeats.has(id));

    updatePoolModels(prev => prev.map(m => m.modelId === modelId ? { ...m, visible: nextVisible } : m));
    mutateConfig(draft => {
      if (!nextVisible || allSelected) delete draft.modelAccounts[modelId];
      else draft.modelAccounts[modelId] = allIds.filter(id => currentSeats.has(id));
    }, 0);
  }, [accounts, activeModelTargets, config, mutateConfig, poolModels, updatePoolModels]);

  const restrictModelToTargets = useCallback((modelId: string) => {
    const targetIds = activeModelTargets;
    if (!targetIds.length) return;
    const allIds = accounts.map(a => a.recordId);
    const allSelected = allIds.length > 0 && allIds.every(id => targetIds.includes(id));
    updatePoolModels(prev => prev.map(m => m.modelId === modelId ? { ...m, visible: true } : m));
    mutateConfig(draft => {
      if (allSelected) delete draft.modelAccounts[modelId];
      else draft.modelAccounts[modelId] = [...targetIds];
    }, 0);
  }, [accounts, activeModelTargets, mutateConfig, updatePoolModels]);

  // ---- Drag & Drop + Move + Keyboard ----------------------------------------

  const applyMove = useCallback((recordId: string, target: PoolFallback) => {
    mutateConfig(draft => {
      placeAccount(draft, recordId, target);
    }, 0);
    setMoveMenu(null);
  }, [mutateConfig]);

  const onDropGap = useCallback((gapIndex: number, e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
    const payload = dragRef.current;
    dragRef.current = null;
    if (!payload) return;
    mutateConfig(draft => {
      if (payload.kind === 'account') {
        const currentIdx = draft.poolSlots.findIndex(s => s.kind === 'account' && s.recordId === payload.id);
        const adjusted = currentIdx !== -1 && currentIdx < gapIndex ? gapIndex - 1 : gapIndex;
        placeAccount(draft, payload.id, { kind: 'position', index: adjusted });
      } else {
        const fromIdx = draft.poolSlots.findIndex(s => s.kind === 'group' && s.id === payload.groupId);
        if (fromIdx === -1) return;
        const targetIdx = fromIdx < gapIndex ? gapIndex - 1 : gapIndex;
        movePoolSlot(draft, fromIdx, Math.max(0, Math.min(targetIdx, draft.poolSlots.length - 1)));
      }
    }, 0);
  }, [mutateConfig]);

  const onDropGroup = useCallback((groupId: string, e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
    const payload = dragRef.current;
    dragRef.current = null;
    if (!payload || payload.kind !== 'account') return;
    mutateConfig(draft => {
      placeAccount(draft, payload.id, { kind: 'group', groupId });
    }, 0);
  }, [mutateConfig]);

  const onDropUnassigned = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverKey(null);
    const payload = dragRef.current;
    dragRef.current = null;
    if (!payload || payload.kind !== 'account') return;
    mutateConfig(draft => {
      placeAccount(draft, payload.id, { kind: 'leave' });
    }, 0);
  }, [mutateConfig]);

  const onAccountKeyDown = useCallback((recordId: string, e: ReactKeyboardEvent) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    if (!config) return;
    const idx = config.poolSlots.findIndex(s => s.kind === 'account' && s.recordId === recordId);
    if (idx === -1) return;
    const nextIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
    if (nextIdx < 0 || nextIdx >= config.poolSlots.length) return;
    e.preventDefault();
    mutateConfig(draft => {
      movePoolSlot(draft, idx, nextIdx);
    }, 0);
  }, [config, mutateConfig]);

  const openMoveMenu = useCallback((recordId: string, buttonEl: HTMLElement) => {
    const rect = buttonEl.getBoundingClientRect();
    const menuWidth = 190;
    const left = Math.max(10, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 10));
    const top = Math.min(rect.bottom + 6, window.innerHeight - 240);
    setMoveMenu({ recordId, left, top });
  }, []);

  // ---- Import handlers ------------------------------------------------------

  const handleSelectFiles = useCallback(async (files: FileList | null) => {
    if (!files?.length) return;
    const items: BatchImportItem[] = [];
    for (const file of Array.from(files)) {
      const text = await file.text();
      let state: BatchImportItem['state'] = 'pending';
      let message: string | undefined;
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          state = 'error';
          message = 'JSON 顶层必须是对象';
        }
      } catch {
        state = 'error';
        message = '不是有效的 JSON 文件';
      }
      items.push({ id: `${file.name}:${file.size}:${Math.random()}`, name: file.name, contents: text, state, message });
    }
    setBatchItems(items);
    if (items.length === 1 && items[0].state === 'pending') {
      setImportJson(items[0].contents);
    }
  }, []);

  const runImport = useCallback(async () => {
    if (importing) return;
    setBanner(null);
    if (batchItems.length > 0) {
      const candidates = batchItems.filter(item => item.state === 'pending' || item.state === 'error');
      if (!candidates.length) return;
      setImporting(true);
      let okCount = 0;
      const updated = [...batchItems];
      for (let i = 0; i < updated.length; i += 1) {
        const item = updated[i];
        if (item.state === 'ok') continue;
        try {
          JSON.parse(item.contents);
        } catch {
          updated[i] = { ...item, state: 'error', message: 'JSON 格式错误' };
          setBatchItems([...updated]);
          continue;
        }
        updated[i] = { ...item, state: 'running', message: '导入中…' };
        setBatchItems([...updated]);
        try {
          await callApi({ action: 'import', authContents: item.contents });
          updated[i] = { ...item, state: 'ok', message: '已导入' };
          okCount += 1;
        } catch (e) {
          updated[i] = { ...item, state: 'error', message: errorText(e) };
        }
        setBatchItems([...updated]);
      }
      setImporting(false);
      if (okCount > 0) refreshAgentModels();
      const remaining = updated.filter(item => item.state !== 'ok');
      if (!remaining.length) {
        setBatchItems([]);
        setImportJson('');
        setView('list');
        await loadAll(true);
        setBanner({ type: 'info', text: `已成功导入 ${okCount} 个账户。` });
      } else {
        setBatchItems(remaining);
        setBanner({ type: 'error', text: `已导入 ${okCount} 个，仍有 ${remaining.length} 个失败，可修正后重试。` });
      }
      return;
    }

    const trimmed = importJson.trim();
    if (!trimmed) {
      setBanner({ type: 'error', text: '请先选择 auth.json 文件或粘贴 JSON 内容。' });
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error();
    } catch {
      setBanner({ type: 'error', text: '粘贴的内容不是合法的 JSON 对象。' });
      return;
    }
    setImporting(true);
    try {
      await callApi({ action: 'import', authContents: trimmed });
      setImportJson('');
      setView('list');
      refreshAgentModels();
      await loadAll(true);
      setBanner({ type: 'info', text: '已导入账户。' });
    } catch (e) {
      setBanner({ type: 'error', text: `导入失败：${errorText(e)}` });
    } finally {
      setImporting(false);
    }
  }, [batchItems, callApi, importJson, importing, loadAll]);

  // ---- Derived layout -------------------------------------------------------

  const unassignedIds = useMemo(() => {
    if (!config) return accounts.map(a => a.recordId);
    const assigned = new Set(config.accountOrder);
    return accounts.map(a => a.recordId).filter(id => !assigned.has(id));
  }, [accounts, config]);

  const ghosts = useMemo(() => {
    if (!config) return { positions: new Map<number, TemporaryGhost[]>(), groups: new Map<string, TemporaryGhost[]>(), unassigned: [] as TemporaryGhost[] };
    return temporaryGhostState(config, byId);
  }, [byId, config]);

  const nextSummary = useMemo(() => {
    if (!config) return { text: '' };
    return poolNextSummary(config, accounts, poolModels, usageMap, poolStates);
  }, [accounts, config, poolModels, poolStates, usageMap]);

  if (!open) return null;

  // ---- Render account row ---------------------------------------------------

  const renderAccountRow = (recordId: string, slotNum?: number) => {
    const account = byId.get(recordId);
    if (!account || !config) return null;
    const { realName, alias, displayName, secondary } = accountDisplay(account);
    const usage = usageMap.get(recordId);
    const pair = accountWindowPair(usage?.usage);
    const routing = poolRoutingInfo(recordId, config, usageMap, poolStates);
    const health = poolHealthItems(recordId, poolStates);
    const astra = astraMap.get(recordId);
    const isExpanded = expandedIds.has(recordId);
    const isTemp = isPoolTemporary(config, recordId);
    const tempRule = config.accountTemporary[recordId];
    const reserve = config.accountReserves[recordId];
    const resetPanel = resetPanels.get(recordId);
    const credits = creditsText(usage?.usage?.credits);
    const resetInfo = resetCount(usage?.usage);
    const armedCount = accountArmedCount(recordId, resetRules);
    const tempHint = temporaryHintText(recordId, tempRule, config, usageMap);
    const modelCount = accountModelCount(recordId);

    const toggleExpand = () => {
      setExpandedIds(prev => {
        const next = new Set(prev);
        if (next.has(recordId)) next.delete(recordId);
        else next.add(recordId);
        return next;
      });
    };

    const updateReserve = (field: 'shortTermPercent' | 'longTermPercent', raw: string) => {
      const value = parseOptionalNumber(raw, 0, 100);
      mutateConfig(draft => {
        const cur = { ...(draft.accountReserves[recordId] || {}) };
        if (value == null) delete cur[field];
        else cur[field] = value;
        if (cur.shortTermPercent == null && cur.longTermPercent == null) delete draft.accountReserves[recordId];
        else draft.accountReserves[recordId] = cur;
      }, 600);
    };

    const updateTempRule = (patch: Partial<AccountTemporaryRule>, delayMs = 600) => {
      mutateConfig(draft => {
        const cur = draft.accountTemporary[recordId] || { fallback: accountOrigin(draft, recordId) };
        draft.accountTemporary[recordId] = { ...cur, ...patch };
      }, delayMs);
    };

    return (
      <div
        key={recordId}
        className="aam-acc-row"
        data-open={isExpanded}
        draggable={editingAccountId !== recordId}
        tabIndex={0}
        onKeyDown={e => onAccountKeyDown(recordId, e)}
        onDragStart={e => {
          dragRef.current = { kind: 'account', id: recordId };
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', recordId);
        }}
        onDragEnd={() => { dragRef.current = null; setDragOverKey(null); }}
      >
        <div
          className="aam-acc-line"
          onClick={e => {
            if ((e.target as HTMLElement).closest('button, input, label')) return;
            toggleExpand();
          }}
        >
          <div className="aam-acc-lead">
            <span className="aam-acc-chev"><Icon name="chevron-right" size={14} /></span>
            {slotNum != null && <span className="aam-slot-num">#{slotNum}</span>}
          </div>

          <div className="aam-acc-main">
            {editingAccountId === recordId ? (
              <div className="aam-inline-edit" onClick={e => e.stopPropagation()}>
                <input
                  className="aam-input"
                  value={editingAccountAlias}
                  placeholder={realName}
                  maxLength={80}
                  autoFocus
                  onChange={e => setEditingAccountAlias(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') void commitRenameAccount(recordId);
                    else if (e.key === 'Escape') setEditingAccountId(null);
                  }}
                />
                <button type="button" className="aam-btn aam-btn-compact aam-btn-primary" onClick={() => void commitRenameAccount(recordId)}>保存</button>
                <button type="button" className="aam-btn aam-btn-compact" onClick={() => setEditingAccountId(null)}>取消</button>
              </div>
            ) : (
              <div className="aam-acc-name-line">
                <span className="aam-acc-name">{displayName}</span>
                {alias && <span className="aam-acc-real">({realName})</span>}
                <button
                  type="button"
                  className="aam-icon-btn"
                  title="修改别名"
                  aria-label="修改别名"
                  onClick={e => {
                    e.stopPropagation();
                    setEditingAccountId(recordId);
                    setEditingAccountAlias(alias);
                  }}
                >
                  <Icon name="pencil" size={13} />
                </button>
                {account.active && <span className="aam-badge" data-kind="active">当前账户</span>}
                {isTemp && (
                  <span className="aam-badge" data-kind="temporary">
                    临时 → {fallbackLabel(config, tempRule?.fallback, true)}
                  </span>
                )}
              </div>
            )}
            <div className="aam-acc-meta">
              {secondary && <span>{secondary} ·</span>}
              {account.plan && <span>{account.plan} ·</span>}
              <span>{routing.text}</span>
            </div>
          </div>

          <div className="aam-meters">
            {!usage || usage.status === 'loading' ? (
              <span className="aam-meter-status"><LoadingIndicator size="inline" label="读取额度" /></span>
            ) : usage.status === 'error' ? (
              <span className="aam-meter-status" title={usage.message}>额度读取失败</span>
            ) : (
              <>
                <QuotaChip label="5h" remaining={pair.short?.remaining ?? null} resetAt={pair.short?.resetAt} />
                <QuotaChip label="周" remaining={pair.long?.remaining ?? null} resetAt={pair.long?.resetAt} />
              </>
            )}
          </div>

          <div className="aam-acc-actions" onClick={e => e.stopPropagation()}>
            <button
              type="button"
              className="aam-btn aam-btn-compact"
              title="设置此账户可用模型"
              onClick={() => {
                setModelTargets([recordId]);
                setModelPickerOpen(true);
              }}
            >
              模型 {modelCount}
            </button>
            <button
              type="button"
              className="aam-btn aam-btn-compact"
              onClick={e => openMoveMenu(recordId, e.currentTarget)}
            >
              移动
            </button>
            <button
              type="button"
              className="aam-icon-btn"
              title="Astra 快测（top_p 与 1 秒静音）"
              aria-label="Astra 快测"
              disabled={astra?.busy}
              onClick={() => void runAstraSingle(recordId, false)}
            >
              {astra?.busy ? <LoadingIndicator size="inline" label="快测中" /> : <BoltIcon size={14} />}
            </button>
            <button
              type="button"
              className="aam-icon-btn"
              title="刷新额度"
              aria-label="刷新额度"
              disabled={usage?.status === 'loading'}
              onClick={() => void fetchUsage(recordId, sessionRef.current)}
            >
              <Icon name="refresh-cw" size={14} />
            </button>
            {deleteConfirmId === recordId ? (
              <>
                <button
                  type="button"
                  className="aam-btn aam-btn-compact aam-btn-danger"
                  disabled={deletingId === recordId}
                  onClick={() => void confirmDeleteAccount(recordId)}
                >
                  {deletingId === recordId ? '删除中…' : '确认删除'}
                </button>
                <button
                  type="button"
                  className="aam-btn aam-btn-compact"
                  onClick={() => setDeleteConfirmId(null)}
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                className="aam-icon-btn is-danger"
                title={account.active ? '当前登录账户不可删除' : '删除账户'}
                aria-label="删除账户"
                disabled={!!account.active}
                onClick={() => setDeleteConfirmId(recordId)}
              >
                <Icon name="trash" size={14} />
              </button>
            )}
          </div>
        </div>

        {astra && (
          <div className="aam-astra-line" data-warn={astra.warn ? 'true' : undefined}>
            Astra 快测：{astra.text}{astra.time ? `（${astra.time}）` : ''}
          </div>
        )}

        {isExpanded && (
          <div className="aam-detail">
            <div className="aam-detail-grid">
              {/* Left card: Reserve + Credits & Reset Cards + Health */}
              <div className="aam-detail-card">
                <div className="aam-detail-head">
                  <h4 className="aam-detail-title">保留额度</h4>
                  <span className="aam-detail-meta">
                    {reserve?.shortTermPercent != null || reserve?.longTermPercent != null
                      ? `低于阈值时跳过此账户`
                      : '未设置'}
                  </span>
                </div>
                <div className="aam-field-grid">
                  <label className="aam-field-inline">
                    <span>5h 保留</span>
                    <span className="aam-field-unit-wrap">
                      <input
                        className="aam-input aam-input-num"
                        type="number"
                        min={0}
                        max={100}
                        placeholder="0"
                        value={reserve?.shortTermPercent ?? ''}
                        onChange={e => updateReserve('shortTermPercent', e.target.value)}
                      />
                      <span className="aam-field-unit">%</span>
                    </span>
                  </label>
                  <label className="aam-field-inline">
                    <span>周保留</span>
                    <span className="aam-field-unit-wrap">
                      <input
                        className="aam-input aam-input-num"
                        type="number"
                        min={0}
                        max={100}
                        placeholder="0"
                        value={reserve?.longTermPercent ?? ''}
                        onChange={e => updateReserve('longTermPercent', e.target.value)}
                      />
                      <span className="aam-field-unit">%</span>
                    </span>
                  </label>
                </div>

                <div className="aam-detail-head">
                  <h4 className="aam-detail-title">余额与重置卡</h4>
                  {armedCount > 0 && <span className="aam-badge">已设自动使用 · {armedCount}</span>}
                </div>
                <div className="aam-extras-row">
                  <span>余额：{credits || '无'}</span>
                  <button
                    type="button"
                    className="aam-btn aam-btn-compact"
                    aria-expanded={!!resetPanel?.open}
                    onClick={() => void toggleResetPanel(recordId)}
                  >
                    重置卡{resetInfo ? ` ${resetInfo.count} 张` : ''}
                  </button>
                </div>

                {resetPanel?.open && (
                  <div className="aam-reset-panel">
                    {resetPanel.loading && <LoadingIndicator size="inline" label="读取重置卡" />}
                    {resetPanel.error && <div className="aam-banner" data-type="error">{resetPanel.error}</div>}
                    {resetPanel.message && (
                      <div className="aam-banner" data-type={resetPanel.messageType === 'error' ? 'error' : 'info'}>
                        {resetPanel.message}
                      </div>
                    )}
                    {!resetPanel.loading && !resetPanel.error && (!resetPanel.items || resetPanel.items.length === 0) && (
                      <p className="aam-note">当前没有可用的重置卡。</p>
                    )}
                    {(resetPanel.items || []).map((card, idx) => {
                      const cardId = card.id || String(idx);
                      const ruleKey = `${recordId}:${cardId}`;
                      const rule = resetRules.get(ruleKey);
                      const isConsuming = resetPanel.consumingId === cardId;
                      const isConfirming = resetPanel.confirmId === cardId;
                      const expiryText = card.expires_at ? formatUtc8DateTime(
                        typeof card.expires_at === 'number' && card.expires_at < 1e11 ? card.expires_at * 1000 : card.expires_at,
                      ) : '';
                      const fallbackHint = formatForceBeforeExpiry(card.expires_at);
                      const usable = card.status === 'available' || !card.status;
                      return (
                        <div className="aam-reset-card" key={cardId}>
                          <div className="aam-reset-item">
                            <div>
                              <strong>{card.title || '额度重置卡'}</strong>
                              <small>
                                {card.status && card.status !== 'available' ? `状态：${card.status}` : '可用'}
                                {expiryText ? ` · 到期 ${expiryText}` : ''}
                              </small>
                            </div>
                            {usable && card.id && (
                              <div className="aam-acc-actions">
                                {isConfirming ? (
                                  <>
                                    <button
                                      type="button"
                                      className="aam-btn aam-btn-compact aam-btn-primary"
                                      disabled={isConsuming}
                                      onClick={() => void consumeResetCard(recordId, card.id!)}
                                    >
                                      确认使用
                                    </button>
                                    <button
                                      type="button"
                                      className="aam-btn aam-btn-compact"
                                      onClick={() => setResetPanels(prev => {
                                        const next = new Map(prev);
                                        const cur = prev.get(recordId);
                                        if (cur) next.set(recordId, { ...cur, confirmId: undefined });
                                        return next;
                                      })}
                                    >
                                      取消
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    className="aam-btn aam-btn-compact"
                                    disabled={isConsuming}
                                    onClick={() => setResetPanels(prev => {
                                      const next = new Map(prev);
                                      const cur = prev.get(recordId);
                                      if (cur) next.set(recordId, { ...cur, confirmId: cardId });
                                      return next;
                                    })}
                                  >
                                    {isConsuming ? '使用中…' : '使用'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          {usable && card.id && (
                            <>
                              <div className="aam-reset-auto">
                                <span className="aam-switch-row">
                                  <Switch
                                    small
                                    checked={!!rule?.onShortExhausted}
                                    label="5h 耗尽自动用"
                                    onChange={checked => void updateResetRule(recordId, card, { onShortExhausted: checked })}
                                  />
                                  <span>5h 耗尽自动用</span>
                                </span>
                                <span className="aam-switch-row">
                                  <Switch
                                    small
                                    checked={!!rule?.onLongExhausted}
                                    label="周额度耗尽自动用"
                                    onChange={checked => void updateResetRule(recordId, card, { onLongExhausted: checked })}
                                  />
                                  <span>周额度耗尽自动用</span>
                                </span>
                              </div>
                              {(rule?.onShortExhausted || rule?.onLongExhausted) && fallbackHint && (
                                <div className="aam-reset-auto-meta">
                                  到期前 5 分钟兜底自动使用：{fallbackHint}（UTC+8）
                                </div>
                              )}
                              {rule?.lastMessage && (
                                <div className="aam-reset-auto-meta">上次记录：{rule.lastMessage}</div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {health.length > 0 && (
                  <div className="aam-health-list">
                    {health.map((item, idx) => (
                      <span key={idx} className="aam-health-chip" data-kind={item.kind}>{item.text}</span>
                    ))}
                  </div>
                )}
              </div>

              {/* Right card: Temporary Join Rule */}
              <div className="aam-detail-card">
                <div className="aam-detail-head">
                  <h4 className="aam-detail-title">临时加入</h4>
                  <Switch
                    small
                    tone="tertiary"
                    checked={isTemp}
                    label="启用临时加入"
                    onChange={checked => {
                      mutateConfig(draft => {
                        if (checked) {
                          draft.accountTemporary[recordId] = { fallback: accountOrigin(draft, recordId) };
                        } else {
                          const existing = draft.accountTemporary[recordId];
                          if (existing?.fallback) placeAccount(draft, recordId, existing.fallback);
                          delete draft.accountTemporary[recordId];
                        }
                      }, 0);
                    }}
                  />
                </div>

                {!isTemp ? (
                  <p className="aam-note">
                    开启后记录当前所在位置，随后可将该账户拖到任意顺位或小组；满足下方退出条件时自动回到原位置。
                  </p>
                ) : (
                  <>
                    <div className="aam-temp-banner">
                      {hasTemporaryCondition(tempRule)
                        ? tempHint
                        : `原位置：${fallbackLabel(config, tempRule?.fallback)} · 请至少设置一项退出条件，否则此次临时调整暂不生效。`}
                    </div>

                    <div className="aam-field-grid">
                      <label className="aam-field-inline">
                        <span>5h 本次用 ≥</span>
                        <span className="aam-field-unit-wrap">
                          <input
                            className="aam-input aam-input-num"
                            type="number"
                            min={1}
                            max={100}
                            value={tempRule?.shortTermPercent ?? ''}
                            onChange={e => updateTempRule({ shortTermPercent: parseOptionalNumber(e.target.value, 1, 100) })}
                          />
                          <span className="aam-field-unit">%</span>
                        </span>
                      </label>
                      <label className="aam-field-inline">
                        <span>5h 剩余 ≤</span>
                        <span className="aam-field-unit-wrap">
                          <input
                            className="aam-input aam-input-num"
                            type="number"
                            min={0}
                            max={100}
                            value={tempRule?.shortRemainingPercent ?? ''}
                            onChange={e => updateTempRule({ shortRemainingPercent: parseOptionalNumber(e.target.value, 0, 100) })}
                          />
                          <span className="aam-field-unit">%</span>
                        </span>
                      </label>
                      <label className="aam-field-inline">
                        <span>周本次用 ≥</span>
                        <span className="aam-field-unit-wrap">
                          <input
                            className="aam-input aam-input-num"
                            type="number"
                            min={1}
                            max={100}
                            value={tempRule?.longTermPercent ?? ''}
                            onChange={e => updateTempRule({ longTermPercent: parseOptionalNumber(e.target.value, 1, 100) })}
                          />
                          <span className="aam-field-unit">%</span>
                        </span>
                      </label>
                      <label className="aam-field-inline">
                        <span>周剩余 ≤</span>
                        <span className="aam-field-unit-wrap">
                          <input
                            className="aam-input aam-input-num"
                            type="number"
                            min={0}
                            max={100}
                            value={tempRule?.weeklyRemainingPercent ?? ''}
                            onChange={e => updateTempRule({ weeklyRemainingPercent: parseOptionalNumber(e.target.value, 0, 100) })}
                          />
                          <span className="aam-field-unit">%</span>
                        </span>
                      </label>
                      <label className="aam-field-inline">
                        <span>限时</span>
                        <span className="aam-field-unit-wrap">
                          <input
                            className="aam-input aam-input-num"
                            type="number"
                            min={1}
                            max={43200}
                            value={tempRule?.durationMinutes ?? ''}
                            onChange={e => updateTempRule({ durationMinutes: parseOptionalNumber(e.target.value, 1, 43200) })}
                          />
                          <span className="aam-field-unit">分钟</span>
                        </span>
                      </label>
                    </div>

                    <div className="aam-preset-row">
                      <button
                        type="button"
                        className="aam-btn aam-btn-compact"
                        data-active={tempRule?.untilReset === 'short' ? 'true' : undefined}
                        onClick={() => updateTempRule({ untilReset: tempRule?.untilReset === 'short' ? null : 'short' }, 0)}
                      >
                        下次 5h 重置
                      </button>
                      <button
                        type="button"
                        className="aam-btn aam-btn-compact"
                        data-active={tempRule?.untilReset === 'long' ? 'true' : undefined}
                        onClick={() => updateTempRule({ untilReset: tempRule?.untilReset === 'long' ? null : 'long' }, 0)}
                      >
                        下次周重置
                      </button>
                      <span className="aam-switch-row" style={{ marginLeft: 'auto' }}>
                        <Switch
                          small
                          checked={!!tempRule?.autoJoin}
                          label="到点自动加入"
                          onChange={checked => updateTempRule({ autoJoin: checked }, 0)}
                        />
                        <span>自动加入</span>
                      </span>
                    </div>

                    <div className="aam-time-ranges">
                      <div className="aam-detail-head">
                        <span className="aam-detail-meta">每日时间段（UTC+8）</span>
                        <button
                          type="button"
                          className="aam-btn aam-btn-compact"
                          disabled={(tempRule?.timeRanges?.length || 0) >= 24}
                          onClick={() => {
                            const list = [...(tempRule?.timeRanges || []), { startMinutes: 9 * 60, endMinutes: 18 * 60 }];
                            updateTempRule({ timeRanges: list }, 0);
                          }}
                        >
                          + 添加时间段
                        </button>
                      </div>
                      {(tempRule?.timeRanges || []).map((range, idx) => (
                        <div className="aam-time-row" key={idx}>
                          <input
                            type="time"
                            className="aam-input"
                            value={minuteToTime(range.startMinutes) || '09:00'}
                            onChange={e => {
                              const mins = parseTimeMinutes(e.target.value);
                              if (mins == null) return;
                              const next = (tempRule?.timeRanges || []).map((r, i) => i === idx ? { ...r, startMinutes: mins } : r);
                              updateTempRule({ timeRanges: next }, 250);
                            }}
                          />
                          <span>至</span>
                          <input
                            type="time"
                            className="aam-input"
                            value={minuteToTime(range.endMinutes) || '18:00'}
                            onChange={e => {
                              const mins = parseTimeMinutes(e.target.value);
                              if (mins == null) return;
                              const next = (tempRule?.timeRanges || []).map((r, i) => i === idx ? { ...r, endMinutes: mins } : r);
                              updateTempRule({ timeRanges: next }, 250);
                            }}
                          />
                          <button
                            type="button"
                            className="aam-icon-btn is-danger"
                            aria-label="删除时间段"
                            onClick={() => {
                              const next = (tempRule?.timeRanges || []).filter((_, i) => i !== idx);
                              updateTempRule({ timeRanges: next }, 0);
                            }}
                          >
                            <Icon name="x" size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  // ---- Move dropdown portal -------------------------------------------------

  const moveMenuPortal = moveMenu && config && createPortal(
    <div
      ref={moveMenuRef}
      className="aam-move-menu"
      style={{ left: moveMenu.left, top: moveMenu.top }}
      role="menu"
    >
      <button type="button" onClick={() => applyMove(moveMenu.recordId, { kind: 'position', index: 0 })}>
        单独排在最前
      </button>
      <button type="button" onClick={() => applyMove(moveMenu.recordId, { kind: 'position', index: config.poolSlots.length })}>
        单独排在最后
      </button>
      {poolGroups(config).map(group => (
        <button
          key={group.id}
          type="button"
          disabled={group.members.includes(moveMenu.recordId)}
          onClick={() => applyMove(moveMenu.recordId, { kind: 'group', groupId: group.id })}
        >
          加入小组「{group.name}」
        </button>
      ))}
      <button
        type="button"
        disabled={!config.accountOrder.includes(moveMenu.recordId)}
        onClick={() => applyMove(moveMenu.recordId, { kind: 'leave' })}
      >
        移至未参与
      </button>
    </div>,
    document.body,
  );

  return createPortal(
    <div
      className="aam-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="账户管理"
      onMouseDown={e => { if (e.target === e.currentTarget) handleClose(); }}
    >
      <div className="aam-dialog">
        <header className="aam-header">
          <div className="aam-header-main">
            <div className="aam-title-row">
              <h2 className="aam-title">{view === 'import' ? '导入账户 (auth.json)' : '账户管理'}</h2>
              {savePill.kind !== 'idle' && (
                <span className="aam-save-pill" data-kind={savePill.kind}>{savePill.text}</span>
              )}
              {savePill.kind === 'error' && (
                <button type="button" className="aam-btn aam-btn-compact" onClick={() => void flushSave()}>
                  重试保存
                </button>
              )}
            </div>
            <p className="aam-subtitle">
              {view === 'import'
                ? '支持粘贴 auth.json 内容，或一次选择多个 JSON 文件批量导入。'
                : '管理 codex-plus 账户池顺位、自动分配小组、模型分配、保留额度、临时加入与重置卡。'}
            </p>
          </div>
          <div className="aam-header-actions">
            {view === 'list' && (
              <>
                <button
                  type="button"
                  className="aam-btn aam-btn-compact"
                  disabled={!accounts.length || batchAstraRunning}
                  onClick={() => void runAstraBatch()}
                >
                  <BoltIcon size={13} />
                  {batchAstraRunning ? `快测中 ${batchAstraDone}/${accounts.length}` : `Astra 快测 · ${accounts.length}`}
                </button>
                <button
                  type="button"
                  className="aam-btn aam-btn-compact"
                  disabled={loading}
                  onClick={() => void loadAll(true)}
                >
                  <Icon name="refresh-cw" size={13} />
                  刷新额度
                </button>
              </>
            )}
            <button type="button" className="aam-icon-btn" aria-label="关闭" onClick={handleClose}>
              <Icon name="x" size={18} />
            </button>
          </div>
        </header>

        <div className="aam-body">
          {banner && <div className="aam-banner" data-type={banner.type} role="alert">{banner.text}</div>}

          {view === 'import' ? (
            <div className="aam-import">
              <div className="aam-preset-row">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  multiple
                  hidden
                  onChange={e => { void handleSelectFiles(e.target.files); e.target.value = ''; }}
                />
                <button type="button" className="aam-btn aam-btn-tonal" onClick={() => fileInputRef.current?.click()}>
                  选择 auth.json 文件（可多选）
                </button>
                {batchItems.length > 0 && (
                  <button type="button" className="aam-btn aam-btn-compact" onClick={() => setBatchItems([])}>
                    清空已选文件
                  </button>
                )}
              </div>

              {batchItems.length > 0 ? (
                <div className="aam-batch-list">
                  {batchItems.map(item => (
                    <div className="aam-batch-row" key={item.id}>
                      <span className="aam-batch-name">{item.name}</span>
                      <span className="aam-batch-status" data-state={item.state}>
                        {item.message || (item.state === 'pending' ? '待导入' : item.state === 'running' ? '导入中…' : '已导入')}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <textarea
                  placeholder="在此粘贴 auth.json 的完整 JSON 内容…"
                  value={importJson}
                  onChange={e => setImportJson(e.target.value)}
                />
              )}

              <div className="aam-preset-row">
                <button
                  type="button"
                  className="aam-btn aam-btn-primary"
                  disabled={importing}
                  onClick={() => void runImport()}
                >
                  {importing ? '导入中…' : batchItems.length > 0 ? `开始批量导入 (${batchItems.length})` : '导入账户'}
                </button>
                <button type="button" className="aam-btn" disabled={importing} onClick={() => setView('list')}>
                  返回
                </button>
              </div>
            </div>
          ) : loading && !config ? (
            <div className="aam-empty"><LoadingIndicator size="inline" label="读取账户" /></div>
          ) : !config ? (
            <div className="aam-empty">未能连接到 codex-plus 账户管理服务，请确认 codex-plus 已升级并正在运行。</div>
          ) : (
            <>
              {/* Pool Master Bar */}
              <section className="aam-pool-bar">
                <div className="aam-pool-bar-top">
                  <div className="aam-pool-bar-left">
                    <Switch
                      checked={config.enabled}
                      label="启用聚合 Codex 账户池"
                      onChange={checked => mutateConfig(draft => { draft.enabled = checked; }, 0)}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="aam-pool-master">聚合 Codex 账户池</div>
                      <div className="aam-pool-next">
                        {nextSummary.text}
                        {nextSummary.highlight && <strong>{nextSummary.highlight}</strong>}
                        {nextSummary.suffix || ''}
                      </div>
                    </div>
                  </div>
                  <div className="aam-pool-actions">
                    <button
                      type="button"
                      className="aam-btn aam-btn-compact"
                      onClick={() => mutateConfig(draft => { createPoolGroup(draft); }, 0)}
                    >
                      <Icon name="plus" size={13} />
                      新建小组
                    </button>
                    <button
                      type="button"
                      className="aam-btn aam-btn-compact"
                      aria-expanded={modelPickerOpen}
                      onClick={() => {
                        if (!modelPickerOpen && modelTargets === null) {
                          setModelTargets(accounts.map(a => a.recordId));
                        }
                        setModelPickerOpen(v => !v);
                      }}
                    >
                      模型
                    </button>
                    <button
                      type="button"
                      className="aam-btn aam-btn-compact"
                      aria-expanded={advancedOpen}
                      onClick={() => setAdvancedOpen(v => !v)}
                    >
                      高级
                    </button>
                  </div>
                </div>

                {/* Model Picker Subpanel */}
                {modelPickerOpen && (
                  <div className="aam-subpanel">
                    <div className="aam-subpanel-head">
                      <span>按账户分配可用模型（已选 {activeModelTargets.length} / {accounts.length} 个账户）</span>
                      <div className="aam-acc-actions">
                        <button type="button" className="aam-btn aam-btn-compact" onClick={() => setModelTargets(accounts.map(a => a.recordId))}>全选</button>
                        <button type="button" className="aam-btn aam-btn-compact" onClick={() => setModelTargets([])}>清空选择</button>
                        <button
                          type="button"
                          className="aam-btn aam-btn-compact aam-btn-tonal"
                          disabled={discoveringModels}
                          onClick={() => void discoverModels()}
                        >
                          {discoveringModels ? '读取中…' : '读取模型'}
                        </button>
                      </div>
                    </div>

                    <div className="aam-model-seats">
                      {accounts.map(acc => {
                        const checked = activeModelTargets.includes(acc.recordId);
                        return (
                          <label className="aam-seat-chip" key={acc.recordId}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setModelTargets(prev => {
                                  const base = (prev ?? []).filter(id => byId.has(id));
                                  return base.includes(acc.recordId)
                                    ? base.filter(id => id !== acc.recordId)
                                    : [...base, acc.recordId];
                                });
                              }}
                            />
                            <span>{accountDisplay(acc).displayName}</span>
                          </label>
                        );
                      })}
                    </div>

                    {poolModels.length === 0 ? (
                      <p className="aam-note">尚未读取到模型列表，请点击右上角「读取模型」。</p>
                    ) : (
                      <div className="aam-models-list">
                        {poolModels.map(model => {
                          const seats = modelSeats(model, config.modelAccounts, accounts);
                          const hitCount = activeModelTargets.filter(id => seats.includes(id)).length;
                          const allHit = activeModelTargets.length > 0 && hitCount === activeModelTargets.length;
                          const indeterminate = hitCount > 0 && hitCount < activeModelTargets.length;
                          const summary = !model.visible || seats.length === 0
                            ? '未启用'
                            : seats.length === accounts.length
                              ? '全部账户可用'
                              : `${seats.length} 个账户可用`;
                          return (
                            <div className="aam-model-row" key={model.modelId}>
                              <TriCheckbox
                                checked={allHit}
                                indeterminate={indeterminate}
                                disabled={!activeModelTargets.length}
                                label={`切换模型 ${model.modelId}`}
                                onChange={() => toggleModelForTargets(model.modelId)}
                              />
                              <div className="aam-model-info" onClick={activeModelTargets.length ? () => toggleModelForTargets(model.modelId) : undefined}>
                                <span className="aam-model-id">{model.modelId}</span>
                                <span className="aam-model-summary">{summary}</span>
                              </div>
                              <input
                                className="aam-input"
                                placeholder="全局别名（可选）"
                                value={model.displayName || ''}
                                onChange={e => {
                                  const nextName = e.target.value;
                                  updatePoolModels(prev => prev.map(m => m.modelId === model.modelId ? { ...m, displayName: nextName } : m));
                                  scheduleSave(600);
                                }}
                              />
                              <button
                                type="button"
                                className="aam-btn aam-btn-compact"
                                disabled={!activeModelTargets.length}
                                onClick={() => restrictModelToTargets(model.modelId)}
                              >
                                仅限所选
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Advanced Subpanel */}
                {advancedOpen && (
                  <div className="aam-subpanel">
                    <div className="aam-detail-head">
                      <div>
                        <div className="aam-detail-title">严格按顺位优先（forcePriority）</div>
                        <p className="aam-note">开启后，即使高顺位账户已有活跃对话，新会话仍优先使用顺位更靠前的可用账户。</p>
                      </div>
                      <Switch
                        small
                        checked={config.forcePriority}
                        label="严格按顺位优先"
                        onChange={checked => mutateConfig(draft => { draft.forcePriority = checked; }, 0)}
                      />
                    </div>
                    <div className="aam-detail-head">
                      <div>
                        <div className="aam-detail-title">自动激活池配置（autoActivate）</div>
                        <p className="aam-note">codex-plus 启动或刷新时自动保持账户池激活状态。</p>
                      </div>
                      <Switch
                        small
                        checked={config.autoActivate}
                        label="自动激活池配置"
                        onChange={checked => mutateConfig(draft => { draft.autoActivate = checked; }, 0)}
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* Schedule Stack */}
              <div className="aam-section-head">
                <span className="aam-section-title">
                  调度顺序
                  <span className="aam-count-badge">{config.accountOrder.length}</span>
                </span>
                <span>拖拽排序 · 选中行后可按 Alt+↑ / ↓ 微调</span>
              </div>

              <div className="aam-schedule-stack">
                {config.poolSlots.length === 0 ? (
                  <div
                    className="aam-insert-gap is-empty"
                    data-drag-over={dragOverKey === 'gap-0' ? 'true' : undefined}
                    onDragOver={e => { e.preventDefault(); setDragOverKey('gap-0'); }}
                    onDragLeave={() => setDragOverKey(k => k === 'gap-0' ? null : k)}
                    onDrop={e => onDropGap(0, e)}
                  >
                    把下方账户拖到这里，或点击行末「移动」安排调度顺序
                  </div>
                ) : (
                  <>
                    {config.poolSlots.map((slot, index) => (
                      <div key={slot.kind === 'account' ? `slot-acc-${slot.recordId}` : `slot-grp-${slot.id}`}>
                        <div
                          className="aam-insert-gap"
                          data-drag-over={dragOverKey === `gap-${index}` ? 'true' : undefined}
                          onDragOver={e => { e.preventDefault(); setDragOverKey(`gap-${index}`); }}
                          onDragLeave={() => setDragOverKey(k => k === `gap-${index}` ? null : k)}
                          onDrop={e => onDropGap(index, e)}
                        />
                        {(ghosts.positions.get(index) || []).map(g => <GhostRow key={`gp-${index}-${g.recordId}`} ghost={g} />)}

                        {slot.kind === 'account' ? (
                          <div className="aam-slot-card">
                            {renderAccountRow(slot.recordId, index + 1)}
                          </div>
                        ) : (
                          <div
                            className="aam-slot-card"
                            data-drag-over={dragOverKey === `group-${slot.id}` ? 'true' : undefined}
                            onDragOver={e => {
                              if (dragRef.current?.kind !== 'account') return;
                              e.preventDefault();
                              setDragOverKey(`group-${slot.id}`);
                            }}
                            onDragLeave={() => setDragOverKey(k => k === `group-${slot.id}` ? null : k)}
                            onDrop={e => onDropGroup(slot.id, e)}
                          >
                            <div
                              className="aam-group-head"
                              draggable={editingGroupId !== slot.id}
                              onDragStart={e => {
                                dragRef.current = { kind: 'group', groupId: slot.id };
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', slot.id);
                              }}
                              onDragEnd={() => { dragRef.current = null; setDragOverKey(null); }}
                            >
                              <div className="aam-group-head-left">
                                <Icon name="grip" size={14} />
                                <span className="aam-slot-num">#{index + 1}</span>
                                {editingGroupId === slot.id ? (
                                  <div className="aam-inline-edit">
                                    <input
                                      className="aam-input"
                                      value={editingGroupName}
                                      maxLength={40}
                                      autoFocus
                                      onChange={e => setEditingGroupName(e.target.value)}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                          const nextName = editingGroupName.trim() || '自动分配组';
                                          setEditingGroupId(null);
                                          mutateConfig(draft => {
                                            const g = poolGroups(draft).find(item => item.id === slot.id);
                                            if (g) g.name = nextName;
                                          }, 0);
                                        } else if (e.key === 'Escape') {
                                          setEditingGroupId(null);
                                        }
                                      }}
                                    />
                                    <button
                                      type="button"
                                      className="aam-btn aam-btn-compact aam-btn-primary"
                                      onClick={() => {
                                        const nextName = editingGroupName.trim() || '自动分配组';
                                        setEditingGroupId(null);
                                        mutateConfig(draft => {
                                          const g = poolGroups(draft).find(item => item.id === slot.id);
                                          if (g) g.name = nextName;
                                        }, 0);
                                      }}
                                    >
                                      保存
                                    </button>
                                    <button type="button" className="aam-btn aam-btn-compact" onClick={() => setEditingGroupId(null)}>取消</button>
                                  </div>
                                ) : (
                                  <>
                                    <span className="aam-group-title">{slot.name}</span>
                                    <button
                                      type="button"
                                      className="aam-icon-btn"
                                      title="重命名小组"
                                      aria-label="重命名小组"
                                      onClick={() => { setEditingGroupId(slot.id); setEditingGroupName(slot.name); }}
                                    >
                                      <Icon name="pencil" size={13} />
                                    </button>
                                  </>
                                )}
                                <span className="aam-group-hint">{slot.members.length} 个账户 · 活跃对话少的优先</span>
                              </div>
                              <button
                                type="button"
                                className="aam-btn aam-btn-compact"
                                onClick={() => mutateConfig(draft => { deletePoolGroup(draft, slot.id); }, 0)}
                              >
                                解散
                              </button>
                            </div>
                            <div className="aam-list">
                              {slot.members.length === 0 && !(ghosts.groups.get(slot.id)?.length) ? (
                                <div className="aam-group-empty">将账户拖入此小组以共同自动分配</div>
                              ) : (
                                [...slot.members]
                                  .sort((a, b) => {
                                    const left = poolRoutingInfo(a, config, usageMap, poolStates);
                                    const right = poolRoutingInfo(b, config, usageMap, poolStates);
                                    return left.active - right.active || (right.score ?? -1) - (left.score ?? -1);
                                  })
                                  .map(memberId => renderAccountRow(memberId))
                              )}
                              {(ghosts.groups.get(slot.id) || []).map(g => <GhostRow key={`gg-${slot.id}-${g.recordId}`} ghost={g} />)}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                    <div
                      className="aam-insert-gap"
                      data-drag-over={dragOverKey === `gap-${config.poolSlots.length}` ? 'true' : undefined}
                      onDragOver={e => { e.preventDefault(); setDragOverKey(`gap-${config.poolSlots.length}`); }}
                      onDragLeave={() => setDragOverKey(k => k === `gap-${config.poolSlots.length}` ? null : k)}
                      onDrop={e => onDropGap(config.poolSlots.length, e)}
                    />
                    {(ghosts.positions.get(config.poolSlots.length) || []).map(g => (
                      <GhostRow key={`gp-end-${g.recordId}`} ghost={g} />
                    ))}
                  </>
                )}
              </div>

              {/* Unassigned Section */}
              <div className="aam-section-head">
                <span className="aam-section-title">
                  未参与
                  <span className="aam-count-badge">{unassignedIds.length}</span>
                </span>
                <span>不参与聚合池自动调度</span>
              </div>
              <div
                className="aam-unassigned"
                data-drag-over={dragOverKey === 'unassigned' ? 'true' : undefined}
                onDragOver={e => {
                  if (dragRef.current?.kind !== 'account') return;
                  e.preventDefault();
                  setDragOverKey('unassigned');
                }}
                onDragLeave={() => setDragOverKey(k => k === 'unassigned' ? null : k)}
                onDrop={onDropUnassigned}
              >
                {unassignedIds.length === 0 && ghosts.unassigned.length === 0 ? (
                  <div className="aam-group-empty">所有账户均已加入调度顺位</div>
                ) : (
                  <div className="aam-list">
                    {unassignedIds.map(id => renderAccountRow(id))}
                    {ghosts.unassigned.map(g => <GhostRow key={`gu-${g.recordId}`} ghost={g} />)}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <footer className="aam-footer">
          <div className="aam-acc-actions">
            {view === 'list' ? (
              <button
                type="button"
                className="aam-btn aam-btn-tonal"
                onClick={async () => {
                  if (!await flushSave()) return;
                  setBanner(null);
                  setView('import');
                }}
              >
                <Icon name="plus" size={14} />
                导入 auth.json
              </button>
            ) : (
              <button type="button" className="aam-btn" onClick={() => setView('list')}>
                返回账户列表
              </button>
            )}
          </div>
          <button type="button" className="aam-btn" onClick={handleClose}>完成</button>
        </footer>
      </div>
      {moveMenuPortal}
    </div>,
    document.body,
  );
}
