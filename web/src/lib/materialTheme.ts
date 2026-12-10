import { useEffect, useSyncExternalStore } from 'react';
import { DynamicScheme, Hct, SchemeTonalSpot, TonalPalette, argbFromHex, hexFromArgb, sourceColorFromImage } from '@material/material-color-utilities';
import type { UiSettings } from '../../../server/src/contracts/uiSettings';
import { host } from './host';

export interface SystemThemeColors {
  seed?: string;
  label: string;
  /** True while the platform colours are being read; the UI shows the loader, not a caption. */
  checking?: boolean;
  palettes?: Record<'accent1' | 'accent2' | 'accent3' | 'neutral1' | 'neutral2', Record<string, string>>;
}
const roles = ['primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'secondary', 'onSecondary', 'secondaryContainer', 'onSecondaryContainer',
  'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer', 'error', 'onError', 'errorContainer', 'onErrorContainer', 'surface', 'onSurface',
  'surfaceDim', 'surfaceBright', 'surfaceContainerLowest', 'surfaceContainerLow', 'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest',
  'onSurfaceVariant', 'outline', 'outlineVariant', 'inverseSurface', 'inverseOnSurface', 'inversePrimary', 'shadow', 'scrim'] as const;
const validHex = (value: unknown): value is string => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
const listeners = new Set<() => void>();
let system: SystemThemeColors = { label: '', checking: true };
let pending: Promise<SystemThemeColors> | undefined;
export function useSystemTheme() { return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => system); }
/** `quiet` re-reads in the background (window focus) without showing the checking state. */
export function refreshSystemTheme(options: { quiet?: boolean } = {}): Promise<SystemThemeColors> {
  if (pending) return pending;
  if (!options.quiet && !system.checking) { system = { ...system, checking: true }; listeners.forEach(fn => fn()); }
  return pending = host.themeColors().catch(() => ({ label: '暂时无法读取系统配色，当前使用备用主题色' })).then(value => {
    system = { ...value, checking: false }; listeners.forEach(fn => fn()); return system;
  }).finally(() => { pending = undefined; });
}
function palette(tones: Record<string, string>): TonalPalette {
  const middle = tones['50'];
  if (!validHex(middle)) throw new Error('系统色板不完整');
  const value = TonalPalette.fromInt(argbFromHex(middle)), generated = value.tone.bind(value);
  // Preserve every actual platform tone. MCU supplies intermediate surface tones.
  value.tone = tone => validHex(tones[String(tone)]) ? argbFromHex(tones[String(tone)]) : generated(tone);
  return value;
}
export function materialScheme(seed: string, dark: boolean, systemColors?: SystemThemeColors): DynamicScheme {
  const argb = argbFromHex(validHex(seed) ? seed : '#456b55');
  const base = new SchemeTonalSpot(Hct.fromInt(argb), dark, 0);
  const tones = systemColors?.palettes;
  if (tones) {
    try {
      return new DynamicScheme({ sourceColorArgb: argb, variant: base.variant, contrastLevel: 0, isDark: dark,
        primaryPalette: palette(tones.accent1), secondaryPalette: palette(tones.accent2), tertiaryPalette: palette(tones.accent3),
        neutralPalette: palette(tones.neutral1), neutralVariantPalette: palette(tones.neutral2) });
    } catch { /* An incomplete OEM palette uses its valid seed or the saved fallback. */ }
  }
  return base;
}
export function materialThemeCss(seed: string, systemColors?: SystemThemeColors): string {
  return [false, true].map(dark => {
    const scheme = materialScheme(seed, dark, systemColors);
    return `${dark ? '.theme-dark' : ':root, .theme-light'} {${roles.map(role =>
      `--md-sys-color-${role.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`)}:${hexFromArgb(scheme[role])};`).join('')}}`;
  }).join('\n');
}
export function useMaterialTheme(ui: Partial<UiSettings>) {
  const colors = useSystemTheme();
  useEffect(() => {
    void refreshSystemTheme();
    const update = () => { if (document.visibilityState === 'visible') void refreshSystemTheme({ quiet: true }); };
    window.addEventListener('focus', update); document.addEventListener('visibilitychange', update);
    return () => { window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  useEffect(() => {
    if (!ui.themeColorSource || ui.themeColorSource === 'default') return;
    const active = ui.themeColorSource === 'system' ? colors : undefined;
    const seed = validHex(active?.seed) ? active.seed : ui.themeSeed ?? '#456b55';
    const style = document.createElement('style'); style.id = 'shale-dynamic-theme';
    style.textContent = materialThemeCss(seed, active); document.head.append(style);
    return () => style.remove();
  }, [ui.themeColorSource, ui.themeSeed, colors]);
}
/** The selected image stays local and is discarded after extracting one seed. */
export async function themeSeedFromImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) throw new Error('请选择不超过 20 MiB 的图片');
  const url = URL.createObjectURL(file), image = new Image();
  try { image.src = url; await image.decode(); return hexFromArgb(await sourceColorFromImage(image)); }
  finally { image.src = ''; URL.revokeObjectURL(url); }
}

const darkQuery = () => typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
function subscribeColorScheme(notify: () => void) {
  const query = darkQuery();
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
}
/** Live `prefers-color-scheme` (desktop OS appearance; Android WebView follows the activity's night mode). */
export function usePrefersDark(): boolean {
  return useSyncExternalStore(subscribeColorScheme, () => darkQuery()?.matches ?? false, () => false);
}
/** The body theme class for the saved base colour; `system` follows the platform appearance live. */
export function themeClass(theme: UiSettings['theme'] | undefined, prefersDark: boolean): 'theme-dark' | 'theme-light' {
  return theme === 'shale-dark' || theme === 'system' && prefersDark ? 'theme-dark' : 'theme-light';
}
