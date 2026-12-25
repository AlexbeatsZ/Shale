import { describe, expect, it } from 'vitest';
import type { ManagedAccount } from '../../../desktop/src/agentAccountManage';
import {
  buildPoolPayload,
  createPoolGroup,
  deletePoolGroup,
  formatAstraOutcome,
  formatUtc8Reset,
  normalizePoolConfig,
  placeAccount,
  poolRoutingInfo,
  temporaryGhostState,
  type UsageEntry,
} from './agentAccountPool';

const accounts: ManagedAccount[] = [
  { recordId: 'a'.repeat(64), name: 'Alpha', email: 'a@example.com', active: true },
  { recordId: 'b'.repeat(64), name: 'Beta', email: 'b@example.com' },
  { recordId: 'c'.repeat(64), name: 'Gamma', email: 'c@example.com' },
];

describe('agentAccountPool', () => {
  it('normalizes legacy order/priority into poolSlots and strips unknown accounts', () => {
    const config = normalizePoolConfig({
      enabled: true,
      accountOrder: [accounts[0].recordId, accounts[1].recordId, 'f'.repeat(64)],
      accountPriority: [accounts[0].recordId],
    }, accounts);
    expect(config.poolSlots).toEqual([
      { kind: 'account', recordId: accounts[0].recordId },
      { kind: 'group', id: 'auto', name: '自动分配组', members: [accounts[1].recordId] },
    ]);
    expect(config.accountOrder).toEqual([accounts[0].recordId, accounts[1].recordId]);
    expect(config.accountPriority).toEqual([accounts[0].recordId]);
  });

  it('creates, populates, and dissolves groups while resetting orphaned temporary fallbacks', () => {
    const config = normalizePoolConfig({ enabled: true }, accounts);
    const groupId = createPoolGroup(config);
    placeAccount(config, accounts[0].recordId, { kind: 'group', groupId });
    placeAccount(config, accounts[1].recordId, { kind: 'position', index: 0 });
    config.accountTemporary[accounts[1].recordId] = {
      shortTermPercent: 20,
      fallback: { kind: 'group', groupId },
    };
    expect(config.accountOrder).toEqual([accounts[1].recordId, accounts[0].recordId]);

    deletePoolGroup(config, groupId);
    expect(config.poolSlots).toEqual([{ kind: 'account', recordId: accounts[1].recordId }]);
    expect(config.accountTemporary[accounts[1].recordId]?.fallback).toEqual({ kind: 'leave' });
  });

  it('renders temporary ghost markers at original positions and rolls back incomplete temporary drafts on save', () => {
    const saved = normalizePoolConfig({
      enabled: true,
      poolSlots: [{ kind: 'account', recordId: accounts[0].recordId }],
    }, accounts);
    const draft = normalizePoolConfig({
      enabled: true,
      poolSlots: [
        { kind: 'account', recordId: accounts[1].recordId },
        { kind: 'account', recordId: accounts[0].recordId },
      ],
      accountTemporary: {
        [accounts[1].recordId]: { fallback: { kind: 'leave' } },
      },
    }, accounts);

    const byId = new Map(accounts.map(a => [a.recordId, a]));
    const ghosts = temporaryGhostState(draft, byId);
    expect(ghosts.unassigned.map(g => g.recordId)).toEqual([accounts[1].recordId]);

    // Without any exit condition, buildPoolPayload rolls back the incomplete temporary move
    const built = buildPoolPayload(draft, saved, []);
    expect(built.pending).toBe(1);
    expect(built.payload.accountOrder).toEqual([accounts[0].recordId]);
    expect(built.payload.accountTemporary).toEqual({});
  });

  it('computes routing readiness, weekly score, UTC+8 reset, and Astra outcomes', () => {
    const config = normalizePoolConfig({
      enabled: true,
      accountReserves: { [accounts[0].recordId]: { shortTermPercent: 15 } },
    }, accounts);
    const futureReset = Math.floor(Date.now() / 1000) + 3 * 86400;
    const usageMap = new Map<string, UsageEntry>([
      [accounts[0].recordId, {
        status: 'ok',
        usage: {
          rate_limit: {
            allowed: true,
            primary_window: { remaining_percent: 10, limit_window_seconds: 18000, reset_at: futureReset },
            secondary_window: { remaining_percent: 60, limit_window_seconds: 604800, reset_at: futureReset },
          },
        },
      }],
    ]);
    const info = poolRoutingInfo(accounts[0].recordId, config, usageMap, []);
    expect(info.ready).toBe(false);
    expect(info.text).toContain('已达保留额度');
    expect(info.score).toBeGreaterThan(15);

    // 2026-01-02T00:30:00Z -> 1月2日 08:30 (UTC+8)
    const ts = Date.UTC(2026, 0, 2, 0, 30, 0) / 1000;
    expect(formatUtc8Reset(ts, Date.UTC(2026, 0, 1, 0, 0, 0), true)).toBe('1月2日 08:30');
    expect(formatUtc8Reset(ts, Date.UTC(2026, 0, 2, 1, 0, 0), true)).toBe('08:30');

    const astra = formatAstraOutcome({
      topP: { status: 'ok', value: 0.98 },
      audio: { status: 'rejected', http: 400, stream: true },
    });
    expect(astra.warn).toBe(true);
    expect(astra.text).toContain('top_p 0.98（异常）');
    expect(astra.text).toContain('流内拒绝');
  });
});
