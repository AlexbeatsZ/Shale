import { projectChain } from './agentFolders';
import { excludedSources, visibleTopics, type MemorySources } from './agentMemorySources';
import { core, readDraft, topicNames, topicVersion } from './agentMemoryFiles';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';

export interface MemoryData { source: string; content: string }
interface Passage extends MemoryData { score: number; date: string; order: number; project: boolean }

const stop = new Set('这个 那个 什么 如何 之前 现在 可以 我们 我的 帮我 一下 还是 了吗 关于 有没有 有没 没有 的是 需要 一个 what when where which that this the how did does can for are and you our with please'.split(' '));

// Overlapping Han pairs avoid relying on system word segmentation for technical terms.
function terms(text: string) {
  const words = new Set<string>();
  for (const word of text.normalize('NFKC').toLowerCase().match(/\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{N}])+/gu) ?? []) {
    if (/^\p{Script=Han}/u.test(word)) {
      const chars = Array.from(word);
      for (let i = 1; i < chars.length; i++) words.add(chars[i - 1] + chars[i]);
    } else if (word.length > 1) words.add(word);
  }
  return words;
}

async function safePath(file: string, directory = false) {
  const info = await fs.lstat(file);
  if (!directory && !info.isFile()) throw Error('记忆必须位于学习目录中。');
  const real = await fs.realpath(file);
  const target = await fs.stat(real);
  if (directory ? !target.isDirectory() : !target.isFile() || target.nlink !== 1)
    throw Error('记忆路径必须指向正确且未硬链接的普通文件或目录。');
  return directory ? info : { ...info, size: target.size, dev: target.dev, ino: target.ino };
}

