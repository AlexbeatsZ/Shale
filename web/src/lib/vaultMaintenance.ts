import { documents } from './documents';
import { useStore } from './store';
import { pendingMutations, subscribeMutations } from './api';

export function workspaceMaintenanceBlockers(): string[] {
  return maintenanceBlockers(false).blockers;
}

function maintenanceBlockers(syncPaths: boolean): { blockers: string[]; pathBlockers?: string[] } {
  const blockers: string[] = [];
  const state = useStore.getState();
  if (state.vaultSessionStale) blockers.push('Vault 已切换，请重新加载应用后扫描');
  const documentPaths = documents.snapshots().filter(snapshot => snapshot.dirty || snapshot.conflict || snapshot.saving || snapshot.locked)
    .map(snapshot => snapshot.id);
  if (!syncPaths && documentPaths.length)
    blockers.push('有未保存或冲突的文档，请先保存');
  if (pendingMutations()) blockers.push('仍有写入请求未完成');
  if ((window as any).shaleDesktop?.nativePlugins)
    blockers.push('可信原生插件可直接写入文件，请关闭该模式并在下次启动后清理');
  return { blockers, pathBlockers: syncPaths ? [...new Set(documentPaths)] : undefined };
}

/** Workspace/UI autosaves may overlap a read-only inspection. Let real writes
 * settle, then take a fresh snapshot; timeout and dirty/conflict state still block. */
async function settledMaintenanceBlockers(syncPaths: boolean) {
  if (pendingMutations()) await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timer); unsubscribe(); resolve(); };
    const timer = setTimeout(finish, 750);
    const unsubscribe = subscribeMutations(() => { if (!pendingMutations()) finish(); });
    if (!pendingMutations()) finish();
  });
  return maintenanceBlockers(syncPaths);
}

/** Coordinate the existing document registry over the existing application socket. */
export function bindVaultMaintenance(socket: WebSocket): () => void {
  const stale = () => useStore.setState({ vaultSessionStale: true });
  window.addEventListener('vault-identity-invalidated', stale);
  let token: string | undefined;
  let originalInert = false;
  let banner: HTMLDivElement | undefined;
  const blockInput = (event: Event) => {
    if (token) { event.preventDefault(); event.stopImmediatePropagation(); }
  };
  const release = () => {
    if (!token) return;
    document.body.inert = originalInert;
    token = undefined;
    banner?.remove();
    banner = undefined;
  };
  const receive = async (event: MessageEvent) => {
    let msg: { type?: string; phase?: string; token?: string; check?: string; syncPaths?: boolean };
    try { msg = JSON.parse(String(event.data)); } catch { return; }
    if (msg.type !== 'maintenance' || typeof msg.token !== 'string') return;
    if (msg.phase === 'release') { if (token === msg.token) release(); return; }
    if (!['prepare', 'inspect'].includes(msg.phase ?? '') || typeof msg.check !== 'string') return;
    if (msg.phase === 'inspect') {
      const snapshot = await settledMaintenanceBlockers(false);
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: 'maintenance-ack', token: msg.token, check: msg.check,
          ...snapshot }));
      return;
    }
    if (!token) {
      originalInert = document.body.inert;
      document.body.inert = true;
      token = msg.token;
      banner = document.createElement('div');
      banner.setAttribute('role', 'status');
      banner.textContent = '正在维护仓库，编辑已暂时暂停…';
      Object.assign(banner.style, { position: 'fixed', top: '42px', left: '50%', transform: 'translateX(-50%)',
        zIndex: '100000', padding: '12px 20px', background: 'var(--background-primary, white)',
        color: 'var(--text-normal, black)', border: '1px solid var(--background-modifier-border, #bbb)', borderRadius: '8px' });
      document.body.append(banner);
    }
    // Let the current React event and queued document transactions settle first.
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const snapshot = await settledMaintenanceBlockers(msg.syncPaths === true);
    if (token !== msg.token || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: 'maintenance-ack', token, check: msg.check,
      ...snapshot }));
  };
  socket.addEventListener('message', receive);
  socket.addEventListener('close', release);
  window.addEventListener('keydown', blockInput, true);
  window.addEventListener('beforeinput', blockInput, true);
  return () => {
    window.removeEventListener('vault-identity-invalidated', stale);
    socket.removeEventListener('message', receive); socket.removeEventListener('close', release);
    window.removeEventListener('keydown', blockInput, true); window.removeEventListener('beforeinput', blockInput, true);
    release();
  };
}
