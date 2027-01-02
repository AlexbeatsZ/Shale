import { boardBodyStart, inkRecord, isBoard } from '../contracts/board.js';
import { decodeText, maxMergeBytes } from './syncMerge.js';

// Keep BOMs and line endings byte-for-byte. The ordinary line diff can mistake
// two independent pen strokes appended at the same offset for an overlap.
export function decodeMergeSource(bytes: Buffer) {
  if (bytes[0] !== 45 && bytes[0] !== 0xef) return decodeText(bytes);
  if (bytes.includes(0)) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (isBoard(text)) return text;
    return bytes.length > maxMergeBytes ? null : text.replace(/^\uFEFF/, '');
  } catch { return null; }
}

// Scan records without expanding the coordinates of every stroke on three devices.
function records(text: string) {
  let pos = boardBodyStart(text);
  if (pos < 0) return null;
  while (text.startsWith('\n', pos) || text.startsWith('\r\n', pos)) pos += text[pos] === '\r' ? 2 : 1;
  const entries = new Map<string, string>([['header', text.slice(0, pos)]]);
  const marker = /<!-- (ink|block) ([a-f0-9-]+) ([^\r\n]+) -->\r?\n/y;
  while (pos < text.length) {
    while (text.startsWith('\n', pos) || text.startsWith('\r\n', pos)) pos += text[pos] === '\r' ? 2 : 1;
    if (pos >= text.length) break;
    marker.lastIndex = pos;
    const match = marker.exec(text);
    if (!match || entries.has(match[2])) return null;
    const [, kind, id, data] = match;
    let end = marker.lastIndex;
    if (kind === 'block') {
      const xy = data.split(' ').map(Number);
      if (xy.length !== 3 || xy.some(n => !Number.isSafeInteger(n)) || xy[2] < 16) return null;
      const close = '\n<!-- end ' + id + ' -->';
      const index = text.indexOf(close, end);
      if (index < 0) return null;
      end = index + close.length;
      if (text[end] === '\r') end++;
      if (text[end++] !== '\n') return null;
    } else if (!inkRecord(data)) return null;
    entries.set(id, text.slice(pos, end));
    pos = end;
  }
  return entries;
}

// Mojian NativeSyncMerge: reconcile stable IDs against the common base, keep
// remote stacking order, and place new local objects after their predecessor.
export function mergeBoard(base: string, local: string, remote: string): string | null {
  const old = records(base), ours = records(local), theirs = records(remote);
  if (!old || !ours || !theirs) return null;
  const selected = new Map<string, string>();
  for (const id of new Set([...old.keys(), ...ours.keys(), ...theirs.keys()])) {
    const a = old.get(id), b = ours.get(id), c = theirs.get(id);
    if (b !== c && b !== a && c !== a) return null;
    const chosen = b === a ? c : b;
    if (chosen !== undefined) selected.set(id, chosen);
  }
  const after = new Map<string, string[]>();
  let anchor = 'header';
  for (const id of ours.keys()) {
    if (!selected.has(id)) continue;
    if (theirs.has(id)) anchor = id;
    else {
      if (!after.has(anchor)) after.set(anchor, []);
      after.get(anchor)!.push(selected.get(id)!);
    }
  }
  const result: string[] = [];
  for (const id of theirs.keys()) {
    if (!selected.has(id)) continue;
    result.push(selected.get(id)!);
    for (const line of after.get(id) ?? []) result.push(line);
  }
  return result.join('');
}
