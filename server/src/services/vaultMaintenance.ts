import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, RequestHandler } from 'express';
import type { WebSocket } from 'ws';
import { vaultConfigurationIdentity } from './vaultConfiguration.js';
import { holdVaultNotifications } from './realtime.js';
import { isReadOnlyAdapterOperation, isVaultMaintenanceRequest } from '../contracts.js';
import { validPath } from '../../../sync-server/protocol.mjs';

let epoch = 0;
let activeWrites = 0;
let activeReads = 0;
let clients: () => Iterable<WebSocket> = () => [];
type Lease = { token: string; failure?: string; released?: Promise<void>; unattended?: boolean;
  paths?: string[]; blockedPaths: Set<string>;
  checks: Map<WebSocket, { id: string; blockers?: string[]; paths?: string[] }> };
let lease: Lease | undefined;
let inspection: Lease | undefined;
/** 409 without a revision meaning: the Vault is busy; callers retry and never treat it as a document conflict. */
const conflict = (message: string) => Object.assign(new Error(message), { status: 409, code: 'VAULT_BUSY' });
const operations = new AsyncLocalStorage<{ active: boolean; vault?: string }>();
const requestPath = (req: Request) => (req.originalUrl || req.url).split('?')[0].replace(/\/$/, '');
const isUiOnlySettingsPatch = (body: unknown) =>
  !!body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 1 && Object.hasOwn(body, 'ui');
const appDataOnlyRequest = (req: Request) => {
  const target = requestPath(req);
  if (target === '/api/uistate' || target === '/api/drafts' || target === '/api/settings/debug') return true;
  if (req.method === 'GET' && target === '/api/file-sync') return true;
  if (req.method === 'PUT' && target === '/api/settings' && isUiOnlySettingsPatch(req.body)) return true;
  return false;
};
const adapterReadRequest = (req: Request) => req.method === 'POST' && requestPath(req) === '/api/plugins/adapter' && isReadOnlyAdapterOperation(req.body?.op);
// Only revision-checked saves can safely wait through incoming sync and then recheck the disk.
const revisionSave = (req: Request) => req.method === 'PUT' && requestPath(req) === '/api/files/content' &&
  typeof req.body?.baseRevision === 'string';
const readOnlyRequest = (req: Request) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ||
  req.method === 'POST' && ['/api/attachments/scan', '/api/tags/preview', '/api/search/matches', '/api/agent-memory-sources'].includes(requestPath(req)) || adapterReadRequest(req);

export async function assertVaultIdentity(expected: string): Promise<void> {
  if (expected !== (await vaultConfigurationIdentity()).vault)
    throw Object.assign(conflict('Vault 已切换，请重新加载应用；旧文档会话保留'), { code: 'VAULT_CHANGED' });
}

export async function withVaultRequest<T>(req: Request, work: () => Promise<T>): Promise<T> {
  if (!requestPath(req).startsWith('/api/')) return work();
  if (appDataOnlyRequest(req)) return work();
  const supplied = req.get('X-Vault-Identity') ?? req.query.vault;
  const expected = typeof supplied === 'string' ? supplied : undefined;
  if (requestPath(req).startsWith('/api/files') && !expected)
    throw Object.assign(conflict('缺少 Vault 身份，请重新加载应用'), { code: 'VAULT_CHANGED' });
  const exclusive = isVaultMaintenanceRequest(req.method, req.originalUrl || req.url, req.body);
  const readOnly = readOnlyRequest(req);
  while (lease?.released && (adapterReadRequest(req) || (lease.paths !== undefined && (readOnly || revisionSave(req))))) await lease.released;
  if (lease) throw conflict('正在维护仓库，请稍后重试');
  const release = exclusive ? () => {} : beginOperation(!readOnly);
  const operation = { active: !exclusive, vault: expected };
  try {
    return await operations.run(operation, async () => {
      if (expected !== undefined) await assertVaultIdentity(expected);
      return work();
    });
  } finally { operation.active = false; release(); }
}

export const vaultGeneration = () => String(epoch);
export function noteVaultMutation(): void { epoch++; }
export function bindMaintenanceClients(getClients: () => Iterable<WebSocket>): void { clients = getClients; }
export function maintenanceClientConnected(): void {
  if (lease) lease.failure = '仓库维护期间出现新的应用连接，请重试';
}
export function maintenanceClientMessage(client: WebSocket, message: unknown): void {
  const msg = message as { type?: string; token?: string; check?: string; blockers?: unknown; pathBlockers?: unknown };
  const current = msg?.token === lease?.token ? lease : inspection;
  const pending = current?.checks.get(client);
  if (!pending || msg?.type !== 'maintenance-ack' || msg.token !== current?.token || msg.check !== pending.id) return;
  if (!Array.isArray(msg.blockers) || msg.blockers.some(value => typeof value !== 'string')) return;
  if (msg.pathBlockers !== undefined) {
    if (!Array.isArray(msg.pathBlockers) || msg.pathBlockers.some(value => !validPath(value))) return;
    pending.paths = msg.pathBlockers;
  }
  pending.blockers = msg.blockers.slice(0, 30).map(value => String(value).slice(0, 300));
}

