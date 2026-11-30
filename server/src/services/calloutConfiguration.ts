import { CALLOUT_CONFIGURATION_FILE, calloutConfigurationExample, emptyCalloutConfiguration, parseCalloutConfiguration } from '@shale/markdown-core';
import { readVaultConfiguration, writeVaultConfiguration } from './vaultConfiguration.js';

/** Read-only on startup; definition keys are unrestricted by any server type list. */
export async function readCalloutConfiguration(expectedVault?: string) {
  const source = await readVaultConfiguration(CALLOUT_CONFIGURATION_FILE, expectedVault);
  let configuration;
  try { configuration = source.exists ? parseCalloutConfiguration(source.content) : emptyCalloutConfiguration(); }
  catch (error) { throw Object.assign(error as Error, { status: 400 }); }
  return { source, configuration };
}
export async function createCalloutConfiguration(vault: string) {
  const current = await readCalloutConfiguration(vault);
  if (current.source.exists) return current;
  const source = await writeVaultConfiguration({ ...current.source, content: calloutConfigurationExample() });
  return { source, configuration: parseCalloutConfiguration(source.content) };
}
