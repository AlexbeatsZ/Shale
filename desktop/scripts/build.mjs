// Build the desktop app artifacts that electron-builder packages:
//   1. dist/                           — Electron main and separate app/guest preloads
//   2. .gen/server/dist/index.mjs      — the whole Express server as ONE bundled ESM file
//   3. .gen/server/public/             — the built web SPA (copied from server/public)
//
// Prereq: the repo-root `npm run build` must have run first (it produces
// server/dist + server/public). We bundle the COMPILED server (server/dist/index.js),
// not the TS source, so the `.js` import specifiers resolve cleanly.
import { build } from 'esbuild';
import { rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleServer } from '../../scripts/bundle-server.mjs';
import { buildInputMethod } from './build-input-method.mjs';
import { bundleTunnel } from './bundle-tunnel.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(here, '..');
const repoDir = path.resolve(desktopDir, '..');

const serverDistEntry = path.join(repoDir, 'server', 'dist', 'index.js');
const serverPublic = path.join(repoDir, 'server', 'public');
if (!existsSync(serverDistEntry) || !existsSync(serverPublic)) {
  console.error(
    '\n[desktop] Missing server/dist or server/public.\n' +
      '          Run `npm run build` at the repo root first.\n',
  );
  process.exit(1);
}

// 1) Electron main + preload -> dist/  (electron + node builtins stay external)
rmSync(path.join(desktopDir, 'dist'), { recursive: true, force: true });
await build({
  entryPoints: ['main.ts', 'preload.ts', 'webViewerPreload.ts'].map(name => path.join(desktopDir, 'src', name)),
  bundle: true,
  platform: 'node',
  // Guest selection conversion runs in a sandboxed browser preload.
  alias: { turndown: 'turndown/lib/turndown.browser.cjs.js' },
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  outdir: path.join(desktopDir, 'dist'),
  logLevel: 'info',
});

// 2) Server -> single ESM bundle. fsevents is an optional native dep of chokidar;
//    keep it external (chokidar swallows the require failure and falls back).
const genServer = path.join(desktopDir, '.gen', 'server');
await bundleServer(repoDir, genServer);
await bundleTunnel(process.platform, process.arch);
buildInputMethod();

console.log('[desktop] build complete → dist/ + .gen/server/');
