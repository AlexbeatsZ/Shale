import { useEffect, useSyncExternalStore } from 'react';
import type { AgentAccount, AgentModel } from '../../../desktop/src/agentTypes';

export interface ModelGroup { account: AgentAccount; models: AgentModel[]; error?: string }
type Catalog = { groups: ModelGroup[]; error?: string; loading: boolean };
let catalog: Catalog = { groups: [], loading: true };
let generation = 0;
const listeners = new Set<() => void>();
function publish(next: Catalog) {
  catalog = next;
  for (const notify of listeners) notify();
}
const reason = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e);
export async function refreshAgentModels() {
  const host = window.shaleDesktop?.agent;
  if (!host) return;
  const id = ++generation;
  publish({ groups: catalog.groups, loading: true });
  try {
    const accounts = await host.accounts();
    const groups = await Promise.all(accounts.filter(a => a.enabled).map(async account => {
      try { return { account, models: await host.models(account.id) }; }
      catch (e) { return { account, models: [], error: reason(e) }; }
    }));
    if (generation === id) publish({ groups, loading: false });
  } catch (e) {
    if (generation === id) publish({ groups: [], loading: false, error: reason(e) });
  }
}
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function useAgentModels() {
  useEffect(() => { if (!generation) void refreshAgentModels(); }, []);
  return useSyncExternalStore(subscribe, () => catalog);
}
export const modelName = (model: AgentModel) => model.label?.trim() || model.id;
