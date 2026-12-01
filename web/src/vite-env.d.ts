/// <reference types="vite/client" />
declare const __MATHJAX_VERSION__: string;
type MathJaxSvgGlyphs = Record<number, [height: number, depth: number, width: number, options: { p: string; ic?: number }]>;
declare const __MATHJAX_TEX_GLYPHS__: Record<string, MathJaxSvgGlyphs>;
declare const __APP_VERSION__: string;

// PixiJS ships the unsafe-eval plugin without a `types` export condition, so TS
// cannot resolve declarations for the subpath. It's a side-effect-only module.
declare module 'pixi.js/unsafe-eval';
declare module 'virtual:javascript-frame' {
  export const css: string;
  export const scriptPath: string;
}
