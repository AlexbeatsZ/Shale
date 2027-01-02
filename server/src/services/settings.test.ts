import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { documentAppearance, UiSettingsSchema } from '../contracts/uiSettings';

const fixture = vi.hoisted(() => ({ directory: '' }));
vi.mock('../config.js', () => ({
  config: {
    get dataDir() { return fixture.directory; },
    get defaultVaultPath() { return path.join(fixture.directory, 'vault'); },
    allowedRoots: [],
  },
  get SETTINGS_FILE() { return path.join(fixture.directory, 'settings.json'); },
}));

let settings: typeof import('./settings');
let filename: string;

beforeEach(async () => {
  vi.resetModules();
  const temporary = path.join(os.tmpdir(), '.agents');
  await fs.mkdir(temporary, { recursive: true });
  fixture.directory = await fs.mkdtemp(path.join(temporary, 'appearance-settings-'));
  filename = path.join(fixture.directory, 'settings.json');
  settings = await import('./settings');
});

afterEach(async () => {
  vi.restoreAllMocks();
  const prefix = path.join(os.tmpdir(), '.agents', 'appearance-settings-');
  if (!path.resolve(fixture.directory).startsWith(prefix)) throw new Error('Unexpected settings test directory');
  await fs.rm(fixture.directory, { recursive: true, force: true });
});

describe('document appearance in existing UI settings', () => {
  it('loads older settings with compatible document defaults without rewriting the file', async () => {
    const initial = await settings.getSettings();
    const legacy = { ...initial, ui: { theme: 'shale-dark', defaultView: 'reading' } };
    const original = JSON.stringify(legacy);
    await fs.writeFile(filename, original);
    vi.resetModules();
    settings = await import('./settings');
    expect((await settings.getSettings()).ui).toMatchObject({ fontTextSize: 18, fileLineWidth: 700, theme: 'shale-dark', defaultView: 'reading', lineNumbers: 'off' });
    expect(await fs.readFile(filename, 'utf8')).toBe(original);
  });

  it('validates and persists theme source and seed through the existing settings service', async () => {
    expect(UiSettingsSchema.parse({})).toMatchObject({ themeColorSource: 'default', themeSeed: '#456b55' });
    for (const input of [{ themeColorSource: 'wallpaper-path' }, { themeSeed: '#fff' }, { themeSeed: 'red' }, { themeSeed: '#123456;}' }]) {
      expect(UiSettingsSchema.safeParse(input).success).toBe(false);
    }
    await settings.updateSettings(draft => { draft.ui.themeColorSource = 'custom'; draft.ui.themeSeed = '#7855a4'; });
    vi.resetModules(); settings = await import('./settings');
    expect((await settings.loadSettings()).ui).toMatchObject({ themeColorSource: 'custom', themeSeed: '#7855a4' });
  });

  it('persists both page colors independently across settings reloads', async () => {
    await settings.updateSettings(draft => { draft.ui.pageColorLight = '#f8f4e8'; });
    await settings.updateSettings(draft => { draft.ui.pageColorDark = '#182028'; });
    vi.resetModules(); settings = await import('./settings');
    expect((await settings.loadSettings()).ui).toMatchObject({
      pageColorLight: '#f8f4e8', pageColorDark: '#182028', themeColorSource: 'default',
    });
  });

  it('accepts a base colour that follows the system appearance', async () => {
    for (const theme of ['shale-light', 'shale-dark', 'system']) expect(UiSettingsSchema.partial().strict().parse({ theme })).toEqual({ theme });
    expect(UiSettingsSchema.safeParse({ theme: 'auto' }).success).toBe(false);
    await settings.updateSettings(draft => { draft.ui.theme = 'system'; });
    vi.resetModules(); settings = await import('./settings');
    expect((await settings.loadSettings()).ui.theme).toBe('system');
  });

  it('uses inclusive integer boundaries and rejects invalid numbers and types', () => {
    for (const key of ['fontTextSize', 'fileLineWidth'] as const) {
      const limits = documentAppearance[key];
      for (const value of [limits.min, limits.max]) expect(UiSettingsSchema.safeParse({ [key]: value }).success).toBe(true);
      for (const value of [limits.min - 1, limits.max + 1, limits.default + 0.5, '', '24', null, NaN, Infinity]) {
        expect(UiSettingsSchema.safeParse({ [key]: value }).success, `${key}: ${String(value)}`).toBe(false);
      }
    }
    expect(UiSettingsSchema.partial().strict().parse({ fontTextSize: 24 })).toEqual({ fontTextSize: 24 });
  });

  it('persists partial edits through the existing queue and reloads without losing other preferences', async () => {
    await settings.getSettings();
    await Promise.all([
      settings.updateSettings(draft => { draft.ui.fontTextSize = 24; }),
      settings.updateSettings(draft => { draft.ui.fileLineWidth = 1100; draft.ui.theme = 'shale-dark'; }),
    ]);
    const persisted = JSON.parse(await fs.readFile(filename, 'utf8'));
    expect(persisted.ui).toMatchObject({ fontTextSize: 24, fileLineWidth: 1100, theme: 'shale-dark', defaultView: 'live' });
    vi.resetModules(); settings = await import('./settings');
    expect((await settings.loadSettings()).ui).toEqual(persisted.ui);
  });

  it('keeps cache and bytes after validation or disk failure and allows retry', async () => {
    const initial = await settings.getSettings(), original = await fs.readFile(filename, 'utf8');
    await expect(settings.updateSettings(draft => { draft.ui.fontTextSize = 100; })).rejects.toThrow();
    const rename = vi.spyOn(fs, 'rename').mockRejectedValueOnce(new Error('disk busy'));
    await expect(settings.updateSettings(draft => { draft.ui.fileLineWidth = 900; })).rejects.toThrow('disk busy');
    expect((await settings.getSettings()).ui).toEqual(initial.ui);
    expect(await fs.readFile(filename, 'utf8')).toBe(original);
    expect((await fs.readdir(fixture.directory)).filter(name => name.includes('.tmp-'))).toEqual([]);
    rename.mockRestore();
    await settings.updateSettings(draft => { draft.ui.fileLineWidth = 900; });
    expect((await settings.getSettings()).ui.fileLineWidth).toBe(900);
  });
  it('defaults to the bottom and persists each whiteboard toolbar position', async () => {
    expect((await settings.getSettings()).ui.boardToolbarPosition).toBe('bottom');
    for (const position of ['top', 'left', 'right', 'bottom'] as const) {
      await settings.updateSettings(draft => { draft.ui.boardToolbarPosition = position; });
      vi.resetModules(); settings = await import('./settings');
      expect((await settings.loadSettings()).ui.boardToolbarPosition).toBe(position);
    }
    expect(UiSettingsSchema.safeParse({ boardToolbarPosition: 'center' }).success).toBe(false);
  });
  it('defaults the title rail to H1 and persists the three available depths', async () => {
    expect((await settings.getSettings()).ui.headingNavigation).toBe('h1');
    for (const depth of ['h1-h6', 'all', 'h1'] as const) {
      await settings.updateSettings(draft => { draft.ui.headingNavigation = depth; });
      vi.resetModules(); settings = await import('./settings');
      expect((await settings.loadSettings()).ui.headingNavigation).toBe(depth);
    }
    expect(UiSettingsSchema.safeParse({ headingNavigation: 'h8' }).success).toBe(false);
  });
  it('persists line number styles and rejects unsupported values without losing settings', async () => {
    await settings.getSettings();
    for (const style of ['absolute', 'relative', 'off'] as const) {
      await settings.updateSettings(draft => { draft.ui.lineNumbers = style; });
      vi.resetModules(); settings = await import('./settings');
      expect((await settings.loadSettings()).ui.lineNumbers).toBe(style);
    }
    expect(UiSettingsSchema.safeParse({ lineNumbers: 'hybrid' }).success).toBe(false);
  });
});

