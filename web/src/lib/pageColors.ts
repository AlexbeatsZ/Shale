import { pageDefaults } from '../../../server/src/contracts/uiSettings';

export type PageKey = keyof typeof pageDefaults;
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map(n => n <= 10 ? n / 3294.6 : ((n / 255 + .055) / 1.055) ** 2.4);
  return .2126 * r + .7152 * g + .0722 * b;
}

export function pagePalette(key: PageKey, value: string) {
  const dark = key === 'pageColorDark';
  const base = /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : pageDefaults[key];
  const channels = rgb(base);
  const shift = (delta: number) => '#' + channels.map(n =>
    Math.min(255, Math.max(0, n + delta)).toString(16).padStart(2, '0')).join('');
  const step = dark ? 7 : -5;
  const surface = shift(step), nested = shift(2 * step);
  // Keep the original ink when legible. A user can choose a bright page in dark mode or vice versa.
  const backgrounds = [base, surface, nested].map(luminance);
  const contrast = (ink: string) => {
    const y = luminance(ink);
    return Math.min(...backgrounds.map(b => (Math.max(y, b) + .05) / (Math.min(y, b) + .05)));
  };
  const pure = contrast('#ffffff') > contrast('#000000') ? '#ffffff' : '#000000';
  const ink = (color: string, min: number) => contrast(color) >= min ? color : pure;
  const text = ink(dark ? '#dadada' : '#222222', 4.5);
  const border = shift(dark ? 41 : -31);
  return { base, surface, nested, text, border, tokens: {
    '--document-surface': surface, '--document-nested-surface': nested, '--document-border': border,
    '--document-pure': pure, '--color-base-00': base, '--color-base-05': shift(dark ? 3 : -3),
    '--color-base-10': shift(dark ? 6 : -5), '--color-base-20': shift(dark ? 8 : -9),
    '--color-base-25': shift(dark ? 12 : -28), '--color-base-30': shift(dark ? 24 : -31),
    '--color-base-35': shift(dark ? 33 : -43), '--color-base-40': shift(dark ? 55 : -66),
    '--color-base-50': ink(dark ? '#666666' : '#ababab', 2),
    '--color-base-60': ink(dark ? '#999999' : '#707070', 3),
    '--color-base-70': ink(dark ? '#b3b3b3' : '#5c5c5c', 3), '--color-base-100': text,
  } };
}

export function pageColorsCss(light = pageDefaults.pageColorLight as string, dark = pageDefaults.pageColorDark as string) {
  return (['pageColorLight', 'pageColorDark'] as const).map(key => {
    const mode = key === 'pageColorDark' ? 'dark' : 'light';
    const palette = pagePalette(key, mode === 'dark' ? dark : light);
    if (palette.base === pageDefaults[key]) return '';
    const declarations = Object.entries(palette.tokens).map(([k, v]) => k + ':' + v).join(';');
    return '.theme-' + mode + ' :is(.markdown-source-view,.markdown-preview,.agent-page,.whiteboard,.pdf-pages,.virtual-document-scroll){' + declarations + '}';
  }).join('');
}
