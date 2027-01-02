export interface LinkTarget { path: string; fragment: string; alias: string | null }
export interface ResolvedTarget extends LinkTarget {
  status: 'resolved' | 'missing' | 'ambiguous' | 'external' | 'denied';
  candidates: string[];
}

/** Raw wiki fields retain source offsets and alias escapes for property edits. */
export function wikiLinkParts(raw: string, tableCell = false): { destination: string; alias: string | null; dividerFrom: number; dividerTo: number } {
  for (let at = 0; at < raw.length; at++) {
    if (raw[at] !== '|') continue;
    let escapes = 0;
    for (let before = at - 1; before >= 0 && raw[before] === '\\'; before--) escapes++;
    if (!tableCell && escapes % 2) continue;
    const from = at - (tableCell ? escapes % 2 : 0);
    return { destination: raw.slice(0, from), alias: raw.slice(at + 1), dividerFrom: from, dividerTo: at + 1 };
  }
  return { destination: raw, alias: null, dividerFrom: -1, dividerTo: -1 };
}

/** The only list of typed content-target ID namespaces. */
export const CONTENT_TARGET_NAMESPACES = ['fig', 'heading', 'eq', 'svg', 'mermaid', 'code', 'table', 'html', 'range', 'msg'] as const;
/** Matches a typed namespace prefix such as `table-` at the start of an ID. */
export const contentTargetPrefix = /^[\p{L}\p{N}_]+-/u;

export function isGlobalContentTarget(raw: string): boolean {
  const destination = raw.split(/(?<!\\)\|/, 1)[0].trim();
  return destination.startsWith('^');
}

/** Typed identities have one global reference spelling; #^ remains for ordinary blocks. */
export function isScopedContentTarget(raw: string): boolean {
  const target = parseLinkTarget(raw);
  if (/^[a-z][a-z\d+.-]*:/i.test(target.path)) return false;
  let fragment = target.fragment;
  try { fragment = decodeURIComponent(fragment); } catch { /* literal percent */ }
  return !isGlobalContentTarget(raw) && fragment.startsWith('^') && contentTargetPrefix.test(fragment.slice(1));
}

/** Normalized link destination without alias, as stored in metadata link occurrences. */
export function wikiDestination(raw: string, tableCell = false): string {
  const target = parseLinkTarget(raw, tableCell);
  return isGlobalContentTarget(raw) ? target.fragment : target.path + (target.fragment ? '#' + target.fragment : '');
}

export function parseLinkTarget(raw: string, tableCell = false): LinkTarget {
  const parts = wikiLinkParts(raw, tableCell);
  let destination = parts.destination.trim();
  if (destination.length >= 2) {
    const first = destination[0];
    const last = destination[destination.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      destination = destination.slice(1, -1).trim();
    }
  }
  const hashAt = destination.indexOf('#');
  const path = (isGlobalContentTarget(destination) ? '' : hashAt < 0 ? destination : destination.slice(0, hashAt))
    .replace(/\\\|/g, '|').trim();
  let fragment = isGlobalContentTarget(destination) ? destination : hashAt < 0 ? '' : destination.slice(hashAt + 1);
  // Page fragments are meaningful for paginated documents. A Markdown note has
  // headings and blocks instead, so an accidental `#page=1` must not turn into
  // a missing heading lookup.
  if (/\.(?:md|markdown)$/i.test(path) && /^page=\d+$/i.test(fragment)) fragment = '';
  return {
    path,
    fragment,
    alias: parts.alias?.replace(/\\\|/g, '|') ?? null,
  };
}

const keyOf = (value: string) => value.normalize('NFC').toLocaleLowerCase('en-US');
function normalizePath(value: string): string | null {
  const parts: string[] = [];
  for (const part of value.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') { if (!parts.length) return null; parts.pop(); }
    else parts.push(part);
  }
  return parts.join('/');
}

function prepareTarget(raw: string, sourcePath: string) {
  const target = parseLinkTarget(raw);
  const result = (status: ResolvedTarget['status'], path = target.path, candidates: string[] = []): ResolvedTarget =>
    ({ ...target, path, status, candidates });
  if (isGlobalContentTarget(raw)) return { terminal: result('missing') };
  if (/^(?:https?|mailto):/i.test(target.path)) return { terminal: result('external') };
  if (/^[a-z][a-z\d+.-]*:/i.test(target.path) || target.path.includes('\0')) return { terminal: result('denied') };
  if (isScopedContentTarget(raw)) return { terminal: result('denied') };
  if (!target.path) return { terminal: result('resolved', sourcePath) };
  const folder = sourcePath.split('/').slice(0, -1).join('/');
  const explicitRelative = /^\.\.?\//.test(target.path);
  let decoded = target.path;
  try { decoded = decodeURIComponent(decoded); } catch { /* literal percent is a valid filename */ }
  const normalized = normalizePath(explicitRelative ? `${folder}/${decoded}` : decoded);
  if (normalized === null) return { terminal: result('denied') };
  const extension = /\.[^/]+$/.test(normalized);
  const names = extension ? [normalized] : [normalized + '.md', normalized + '.markdown', normalized + '.board'];
  return { target, normalized, names, localNames: names.map((name) => folder ? `${folder}/${name}` : name),
    fallback: !explicitRelative && !target.path.startsWith('/'), result };
}