it('shares document and board settings across profiles without overwriting local diagnostics or other changes', async () => {
  const { effectiveUi, patchVaultUi } = await import('./vaultUi');
  const settingsA = (await settings.getSettings()).ui;
  await fs.mkdir(path.join(fixture.directory,'vault'), {recursive:true});
  const settingsB = UiSettingsSchema.parse({theme:'shale-light',debugRecording:true,vimEnglishSource:'B'});
  await patchVaultUi(settingsA, {theme:'shale-dark', pageColorDark:'#090912', fontTextSize:21, boardToolbarPosition:'right', vimEnglishSource:'A'});
  expect(await effectiveUi(settingsB)).toMatchObject({theme:'shale-dark',fontTextSize:21,debugRecording:true,vimEnglishSource:'B',boardToolbarPosition:'right'});
  await patchVaultUi(settingsB, {lineNumbers:'relative'});
  expect(await effectiveUi(settingsA)).toMatchObject({lineNumbers:'relative',fontTextSize:21,theme:'shale-dark',vimEnglishSource:'A'});
  const file = path.join(fixture.directory,'vault/.shale/ui.jsonc');
  expect(await fs.readFile(file,'utf8')).not.toMatch(/debug|vimEnglishSource/);
  await fs.writeFile(file, '{broken');
  await expect(patchVaultUi(settingsB,{fontTextSize:18})).rejects.toThrow();
  expect(await fs.readFile(file,'utf8')).toBe('{broken');
});
