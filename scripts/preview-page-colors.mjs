import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destination = resolve(process.argv[2] ?? '/tmp/.agents/shale-page-colors/page-colors.html');
const css = await readFile(resolve(project, 'web/src/styles/shale.css'), 'utf8');
const sections = { light: css.slice(css.indexOf('/* ---------- Shale light'), css.indexOf('/* ---------- Shale dark')),
  dark: css.slice(css.indexOf('/* ---------- Shale dark')) };
const normalize = value => {
  if (/^#[\da-f]{6}$/i.test(value)) return value.toLowerCase();
  const gray = /^hsl\(0 0% (\d+)%\)$/.exec(value);
  if (gray) return '#' + Math.round(Number(gray[1])*2.55).toString(16).padStart(2, '0').repeat(3);
  const triplet = value.match(/^([\d.]+),\s*([\d.]+),\s*([\d.]+)$/);
  if (triplet) return '#' + triplet.slice(1).map(n => Number(n).toString(16).padStart(2, '0')).join('');
  throw new Error('Unsupported research color: ' + value);
};
const baseline = Object.fromEntries(Object.entries(sections).map(([mode, section]) => {
  const definitions = new Map([...section.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const common = new Map([...css.slice(0, css.indexOf('/* ---------- Shale light')).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
  const color = name => {
    let value = definitions.get(name) ?? common.get(name);
    const variable = /^var\((--[\w-]+)\)$/.exec(value);
    if (variable) return color(variable[1]);
    return normalize(value);
  };
  return [mode, { layers: ['--color-base-00', '--document-surface', '--document-nested-surface'].map(color),
    border: color('--document-border'), text: color('--color-base-100'),
    semantic: Object.fromEntries(['info', 'proof', 'warning', 'error', 'example'].map(key => [key, color('--callout-' + key)])) }];
}));
const bundled = await build({ entryPoints: [resolve(project, 'scripts/page-color-preview.mjs')], bundle: true, write: false,
  format: 'iife', platform: 'browser', target: 'es2022', minify: true, legalComments: 'inline' });
const template = await readFile(resolve(project, 'docs/previews/page-colors.template.html'), 'utf8');
const fragment = template.replace('<!--COLOR_BASELINE-->', `<script type="application/json" id="shale-color-baseline">${JSON.stringify(baseline)}</script>`)
  .replace('<!--COLOR_RUNTIME-->', `<script>${bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>`);
await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, fragment);
console.log(JSON.stringify({ destination, bytes: Buffer.byteLength(fragment), baseline }, null, 2));