// Read one bounded snapshot. A concurrent rename must not substitute another file.
async function readText(file: string, limit: number) {
  const info = await safePath(file);
  if (info.size > limit || !info.size) return '';
  const handle = await fs.open(await fs.realpath(file), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await handle.stat();
    if (opened.dev !== info.dev || opened.ino !== info.ino || opened.nlink !== 1 || opened.size !== info.size) return '';
    const bytes = Buffer.alloc(info.size);
    const { bytesRead } = await handle.read(bytes);
    if (bytesRead !== info.size) return '';
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally { await handle.close(); }
}

const byRelevance = (a: Passage, b: Passage) => b.score - a.score || Number(b.project) - Number(a.project) ||
  b.date.localeCompare(a.date) || b.order - a.order;

async function collect(home: string, root: string, query: Set<string>, lookup?: MemorySources, projectName?: string) {
  const project = !!projectName;
  const folder = projectName ? root + '/' + projectName : root;
  const pinned: Passage[] = [], matches: Passage[] = [];
  const directory = path.join(home, '_Memory');
  let manual: string[] = [];
  try {
    await safePath(directory, true);
    if (query.size) manual = (await fs.readdir(directory, { withFileTypes: true }))
      .filter(entry => entry.isFile() && /^[^.].*\.md$/i.test(entry.name) &&
        !/^(memory|memory_summary)\.md$|^(raw|candidates?|rollout_summaries)([._-]|$)/i.test(entry.name))
      .map(entry => entry.name).sort().slice(0, 64);
  } catch (error: any) {
    if (error.code === 'ENOENT') return { pinned, matches };
    throw error;
  }
  let remaining = 2 * 1024 * 1024;
  const topics = (await topicNames(path.join(directory, 'Topics'))).map(key => 'Topics/' + key + '.md');
  const texts = new Map<string, string>(), sources = new Map<string, string>();
  for (const name of [...core, ...topics, ...manual]) {
    if (!remaining) break;
    let text: string;
    try {
      text = await readText(path.join(directory, name), Math.min(512 * 1024, remaining));
    } catch (error: any) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    remaining -= Buffer.byteLength(text);
    texts.set(name, text);
    if (name.startsWith('Topics/')) sources.set(name.slice(7, -3), text);
  }
  // During a catalog outage, leave manual notes available but omit unverified facts.
  const safeLookup = lookup && ((ids: string[]) => lookup(ids).catch(() => new Map<string, string>()));
  const excluded = await excludedSources(sources, root, projectName, safeLookup);
  const visible = visibleTopics(sources, excluded);
  const version = topicVersion(visible);
  for (const [key, text] of visible) texts.set('Topics/' + key + '.md', text);
  for (const [name, raw] of texts) {
    const draft = core.some(file => file === name) ? readDraft(raw, version) : undefined;
    const text = (draft?.content ?? raw).trim();
    if (!text) continue;
    const source = folder + '/_Memory/' + name;
    const resident = !!draft && (name === core[0] || !draft.current);
    if (resident && Buffer.byteLength(text) <= 1024) {
      pinned.push({ source, content: text, project, date: '', order: 0, score: 0 });
      continue;
    }
    const latest = name === 'Topics/preferences.md' || name === 'Topics/profile.md' ||
      (project && name === 'Topics/progress.md');
    if (!query.size && !resident && !latest) continue;
    const highlights: Passage[] = [];
    const overlap = (value: string) => {
      let count = 0;
      for (const word of terms(value)) if (query.has(word)) count++;
      return count;
    };
    const title = resident ? 0 : overlap(path.basename(name, '.md') + ' ' + (text.match(/^# (.+)/)?.[1] ?? ''));
    let order = 0;
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim() || /^#\s/.test(line)) continue;
      const citation = / · (\d{4}-\d{2}-\d{2}) \[\[\^msg-u-[a-f\d]{32}\]\]$/i.exec(line);
      const body = citation ? line.slice(0, citation.index) : line;
      for (const part of body.match(/.{1,242}/gu) ?? []) {
        // Yield during large scans so other main-process work can continue.
        if (order && order % 1024 === 0) await new Promise(resolve => setImmediate(resolve));
        const score = query.size ? overlap(part) * 2 + title : 0;
        const entry = { source, content: part + (citation?.[0] ?? ''), score, project, order: order++, date: citation?.[1] ?? '' };
        if (resident && (name === core[0] || entry.order < 2)) highlights.push(entry);
        if (latest) {
          highlights.push(entry);
          highlights.sort((a, b) => b.date.localeCompare(a.date) || b.order - a.order);
          highlights.length = Math.min(2, highlights.length);
        }
        if (score) {
          matches.push(entry);
          if (matches.length >= 64) matches.sort(byRelevance).splice(32);
        }
      }
    }
    pinned.push(...highlights);
  }
  return { pinned, matches };
}

// Keep the editable files authoritative. Neither cached summaries of past reads nor
// raw extraction results can reintroduce text removed from a topic by the user.
export async function readAgentMemory(home: string, folder: string, project?: string, question = '', contextWindow = 32768, lookup?: MemorySources) {
  const chain = projectChain(project);
  const query = terms(question.slice(0, 2048));
  for (const word of stop) query.delete(word);
  const global = await collect(home, folder, query, lookup);
  const scopes = [global];
  for (const scope of chain) scopes.push(await collect(path.join(home, scope), folder, query, lookup, scope));
  const nearest = [...scopes].reverse();
  const matches = nearest.flatMap(scope => scope.matches).sort(byRelevance);
  const pinned = nearest.flatMap(scope => scope.pinned);
  if (!pinned.length && !matches.length) return [];
  const { countTokens } = await import('gpt-tokenizer/encoding/o200k_base');
  const budget = Math.min(2048, Math.floor(contextWindow * .1));
  const selected = new Map<string, MemoryData>();
  const included = new Set<Passage>();
  const add = (entry: Passage, fraction: number) => {
    if (included.has(entry)) return;
    const { source, content } = entry;
    const old = selected.get(source);
    selected.set(source, { source, content: old ? old.content + '\n' + content : content });
    const json = [...selected.values()].map(item => JSON.stringify(item)).join('\n');
    if (Buffer.byteLength(json) <= 8192 * fraction && countTokens(json, { disallowedSpecial: new Set<string>() }) <= budget * fraction)
      included.add(entry);
    else if (old) selected.set(source, old);
    else selected.delete(source);
  };
  // Reserve room for a question-specific hit even when the standing summary is long.
  for (const item of pinned) add(item, matches.length ? .6 : 1);
  for (const item of matches.slice(0, 16)) add(item, 1);
  for (const item of pinned) add(item, 1);
  const order = new Map(scopes.flatMap(scope => scope.pinned).map((item, index) => [item.source, index]));
  return [...selected.values()].sort((a, b) => (order.get(a.source) ?? Infinity) - (order.get(b.source) ?? Infinity));
}
