// Generates desktop/src/startupLoader.ts: a CSS-only copy of the indeterminate
// loading indicator for the startup page, whose CSP allows no scripts.
//
// The shapes and timing come from the pinned @kyralabs/m3e-elements build (the
// same seven-shape Material sequence the renderer's LoadingIndicator draws).
// Each frame is resampled to a polygon with a fixed point count so CSS can
// interpolate clip-path between keyframes. Three nested layers reproduce the
// indicator's rotation: a linear global turn, a spring-driven quarter turn per
// morph, and the morphing shape itself.
//
// Usage: node desktop/scripts/generate-startup-loader.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const POINTS = 64;
const STEP_MS = 30;
const ACTIVE_SCALE = 38 / 48;
const output = fileURLToPath(new URL('../src/startupLoader.ts', import.meta.url));

// Load every chunk the element entry pulls in, then pick the helpers by name;
// chunk file names are content hashes that change between library versions.
const entry = new URL(import.meta.resolve('@kyralabs/m3e-elements/loading-indicator.js'));
const chunks = [...readFileSync(entry, 'utf8').matchAll(/from '([^']+)'|import '([^']+)'/g)].map(match => match[1] ?? match[2]);
const helpers = Object.assign({}, ...await Promise.all(chunks.map(chunk => import(new URL(chunk, entry).href))));
const { loadingIndicatorShapes, springDurationMillis, springValue } = helpers;
if (!loadingIndicatorShapes || !springDurationMillis || !springValue) throw new Error('Loading indicator helpers not found in @kyralabs/m3e-elements');

const tokens = readFileSync(fileURLToPath(import.meta.resolve('@kyralabs/m3e-tokens/components/loading-indicator-motion.css')), 'utf8');
const token = name => {
  const value = new RegExp(`--m3e-comp-loading-indicator-${name}:\\s*([^;}]+)`).exec(tokens)?.[1].trim();
  if (!value) throw new Error('Missing token ' + name);
  return value.endsWith('ms') ? parseFloat(value) : value.endsWith('s') ? parseFloat(value) * 1000 : parseFloat(value);
};
const spring = { dampingRatio: token('morph-spring-damping-ratio'), stiffness: token('morph-spring-stiffness') };
const morphInterval = token('morph-interval'), rotationDuration = token('rotation-duration');
const springMillis = springDurationMillis(spring, 0, 1, 0, token('morph-spring-visibility-threshold'));
const period = Math.max(morphInterval, springMillis);
const shapes = loadingIndicatorShapes(null, true, ACTIVE_SCALE);
const morphCount = shapes.morphs.length;

/** Resamples a closed M/L/C path to POINTS points equally spaced by arc length. */
function polygon(commands) {
  const dense = [];
  let x = 0, y = 0;
  for (const [type, ...v] of commands) {
    if (type === 'M' || type === 'L') { [x, y] = v; dense.push([x, y]); continue; }
    if (type === 'Q') {
      for (let i = 1; i <= 24; i++) {
        const t = i / 24, u = 1 - t;
        dense.push([u * u * x + 2 * u * t * v[0] + t * t * v[2], u * u * y + 2 * u * t * v[1] + t * t * v[3]]);
      }
      [x, y] = [v[2], v[3]]; continue;
    }
    if (type === 'C') {
      for (let i = 1; i <= 24; i++) {
        const t = i / 24, u = 1 - t;
        dense.push([
          u * u * u * x + 3 * u * u * t * v[0] + 3 * u * t * t * v[2] + t * t * t * v[4],
          u * u * u * y + 3 * u * u * t * v[1] + 3 * u * t * t * v[3] + t * t * t * v[5],
        ]);
      }
      [x, y] = [v[4], v[5]];
    }
  }
  dense.push(dense[0]);
  const lengths = [0];
  for (let i = 1; i < dense.length; i++) lengths.push(lengths[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const total = lengths.at(-1), points = [];
  let segment = 1;
  for (let i = 0; i < POINTS; i++) {
    const target = total * i / POINTS;
    while (lengths[segment] < target) segment++;
    const span = lengths[segment] - lengths[segment - 1] || 1, t = (target - lengths[segment - 1]) / span;
    const [ax, ay] = dense[segment - 1], [bx, by] = dense[segment];
    points.push(`${round(ax + (bx - ax) * t)}% ${round(ay + (by - ay) * t)}%`);
  }
  return `polygon(${points.join(',')})`;
}
const round = value => String(Math.round(value * 10) / 10);
const percent = (time, duration) => `${String(Math.round(time / duration * 1e5) / 1e3)}%`;
const samples = [...Array.from({ length: Math.ceil(springMillis / STEP_MS) }, (_, index) => index * STEP_MS), springMillis];

// Shape: every morph runs its spring, then holds the next shape until the period ends.
const morphDuration = morphCount * period, morphFrames = [];
for (let morph = 0; morph < morphCount; morph++) {
  for (const local of samples) {
    // A settled spring shows the next morph's start, so the hold until the next morph is constant.
    const path = local >= springMillis ? shapes.path((morph + 1) % morphCount, 0, 100) : shapes.path(morph, springValue(spring, Math.floor(local), 0, 1), 100);
    morphFrames.push(`${percent(morph * period + local, morphDuration)}{clip-path:${polygon(path)}}`);
  }
}
morphFrames.push(`100%{clip-path:${polygon(shapes.path(0, 0, 100))}}`);

// Quarter turn per morph along the same spring; four morphs make a full turn.
const turnDuration = 4 * period, turnFrames = [];
for (let morph = 0; morph < 4; morph++) {
  for (const local of samples) {
    const progress = local >= springMillis ? 1 : springValue(spring, Math.floor(local), 0, 1);
    turnFrames.push(`${percent(morph * period + local, turnDuration)}{rotate:${round(90 * (morph + 1) + 90 * progress)}deg}`);
  }
}
turnFrames.push('100%{rotate:450deg}');

const css = [
  '.loader{width:48px;height:48px;animation:loader-spin ' + rotationDuration + 'ms linear infinite}',
  '.loader-turn{width:100%;height:100%;animation:loader-turn ' + Math.round(turnDuration) + 'ms linear infinite;rotate:90deg}',
  '.loader-shape{width:100%;height:100%;background:currentColor;animation:loader-morph ' + Math.round(morphDuration) + 'ms linear infinite;clip-path:' + polygon(shapes.path(0, 0, 100)) + '}',
  '@keyframes loader-spin{to{rotate:360deg}}',
  `@keyframes loader-turn{${turnFrames.join('')}}`,
  `@keyframes loader-morph{${morphFrames.join('')}}`,
  '@media (prefers-reduced-motion:reduce){.loader,.loader-turn,.loader-shape{animation:none}}',
].join('');

writeFileSync(output, `// Generated by desktop/scripts/generate-startup-loader.mjs; do not edit by hand.
/** CSS-only indeterminate loading indicator for the script-free startup page. */
export const startupLoaderCss = ${JSON.stringify(css)};
/** Markup for {@link startupLoaderCss}; the caller supplies the status role and label. */
export const startupLoaderMarkup = '<div class="loader" aria-hidden="true"><div class="loader-turn"><div class="loader-shape"></div></div></div>';
`);
console.log(`startupLoader.ts: ${morphCount} morphs, period ${Math.round(period)}ms, spring ${Math.round(springMillis)}ms, ${css.length} bytes of CSS`);
