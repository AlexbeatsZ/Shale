import { analyzeMarkdown, mathRegions, sourceLinePrefix } from '@shale/markdown-core';

/** Lay out known display delimiters without serializing or interpreting TeX. */
export function normalizeMathLayout(text: string, multilineOnly = false): string {
  const changes: { at: number; insert: string }[] = [];
  for (const region of mathRegions(analyzeMarkdown(text))) {
    if (region.kind !== 'dollar' || !region.closed || !region.display || !region.tex.trim()) continue;
    if (multilineOnly && !text.slice(region.bodyFrom, region.bodyTo).includes('\n')) continue;
    const start = text.lastIndexOf('\n', region.openFrom - 1) + 1;
    const prefix = text.slice(start, region.openFrom);
    const structural = sourceLinePrefix(prefix);
    const list = /^(.*?)([-+*]|\d+[.)])([ \t]+)$/.exec(prefix);
    let continuation: string;
    if (structural === prefix) continuation = prefix;
    else if (list && sourceLinePrefix(list[1]) === list[1])
      continuation = list[1] + ' '.repeat(list[2].length) + list[3];
    else continue; // Display syntax embedded in ordinary prose: no structural guess.
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const openingEnd = text.indexOf('\n', region.bodyFrom);
    const firstEnd = openingEnd < 0 ? region.bodyTo : Math.min(openingEnd, region.bodyTo);
    if (text.slice(region.bodyFrom, firstEnd).trim()) changes.push({ at: region.bodyFrom, insert: eol + continuation });
    const closingStart = text.lastIndexOf('\n', region.bodyTo - 1) + 1;
    const beforeClose = text.slice(closingStart, region.bodyTo);
    if (closingStart === start || sourceLinePrefix(beforeClose) !== beforeClose)
      changes.push({ at: region.bodyTo, insert: eol + continuation });
    // Fill missing quote continuation only within the shared, closed formula range.
    // Existing prefixes and whitespace remain byte-for-byte intact.
    const quoteTokens = continuation.match(/^[ \t]*(?:>[ \t]?)+/)?.[0];
    const depth = quoteTokens?.match(/>/g)?.length ?? 0;
    if (depth) for (let at = openingEnd + 1; openingEnd >= 0 && at <= region.bodyTo; ) {
      let cursor = at, present = 0;
      while (present < depth) {
        const match = /^ {0,3}>[ \t]?/.exec(text.slice(cursor, region.bodyTo));
        if (!match) break;
        cursor += match[0].length; present++;
      }
      if (!present) changes.push({ at, insert: continuation });
      else if (present < depth) changes.push({ at: cursor, insert: '> '.repeat(depth - present) });
      const next = text.indexOf('\n', at);
      if (next < 0 || next >= region.bodyTo) break;
      at = next + 1;
    }
  }
  let result = text;
  for (const change of changes.sort((a, b) => b.at - a.at)) result = result.slice(0, change.at) + change.insert + result.slice(change.at);
  return result;
}

/** Only structural text before the paste may contribute continuation prefixes. */
export function normalizeMathPasteLayout(text: string, before = ''): string {
  const prefix = sourceLinePrefix(before) === before || /^(?:[ \t]*>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+$/.test(before) ? before : '';
  return normalizeMathLayout(prefix + text, true).slice(prefix.length);
}
