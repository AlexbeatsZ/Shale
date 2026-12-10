import { expect, it } from 'vitest';
import { argbFromHex, hexFromArgb, TonalPalette } from '@material/material-color-utilities';
import { materialScheme, materialThemeCss, themeClass } from './materialTheme';

it('seed changes every paired role with usable light and dark foreground contrast', () => {
  for (const dark of [false, true]) {
    const green = materialScheme('#456b55', dark), purple = materialScheme('#7855a4', dark);
    expect(green.primary).not.toBe(purple.primary);
    expect(green.surface).not.toBe(purple.surface);
    expect(green.onPrimary).not.toBe(green.primary);
    expect(purple.onSurface).not.toBe(purple.surface);
    const luminance = (color: number) => {
      const rgb = [(color >> 16) & 255, (color >> 8) & 255, color & 255].map(value => {
        const s = value / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
      });
      return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
    };
    for (const scheme of [green, purple]) for (const [foreground, background] of [[scheme.onPrimary, scheme.primary], [scheme.onSurface, scheme.surface], [scheme.onSecondaryContainer, scheme.secondaryContainer]]) {
      const a = luminance(foreground), b = luminance(background);
      expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toBeGreaterThanOrEqual(4.5);
    }
  }
  const css = materialThemeCss('#7855a4');
  expect(css).toContain('.theme-dark'); expect(css).toContain('--md-sys-color-on-primary:');
  expect(css).not.toContain('undefined');
});
it('keeps the actual Android palette tones instead of substituting a seed-only theme', () => {
  const tones = (seed: string) => {
    const palette = TonalPalette.fromInt(argbFromHex(seed));
    return Object.fromEntries([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100].map(tone => [String(tone), hexFromArgb(palette.tone(tone))]));
  };
  const colors = { seed: '#456b55', label: 'Android', palettes: { accent1: tones('#f00000'), accent2: tones('#0000ff'), accent3: tones('#00ff00'), neutral1: tones('#777777'), neutral2: tones('#888888') } };
  const scheme = materialScheme(colors.seed, false, colors);
  expect(hexFromArgb(scheme.primary)).toBe(colors.palettes.accent1['40']);
  expect(hexFromArgb(scheme.secondary)).toBe(colors.palettes.accent2['40']);
  expect(hexFromArgb(scheme.tertiary)).toBe(colors.palettes.accent3['40']);
});
it('maps the saved base colour to the body theme class, following the platform for system', () => {
  expect(themeClass('shale-dark', false)).toBe('theme-dark');
  expect(themeClass('shale-light', true)).toBe('theme-light');
  expect(themeClass('system', true)).toBe('theme-dark');
  expect(themeClass('system', false)).toBe('theme-light');
  expect(themeClass(undefined, true)).toBe('theme-light');
});
