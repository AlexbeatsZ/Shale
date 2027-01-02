import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { serialize, deserialize } from 'node:v8';
import MiniSearch, { type AsPlainObject, type Options } from 'minisearch';
import { phoneticTokens, SEARCH_VERSION } from '@shale/search-core';

type Doc = Record<string, string>;
type Field = { length: number; words: string; frequencies: Uint32Array };
type Entry = { digest: string; fields: Field[] };
type Posting = AsPlainObject['index'][number][1];
type Query = { signal?: AbortSignal; text: string; prefix: boolean; fuzzy: number; phonetic: string[]; fields: string[] };
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest();
const keyFor = (doc: Doc) => hash(JSON.stringify([SEARCH_VERSION, doc])).toString('hex');
const tokenize: (s: string) => string[] = MiniSearch.getDefault('tokenize');
const normalize: (s: string) => string = MiniSearch.getDefault('processTerm');

// Compact per-file term frequencies. MiniSearch uses the number of unique
// tokens BEFORE normalization for BM25 field lengths, including empty tokens.
function pack(doc: Doc, fields: string[]): Field[] {
  return fields.map(field => {
    const tokens = field.startsWith('py_')
      ? phoneticTokens(doc[field.slice(3)]).join(' ').split(' ') : tokenize(doc[field]);
    const counts = new Map<string, number>();
    for (const token of tokens) {
      const term = normalize(token);
      if (term) counts.set(term, (counts.get(term) ?? 0) + 1);
    }
    return { length: new Set(tokens).size, words: [...counts.keys()].join('\n'),
      frequencies: Uint32Array.from(counts.values()) };
  });
}

// A match within d edits must preserve one of d+1 disjoint substrings.
// Only prefilter here. MiniSearch still verifies the distance and ranks hits.
function candidate(query: Query) {
  const tests = tokenize(query.text).map(normalize).filter(Boolean).map(term => {
    const distance = query.fuzzy < 1 ? Math.min(6, Math.round(term.length * query.fuzzy)) : query.fuzzy;
    const size = Math.floor(term.length / (distance + 1));
    const parts = size > 0 && distance > 0
      ? Array.from({ length: distance + 1 }, (_, i) => term.slice(size * i, size * (i + 1))) : [];
    return (word: string) => {
      if (query.prefix ? word.startsWith(term) : word === term) return true;
      if (!distance || Math.abs(word.length - term.length) > distance) return false;
      if (!size) return true;
      for (const part of parts) if (word.includes(part)) return true;
      return false;
    };
  });
  return (word: string) => {
    for (const test of tests) if (test(word)) return true;
    return false;
  };
}

export class SearchPages {
  private readonly keys = new Map<string, string>();
  private queue = Promise.resolve();
  constructor(private readonly directory: string, private readonly options: Options<Doc>,
    private readonly read: (rel: string) => Promise<Doc>) {}

  update(rel: string, doc: Doc | null) {
    if (!doc) this.keys.delete(rel);
    else this.keys.set(rel, keyFor(doc));
  }

  // Serialize page scans so typing rapidly cannot multiply the working set.
  scan(): Promise<void>;
  scan(query: Query): Promise<MiniSearch<Doc>>;
  scan(query?: Query): Promise<MiniSearch<Doc> | void> {
    const task = this.queue.then(() => this.collect(query));
    this.queue = task.then(() => {}, () => {});
    return task;
  }

  private async collect(query?: Query) {
    query?.signal?.throwIfAborted();
    const fields = this.options.fields;
    const pages = Array.from({ length: 128 }, () => new Map<string, string>());
    for (const [rel, digest] of this.keys) pages[hash(rel)[0] % pages.length].set(rel, digest);
    const matches = query && candidate(query);
    const phonetic = new Set(query?.phonetic);
    const payload = new MiniSearch(this.options).toJSON();
    const index = new Map<string, Posting>();
    const totals = fields.map(() => 0);
    await fs.mkdir(this.directory, { recursive: true }).catch(() => {});
    for (const [page, keys] of pages.entries()) {
      query?.signal?.throwIfAborted();
      if (!keys.size) continue;
      const file = path.join(this.directory, page + '.bin');
      // Warm restarts only inspect a short header. The body is checked on
      // first use, so a damaged page can never silently yield stale results.
      const signature = hash(JSON.stringify([...keys]));
      if (!query && await unchanged(file, signature)) continue;
      const cached = await readPage(file);
      const current = new Map<string, Entry>();
      let changed = cached.size !== keys.size;
      for (const [rel, digest] of keys) {
        let entry = cached.get(rel);
        if (entry?.digest !== digest) {
          changed = true;
          query?.signal?.throwIfAborted();
          if (this.keys.get(rel) !== digest) continue;
          let doc: Doc;
          try { doc = await this.read(rel); }
          catch (error) {
            if (this.keys.get(rel) !== digest || (error as NodeJS.ErrnoException).code === 'ENOENT') continue;
            throw error;
          }
          // An external write may already be visible before the watcher runs.
          // Never save its new postings under the previous document signature.
          if (this.keys.get(rel) !== digest || keyFor(doc) !== digest) continue;
          entry = { digest, fields: pack(doc, fields) };
        }
        current.set(rel, entry);
        if (!query || !matches) continue;
        const id = payload.documentCount++;
        payload.documentIds[id] = rel;
        payload.fieldLength[id] = entry.fields.map((field, i) => {
          totals[i] += field.length;
          return field.length;
        });
        for (const [i, field] of entry.fields.entries()) {
          const py = fields[i].startsWith('py_');
          if (!query.fields.includes(py ? fields[i].slice(3) : fields[i]) || (py && !phonetic.size)) continue;
          const { words, frequencies } = field;
          let start = 0;
          for (let j = 0; j < frequencies.length; j++) {
            const end = words.indexOf('\n', start);
            const term = words.slice(start, end < 0 ? words.length : end);
            start = end + 1;
            if (py ? !phonetic.has(term) : !matches(term)) continue;
            let posting = index.get(term);
            if (!posting) {
              posting = {};
              // Do not retain a whole page's word list via a substring.
              index.set(structuredClone(term), posting);
            }
            (posting[i] ??= {})[id] = frequencies[j];
          }
        }
      }
      if (changed && current.size === keys.size) await writePage(file, current, signature);
    }
    if (!query) return;
    payload.nextId = payload.documentCount;
    payload.averageFieldLength = totals.map(value => value / (payload.documentCount || 1));
    payload.index = [...index];
    return MiniSearch.loadJS(payload, this.options);
  }
}

async function unchanged(file: string, signature: Buffer) {
  try {
    const handle = await fs.open(file, 'r');
    try {
      const header = Buffer.alloc(32);
      return (await handle.read(header)).bytesRead === 32 && signature.equals(header);
    } finally { await handle.close(); }
  } catch { return false; }
}

async function readPage(file: string): Promise<Map<string, Entry>> {
  try {
    const bytes = await fs.readFile(file);
    const data = bytes.subarray(64);
    if (hash(data).equals(bytes.subarray(32, 64))) return deserialize(data);
  } catch { /* absent, interrupted or incompatible cache */ }
  return new Map();
}

async function writePage(file: string, entries: Map<string, Entry>, signature: Buffer) {
  const tmp = file + '.' + randomUUID();
  try {
    const data = serialize(entries);
    await fs.writeFile(tmp, Buffer.concat([signature, hash(data), data]), { mode: 0o600 });
    await fs.rename(tmp, file);
  } catch {
    await fs.unlink(tmp).catch(() => {});
  }
}
