import { analyzeMarkdown, isEscaped, mathRegions, sourceLinePrefix } from '@shale/markdown-core';

const listPrefix = /^(.*?)([-+*]|\d+[.)])([ \t]+)$/;

/** Inline math can span pasted blank lines; its delimiters still own one formula. */
export function collapseInlineMath(text: string): string {
  let result = '', from = 0;
  for (const region of mathRegions(analyzeMarkdown(text), ['math'], { multilineInline: true })) {
    if (region.kind !== 'dollar' || !region.closed || region.display || !region.tex.includes('\n')) continue;
    const tex = region.tex;
    if ([...tex.matchAll(/%|\\[vV]erb\b/g)].some(match => !isEscaped(tex, match.index))) continue;
    const body = tex.split(/\r?\n/).map(line => line.trim()).filter(Boolean).join(' ');
    if (!body) continue;
    result += text.slice(from, region.bodyFrom) + body + (isEscaped(body, body.length) ? ' ' : '');
    from = region.bodyTo;
  }
  return result + text.slice(from);
}

/** Format standalone display formula source while retaining TeX's explicit row breaks. */
export function collapseDisplayMath(text: string): string {
  let result = '', from = 0;
  for (const region of mathRegions(analyzeMarkdown(text))) {
    if (region.kind !== 'dollar' || !region.closed || !region.display || !region.tex.includes('\n')) continue;
    const start = text.lastIndexOf('\n', region.openFrom - 1) + 1;
    const prefix = text.slice(start, region.openFrom);
    const list = listPrefix.exec(prefix);
    if (sourceLinePrefix(prefix) !== prefix && (!list || sourceLinePrefix(list[1]) !== list[1])) continue;
    const end = text.indexOf('\n', region.to);
    if (!/^[ \t]*(?:\^[\p{L}\p{N}-]+[ \t]*)?\r?$/u.test(text.slice(region.to, end < 0 ? text.length : end))) continue;

    // A real TeX comment ends at a physical newline. A verbatim argument can
    // give that newline and adjacent whitespace its own meaning.
    const tex = region.tex;
    if ([...tex.matchAll(/%|\\[vV]erb\b/g)].some(match => !isEscaped(tex, match.index))) continue;

    // A copied formula can have redundant Markdown hard-break markers before an
    // existing TeX row separator, on the prior line and on backslash-only lines.
    const cleaned = tex.replace(/(?<!\\)\\[ \t]*\r?\n(?:[ \t]*\\[ \t]*\r?\n)+[ \t]*(?=\\\\)/g, '');
    const body = cleaned.split(/\r?\n/).map(line => line.replace(/^[ \t]+|[ \t]+$/g, '')).filter(Boolean).join(' ');
    if (!body) continue;
    // A final odd backslash needs its following space; otherwise it escapes
    // the closing delimiter instead of representing a TeX control space.
    result += text.slice(from, region.bodyFrom) + body + (isEscaped(body, body.length) ? ' ' : '');
    from = region.bodyTo;
  }
  return result + text.slice(from);
}

/** Lay out known display delimiters without serializing or interpreting TeX. */
export function normalizeMathLayout(text: string, multilineOnly = false): string {
  const changes: { at: number; insert: string }[] = [];
  for (const region of mathRegions(analyzeMarkdown(text))) {
    if (region.kind !== 'dollar' || !region.closed || !region.display || !region.tex.trim()) continue;
    if (multilineOnly && !text.slice(region.bodyFrom, region.bodyTo).includes('\n')) continue;
    const start = text.lastIndexOf('\n', region.openFrom - 1) + 1;
    const prefix = text.slice(start, region.openFrom);
    const structural = sourceLinePrefix(prefix);
    const list = listPrefix.exec(prefix);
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
export function normalizeMathPasteLayout(text: string, before = '', layout: 'single-line' | 'own-line' = 'single-line'): string {
  const prefix = sourceLinePrefix(before) === before || /^(?:[ \t]*>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+$/.test(before) ? before : '';
  const source = prefix + text;
  const formatted = layout === 'single-line' ? collapseDisplayMath(source) : normalizeMathLayout(source, true);
  return formatted.slice(prefix.length);
}