/** Reusable normalized exact/suffix lookup; mutations preserve ambiguity. */
export class TargetIndex {
  private files = new Set<string>();
  private exact = new Map<string, Set<string>>();
  private suffix = new Map<string, Set<string>>();
  constructor(files: Iterable<string> = []) { for (const file of files) this.add(file); }
  has(file: string): boolean { return this.files.has(file); }
  paths(): Iterable<string> { return this.files; }
  keysFor(file: string): string[] {
    const parts = keyOf(file).split('/');
    return parts.map((_, i) => parts.slice(i).join('/'));
  }
  private change(map: Map<string, Set<string>>, key: string, file: string, add: boolean) {
    if (add) { if (!map.has(key)) map.set(key, new Set()); map.get(key)!.add(file); }
    else { const matches = map.get(key); matches?.delete(file); if (!matches?.size) map.delete(key); }
  }
  add(file: string): boolean {
    if (this.files.has(file)) return false;
    this.files.add(file);
    const [exact, ...suffixes] = this.keysFor(file);
    this.change(this.exact, exact, file, true);
    for (const suffix of suffixes) this.change(this.suffix, suffix, file, true);
    return true;
  }
  delete(file: string): boolean {
    if (!this.files.delete(file)) return false;
    const [exact, ...suffixes] = this.keysFor(file);
    this.change(this.exact, exact, file, false);
    for (const suffix of suffixes) this.change(this.suffix, suffix, file, false);
    return true;
  }
  dependencies(raw: string, sourcePath: string): string[] {
    const prepared = prepareTarget(raw, sourcePath);
    if (prepared.terminal) return [];
    return [...new Set([...prepared.names!, ...(prepared.fallback ? prepared.localNames! : [])].map(keyOf))];
  }
  resolve(raw: string, sourcePath = '', accept: (path: string) => boolean = () => true): ResolvedTarget {
    const prepared = prepareTarget(raw, sourcePath);
    if (prepared.terminal) return prepared.terminal;
    const { names, localNames, fallback, normalized, result } = prepared;
    const match = (map: Map<string, Set<string>>, names: string[]) => {
      const found = new Set<string>();
      for (const name of names) for (const file of map.get(keyOf(name)) ?? []) if (accept(file)) found.add(file);
      return [...found];
    };
    let found = match(this.exact, names!);
    if (!found.length && fallback) found = match(this.exact, localNames!);
    if (!found.length && fallback) found = match(this.suffix, names!);
    // Models sometimes emit an absolute path copied from the desktop. Vault
    // indexes store relative paths, so resolve an absolute target by matching
    // its trailing Vault-relative path without exposing the machine prefix.
    if (!found.length && targetIsAbsolute(raw)) {
      const absolute = normalizeAbsolutePath(prepared.target.path);
      if (absolute) {
        found = [...this.files].filter((file) => accept(file) && (absolute === keyOf(file) || absolute.endsWith('/' + keyOf(file))));
      }
    }
    if (found.length === 1) return result!('resolved', found[0], found);
    return result!(found.length ? 'ambiguous' : 'missing', normalized, found.sort());
  }
}

export function resolveTarget(raw: string, sourcePath: string, files: readonly string[]): ResolvedTarget {
  // One-shot callers need no index allocation. Long-lived services own TargetIndex.
  const prepared = prepareTarget(raw, sourcePath);
  if (prepared.terminal) return prepared.terminal;
  const { names, localNames, fallback, normalized, result } = prepared;
  const keyed = files.map((file) => ({ file, key: keyOf(file) }));
  const match = (names: string[], suffix = false) => {
    const keys = names.map(keyOf);
    return keyed.filter(({ key }) => keys.some((name) => suffix ? key.endsWith('/' + name) : key === name)).map(({ file }) => file);
  };
  let found = match(names!);
  if (!found.length && fallback) found = match(localNames!);
  if (!found.length && fallback) found = match(names!, true);
  if (!found.length && targetIsAbsolute(raw)) {
    const absolute = normalizeAbsolutePath(prepared.target.path);
    if (absolute) found = files.filter((file) => absolute === keyOf(file) || absolute.endsWith('/' + keyOf(file)));
  }
  if (found.length === 1) return result!('resolved', found[0], found);
  return result!(found.length ? 'ambiguous' : 'missing', normalized, found.sort());
}

function targetIsAbsolute(raw: string): boolean {
  return /^\/?(?:[A-Za-z]:[\\/]|Users\/|Volumes\/|private\/)/.test(parseLinkTarget(raw).path.replace(/\\/g, '/')) || parseLinkTarget(raw).path.startsWith('/');
}

function normalizeAbsolutePath(value: string): string | null {
  const normalized = value.replace(/\\/g, '/').replace(/^\/+/, '').normalize('NFC').toLocaleLowerCase('en-US');
  return normalized || null;
}