export const guardVaultMutations: RequestHandler = (req, res, next) => {
  // App-data routes (drafts, uistate, UI-only settings) never touch the Vault, so a maintenance lease must not refuse them.
  if (readOnlyRequest(req) || appDataOnlyRequest(req) || revisionSave(req) || req.path === '/api/attachments/execute') {
    next(); return;
  }
  if (lease) { res.status(409).json({ error: '正在维护仓库，请稍后保存', code: 'VAULT_BUSY' }); return; }
  next();
};

/** Background Git shares the maintenance writer gate with incoming HTTP writes. */
export function beginBackgroundVaultWrite(): () => void {
  const operation = operations.getStore();
  return beginOperation(true, !!operation?.active);
}

function beginOperation(mutates: boolean, admitted = false): () => void {
  if (lease && !admitted) throw conflict('正在维护仓库，后台同步稍后重试');
  if (mutates) { activeWrites++; noteVaultMutation(); }
  else activeReads++;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      if (mutates) { activeWrites--; noteVaultMutation(); }
      else activeReads--;
    }
  };
}

const pause = () => new Promise<void>(resolve => setTimeout(resolve, 20));

async function checkWorkspace(current: Lease, freeze: boolean): Promise<string[]> {
  if (current.failure) throw conflict(current.failure);
  const connected = [...clients()];
  if (!connected.length) {
    // No window means no unsaved editor buffer on this host. A window whose socket dropped still saves through
    // baseRevision CAS and meets a document conflict instead of overwriting, so CAS-only publishers may proceed.
    if (current.unattended) return [];
    throw conflict('没有可确认编辑状态的应用连接');
  }
  if (connected.some(client => client.readyState !== 1)) throw conflict('应用连接状态未知');
  const check = randomUUID();
  current.checks = new Map(connected.map(client => [client, { id: check }]));
  for (const client of connected) client.send(JSON.stringify({ type: 'maintenance', phase: freeze ? 'prepare' : 'inspect', token: current.token, check, syncPaths: current.paths !== undefined }));
  const deadline = Date.now() + 5000;
  while ([...current.checks.values()].some(state => state.blockers === undefined)) {
    if (current.failure || connected.some(client => client.readyState !== 1))
      throw conflict(current.failure ?? '应用连接中断，仓库维护已停止');
    if (Date.now() > deadline) throw conflict('有应用窗口未确认编辑状态，请关闭旧窗口或重新连接');
    await pause();
  }
  if (current.failure || connected.some(client => client.readyState !== 1))
    throw conflict(current.failure ?? '应用连接中断，仓库维护已停止');
  current.blockedPaths = new Set([...current.checks.values()].flatMap(state => state.paths ?? []));
  return [...new Set([...current.checks.values()].flatMap(state => state.blockers ?? []))];
}

export async function inspectMaintenanceWorkspace(): Promise<string[]> {
  if (lease) return checkWorkspace(lease, true);
  if (inspection) return ['另一个扫描正在确认编辑状态，请稍后重试'];
  const current: Lease = { token: randomUUID(), checks: new Map(), blockedPaths: new Set() };
  inspection = current;
  try { return await checkWorkspace(current, false); }
  catch (error) { return [error instanceof Error ? error.message : String(error)]; }
  finally { if (inspection === current) inspection = undefined; }
}

export async function assertMaintenanceWorkspaceSafe(): Promise<void> {
  if (!lease) throw conflict('仓库维护需要暂停编辑');
  const blockers = await checkWorkspace(lease, true);
  if (blockers.length) throw conflict(blockers.join('；'));
}

/**
 * `unattended` lets a publisher whose every write is revision-checked (native sync) run while no application
 * window is connected. Connected windows are still asked and their blockers still apply.
 */
export async function withVaultMaintenance<T>(drainUpdates: () => Promise<void>, work: (blockedPaths: ReadonlySet<string>) => Promise<T>,
  options: { unattended?: boolean; syncPaths?: string[] } = {}): Promise<T> {
  if (lease) throw conflict('仓库正在维护，请稍后重试');
  let releaseReaders!: () => void;
  const current: Lease = { token: randomUUID(), checks: new Map(), unattended: options.unattended,
    paths: options.syncPaths, blockedPaths: new Set(),
    released: new Promise<void>(resolve => { releaseReaders = resolve; }) };
  const flushNotifications = holdVaultNotifications();
  lease = current;
  try {
    const deadline = Date.now() + 10000;
    const waitAll = options.syncPaths === undefined;
    while (activeWrites || (waitAll && activeReads)) {
      if (Date.now() > deadline) throw conflict('仍有写入请求未完成，请稍后重试');
      await pause();
    }
    const expected = operations.getStore()?.vault;
    if (expected !== undefined) await assertVaultIdentity(expected);
    await drainUpdates();
    await assertMaintenanceWorkspaceSafe();
    return await work(current.blockedPaths);
  } finally {
    if (lease === current) lease = undefined;
    releaseReaders();
    for (const client of clients())
      if (client.readyState === 1) {
        try { client.send(JSON.stringify({ type: 'maintenance', phase: 'release', token: current.token })); }
        catch { /* A closed socket releases the client UI through its close event. */ }
      }
    flushNotifications();
  }
}
