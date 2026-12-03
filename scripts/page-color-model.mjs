// Research preview only. No application theme settings are changed.
// sRGB/Oklab conversions: https://bottosson.github.io/posts/oklab/
// Transfer functions and relative luminance: https://www.w3.org/TR/css-color-4/
// HCT and harmonization reuse the project's locked Google MCU 0.3.0.
import { Hct, Blend, SchemeTonalSpot, argbFromHex, hexFromArgb, lstarFromArgb } from '../web/node_modules/@material/material-color-utilities/index.js';

export const methods = [
  ['fixed', '固定原灰'], ['current', '修复前主题映射'], ['rgb', 'RGB 位移'],
  ['linear', '线性 RGB 位移'], ['luminance', '相对亮度比例'],
  ['contrast', '层间对比比例'], ['hct', 'HCT 明度差'], ['oklab', 'OKLab 位移'],
];
export const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x));
export const rgb = hex => hex.slice(1).match(/../g).map(n => parseInt(n, 16) / 255);
export const hex = channels => '#' + channels.map(n => Math.round(clamp(n) * 255).toString(16).padStart(2, '0')).join('');
export const decode = n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
export const encode = n => n <= .0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - .055;
export const luminance = value => rgb(value).map(decode).reduce((s, n, i) => s + n * [.2126, .7152, .0722][i], 0);
export const tone = value => lstarFromArgb(argbFromHex(value));
export const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + .05) / (Math.min(luminance(a), luminance(b)) + .05);
export function oklab(value) {
  const [r, g, b] = rgb(value).map(decode);
  const l = Math.cbrt(.4122214708*r + .5363325363*g + .0514459929*b);
  const m = Math.cbrt(.2119034982*r + .6806995451*g + .1073969566*b);
  const s = Math.cbrt(.0883024619*r + .2817188376*g + .6299787005*b);
  return [.2104542553*l + .793617785*m - .0040720468*s,
    1.9779984951*l - 2.428592205*m + .4505937099*s,
    .0259040371*l + .7827717662*m - .808675766*s];
}
function oklabToLinear([L, a, b]) {
  const l = (L + .3963377774*a + .2158037573*b) ** 3;
  const m = (L - .1055613458*a - .0638541728*b) ** 3;
  const s = (L - .0894841775*a - 1.291485548*b) ** 3;
  return [4.0767416621*l - 3.3077115913*m + .2309699292*s,
    -1.2684380046*l + 2.6097574011*m - .3413193965*s,
    -.0041960863*l - .7034186147*m + 1.707614701*s];
}
const inGamut = channels => channels.every(n => n >= -1e-7 && n <= 1 + 1e-7);
// Preview policy: keep L and hue; reduce chroma by binary search. This is NOT
// CSS Color 4's local-MINDE gamut-mapping algorithm. Report that adjustment.
export function fromOklab(lab) {
  const target = [clamp(lab[0]), lab[1], lab[2]];
  let channels = oklabToLinear(target), adjusted = target[0] !== lab[0];
  if (!inGamut(channels)) {
    adjusted = true;
    let lo = 0, hi = 1;
    for (let i = 0; i < 24; i++) {
      const scale = (lo + hi) / 2;
      if (inGamut(oklabToLinear([target[0], target[1]*scale, target[2]*scale]))) lo = scale;
      else hi = scale;
    }
    channels = oklabToLinear([target[0], target[1]*lo, target[2]*lo]);
  }
  return { color: hex(channels.map(encode)), adjusted };
}
export function scheme(seed, dark) {
  const s = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), dark, 0);
  return Object.fromEntries(['surface', 'surfaceContainer', 'surfaceContainerLow', 'surfaceContainerHigh',
    'outlineVariant', 'primary', 'onPrimary', 'secondaryContainer', 'onSecondaryContainer',
    'onSurface', 'onSurfaceVariant'].map(key => [key, hexFromArgb(s[key])]));
}
export function pageBase(ref, kind, seed, custom) {
  if (kind === 'custom') return custom;
  if (kind === 'original') return ref.layers[0];
  // Pure sRGB white cannot carry chroma at L=1. Lower the experimental light
  // anchor explicitly instead of silently turning every tint back into white.
  const L = Math.min(.975, oklab(ref.layers[0])[0]);
  const direction = kind === 'warm' ? oklab('#a86b35') : kind === 'cool' ? oklab('#46779c') : oklab(seed);
  const length = Math.hypot(direction[1], direction[2]);
  const C = kind === 'theme' ? .015 : .012;
  return fromOklab([L, direction[1] / length * C, direction[2] / length * C]).color;
}
export function metrics(a, b) {
  const av = rgb(a), bv = rgb(b), al = oklab(a), bl = oklab(b);
  return {
    rgbVector: bv.map((v, i) => Math.round((v - av[i]) * 255)),
    rgbDistance: Math.hypot(...bv.map((v, i) => (v - av[i])*255)),
    linearVector: bv.map((v, i) => decode(v) - decode(av[i])),
    yDelta: luminance(b) - luminance(a), yRatio: luminance(b) / luminance(a),
    toneDelta: tone(b) - tone(a), okVector: bl.map((v, i) => v - al[i]),
    okDistance: Math.hypot(...bl.map((v, i) => v - al[i])), contrast: contrast(a, b),
  };
}
export function derive(ref, base, method, seed, dark) {
  const original = ref.layers, s = scheme(seed, dark);
  if (method === 'fixed') return { layers: original, border: ref.border, text: ref.text, adjusted: 0 };
  if (method === 'current') return { layers: [s.surface, s.surface, s.surfaceContainerLow], border: s.outlineVariant, text: s.onSurface, adjusted: 0 };
  const anchor = original[0], baseRgb = rgb(base), baseLinear = baseRgb.map(decode),
    baseLab = oklab(base), anchorLab = oklab(anchor), baseY = luminance(base), anchorY = luminance(anchor);
  let adjusted = 0;
  const transform = value => {
    let channels;
    if (method === 'hct') {
      const source = Hct.fromInt(argbFromHex(base));
      const targetTone = clamp(source.tone + tone(value) - tone(anchor), 0, 100);
      const output = Hct.from(source.hue, source.chroma, targetTone);
      if (output.chroma < source.chroma - 1 || Math.abs(output.tone - targetTone) > .5) adjusted++;
      return hexFromArgb(output.toInt());
    }
    if (method === 'oklab') {
      const target = oklab(value).map((v, i) => baseLab[i] + v - anchorLab[i]);
      const result = fromOklab(target); if (result.adjusted) adjusted++;
      return result.color;
    }
    if (method === 'rgb') channels = rgb(value).map((v, i) => baseRgb[i] + v - rgb(anchor)[i]);
    else if (method === 'linear') channels = rgb(value).map((v, i) => baseLinear[i] + decode(v) - decode(rgb(anchor)[i])).map(encode);
    else {
      const targetY = method === 'contrast'
        ? (baseY + .05) * (luminance(value) + .05) / (anchorY + .05) - .05
        : baseY * luminance(value) / anchorY;
      if (baseY < 1e-12) {
        if (targetY > 0) adjusted++;
        channels = [targetY, targetY, targetY].map(encode);
      } else channels = baseLinear.map(v => v * targetY / baseY).map(encode);
    }
    if (!inGamut(channels)) adjusted++;
    return hex(channels);
  };
  const layers = original.map(transform), border = transform(ref.border);
  return { layers, border, text: ref.text, adjusted };
}
export function semanticColors(ref, policy, seed, base) {
  return Object.fromEntries(Object.entries(ref.semantic).map(([key, value]) => [key,
    policy === 'fixed' ? value : hexFromArgb(Blend.harmonize(argbFromHex(value), argbFromHex(policy === 'theme' ? seed : base)))]));
}
