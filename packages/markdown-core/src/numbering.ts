import type { Heading } from './metadata.js';
/** Every real H1 consumes a chapter; objects before the first H1 belong to chapter zero. */
export function chapterAt(headings: readonly Heading[], at: number): number {
  let chapter = 0;
  for (const heading of headings) { if (heading.from >= at) break; if (heading.level === 1) chapter++; }
  return chapter;
}
export function contentTargetName(id: string): string { return id.slice(id.indexOf('-') + 1); }
