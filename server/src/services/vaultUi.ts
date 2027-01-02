import { UiSettingsSchema, defaultBoardTools, type UiSettings } from '../contracts/uiSettings.js';
import { readVaultConfiguration, writeVaultConfiguration, parseConfiguration } from './vaultConfiguration.js';

export const UI_FILE = 'ui.jsonc';
export const UI_PATH = '.shale/' + UI_FILE;
// Never import diagnostics or a platform input-source identifier from another device.
const shared = UiSettingsSchema.omit({ debugRecording: true, debugSource: true, vimEnglishSource: true }).partial();
const local = UiSettingsSchema.pick({ debugRecording: true, debugSource: true, vimEnglishSource: true }).partial();

export async function readVaultUi() {
  const source = await readVaultConfiguration(UI_FILE);
  const ui = source.exists ? shared.strict().parse(parseConfiguration(source.content)) : {};
  return { source, ui };
}

export async function effectiveUi(fallback: UiSettings): Promise<UiSettings> {
  const {ui} = await readVaultUi();
  return { ...fallback, ...ui };
}

// Called inside updateSettings' serialized mutation. The revision check also
// protects against a file arriving from another device during this operation.
export async function patchVaultUi(fallback: UiSettings, patch: Partial<UiSettings>) {
  const fields = shared.parse(patch);
  if (Object.keys(fields).length) {
    const {source, ui} = await readVaultUi();
    const next = shared.parse({ ...fallback, boardTools: fallback.boardTools ?? defaultBoardTools, ...ui, ...fields });
    if (JSON.stringify(next) !== JSON.stringify(ui)) {
      await writeVaultConfiguration({ ...source, content: JSON.stringify(next, null, 2) + '\n' });
    }
  }
  Object.assign(fallback, local.parse(patch));
}
