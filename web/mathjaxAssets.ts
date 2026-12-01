import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Plugin } from 'vite';
import { fileURLToPath } from 'node:url';
import { mathPackages, MATHJAX_PACKAGE_VERSION } from '../packages/markdown-core/src/mathPackages';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('mathjax/package.json'));
const fontRoot = dirname(require.resolve('@mathjax/mathjax-tex-font/package.json'));
const newCmPackage = '@mathjax/mathjax-newcm-font';
export const mathJaxVersion: string = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (mathJaxVersion !== MATHJAX_PACKAGE_VERSION) throw new Error('MathJax package descriptors require a version review');
if (require(`${newCmPackage}/package.json`).version !== mathJaxVersion) {
  throw new Error('New Computer Modern glyph tables require a MathJax version review');
}

// Select the upstream SVG paths and metrics at build time. The main font stays mathjax-tex.
const { normal } = require(`${newCmPackage}/cjs/svg/normal.js`);
const { largeop } = require(`${newCmPackage}/cjs/svg/largeop.js`);
const contourIntegrals = [0x222F, 0x2230];
const diagonalDots = [0x22F0, 0x22F1];
function selectGlyphs(table: Record<number, [number, number, number, { p: string }]>, codepoints: number[]) {
  return Object.fromEntries(codepoints.map(codepoint => {
    const glyph = table[codepoint];
    if (!glyph?.[3]?.p) throw new Error(`Missing New Computer Modern path for U+${codepoint.toString(16)}`);
    return [codepoint, glyph];
  }));
}
const texGlyphs = {
  normal: selectGlyphs(normal, [...contourIntegrals, ...diagonalDots]),
  '-smallop': selectGlyphs(normal, contourIntegrals),
  '-largeop': selectGlyphs(largeop, contourIntegrals),
};

/** Keep component-relative URLs intact for MathJax's extension/font loader. */
export function mathJaxAssets(): Plugin {
  const prefix = `assets/mathjax-${mathJaxVersion}/`;
  const assets = new Map<string, string>([
    ['startup.js', join(root, 'startup.js')],
    ['core.js', join(root, 'core.js')],
    ['input/tex.js', join(root, 'input/tex.js')],
    ['output/svg.js', join(root, 'output/svg.js')],
    ['fonts/mathjax-tex/svg.js', join(fontRoot, 'svg.js')],
    ['ui/safe.js', join(root, 'ui/safe.js')],
    ['LICENSE', join(root, 'LICENSE')],
    ['newcm-NOTICE', fileURLToPath(new URL('./mathjax/newcm-NOTICE', import.meta.url))],
  ]);
  for (const entry of mathPackages) {
    if (entry.component.startsWith('[shale]/')) {
      const file = entry.component.slice('[shale]/'.length);
      assets.set(`native/${file}`, fileURLToPath(new URL(`./mathjax/${entry.id}/${file}`, import.meta.url)));
      assets.set(`native/${entry.id}-LICENSE`, fileURLToPath(new URL(`./mathjax/${entry.id}/LICENSE`, import.meta.url)));
    }
  }
  for (const extension of ['bbm', 'bboldx', 'dsfont', 'mhchem']) {
    const name = `mathjax-${extension}-font-extension`;
    const directory = dirname(require.resolve(`@mathjax/${name}/package.json`));
    assets.set(`fonts/${name}/svg.js`, join(directory, 'svg.js'));
  }
  for (const [directory, target] of [
    [join(root, 'input/tex/extensions'), 'input/tex/extensions'],
  ]) {
    for (const file of readdirSync(directory)) {
      if (file.endsWith('.js')) assets.set(`${target}/${file}`, join(directory, file));
    }
  }
  return {
    name: 'local-mathjax-assets',
    config: () => ({ define: { __MATHJAX_TEX_GLYPHS__: JSON.stringify(texGlyphs) } }),
    configureServer(server) {
      server.middlewares.use(`${server.config.base}${prefix}`, (req, res, next) => {
        const file = assets.get((req.url ?? '').split('?')[0].replace(/^\//, ''));
        if (!file) return next();
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/plain; charset=utf-8');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [name, file] of assets) {
        this.emitFile({ type: 'asset', fileName: prefix + name, source: readFileSync(file) });
      }
    },
  };
}
