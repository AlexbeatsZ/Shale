import { CALLOUT_CONFIGURATION_PATH, emptyCalloutConfiguration, type CalloutConfiguration } from '@shale/markdown-core';
import type { VaultConfigurationSource } from '../../../server/src/contracts';
import { request } from './api';

export interface CalloutConfigurationSnapshot {
  configuration: CalloutConfiguration; source?: VaultConfigurationSource; error?: string;
}
let snapshot: CalloutConfigurationSnapshot = { configuration: emptyCalloutConfiguration() };
let generation = 0, sequence = 0;
const listeners = new Set<() => void>();
export const calloutConfigurationSnapshot = () => snapshot;
export const subscribeCalloutConfiguration = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
function publish(next: CalloutConfigurationSnapshot) { snapshot = next; for (const listener of listeners) listener(); }

export async function reloadCalloutConfiguration() {
  const started = generation, current = ++sequence;
  try {
    const next = await request<CalloutConfigurationSnapshot>('/api/callouts');
    if (started === generation && current === sequence) publish(next);
  } catch (error) {
    if (started === generation && current === sequence) publish({ ...snapshot, error: String(error) });
    throw error;
  }
}
export async function createCalloutConfiguration() {
  const source = snapshot.source;
  if (!source) throw new Error('Callout 配置尚未加载，请重新加载');
  const started = generation, current = ++sequence;
  const next = await request<CalloutConfigurationSnapshot>('/api/callouts', { method: 'POST', body: JSON.stringify({ vault: source.vault }) });
  if (started !== generation) throw new Error('创建 Callout 配置期间 Vault 已切换');
  if (current === sequence) publish(next);
}

/** One Vault snapshot, same configuration-event lane as appearance/property types. */
export function initializeCalloutConfiguration(report: (error: unknown) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => { void reloadCalloutConfiguration().catch(report); };
  const changed = (event: Event) => {
    const path = (event as CustomEvent<{ path: string }>).detail?.path;
    if (path !== CALLOUT_CONFIGURATION_PATH && path !== '.shale') return;
    clearTimeout(timer); timer = setTimeout(refresh, 80);
  };
  const reset = () => { generation++; sequence++; clearTimeout(timer); publish({ configuration: emptyCalloutConfiguration() }); };
  window.addEventListener('vault-configuration-changed', changed);
  window.addEventListener('vault-changed', reset);
  refresh();
  return () => {
    window.removeEventListener('vault-configuration-changed', changed);
    window.removeEventListener('vault-changed', reset);
    reset();
  };
}
