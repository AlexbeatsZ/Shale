/** Works on both the raw UTF-8 file text and the editor's normalized text. */
export function boardBodyStart(text: string): number {
  const start = /^\uFEFF?---\r?\n/.exec(text);
  if (!start) return -1;
  const end = text.indexOf('\n---', start[0].length);
  const close = end > 0 && /^\n---\r?\n/.exec(text.slice(end, end + 6));
  return close && /^shale-board: 1\r?$/m.test(text.slice(start[0].length, end)) ? end + close[0].length : -1;
}
export const isBoard = (text: string) => boardBodyStart(text) >= 0;
