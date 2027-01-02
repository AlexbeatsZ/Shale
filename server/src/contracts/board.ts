/** Works on both the raw UTF-8 file text and the editor's normalized text. */
export function boardBodyStart(text: string): number {
  const start = /^\uFEFF?---\r?\n/.exec(text);
  if (!start) return -1;
  const end = text.indexOf('\n---', start[0].length);
  const close = end > 0 && /^\n---\r?\n/.exec(text.slice(end, end + 6));
  return close && /^shale-board: 1\r?$/m.test(text.slice(start[0].length, end)) ? end + close[0].length : -1;
}
// Optional brush snapshot. Width in tenths of a mm, then pressure, flow and stability in percent.
export type Brush = { preset: 'notein' | 'onenote'; width: number; pressure: number; flow: number; stability: number };
export type InkColor = 'red' | 'blue';
export function inkRecord(data: string) {
  const match = /^([01]) (?:(red|blue) )?(?:(notein|onenote):(\d{1,2}):(\d{1,3}):(\d{1,3}):(\d{1,3}) )?([A-Za-z0-9+/]+={0,2})(?: outline:([A-Za-z0-9+/]+={0,2}))?$/.exec(data);
  if (!match) return;
  const [, straight, color, preset, width, pressure, flow, stability, encoded, outline] = match;
  if (outline && (straight === '1' || !preset)) return;
  let brush: Brush | undefined;
  if (preset === 'notein' || preset === 'onenote') {
    if (+width < 1 || +width > 20 || +pressure > (preset === 'notein' ? 400 : 100) || +flow > 200 || +stability > 100) return;
    brush = { preset, width: +width, pressure: +pressure, flow: +flow, stability: +stability };
  }
  return { straight: straight === '1', color: color as InkColor | undefined, brush, encoded, outline };
}

export const isBoard = (text: string) => boardBodyStart(text) >= 0;
