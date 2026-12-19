import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

export const core = ['memory_summary.md', 'MEMORY.md'] as const;
export const defaults: Record<string, string> = {
  preferences: '学习偏好', profile: '学习背景', decisions: '决定', progress: '学习进度', pitfalls: '易错点',
};
export function validTopic(name: string) {
  return name.length <= 64 && /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(name) &&
    !/^(?:con|prn|aux|nul|com\d|lpt\d|raw|candidates?|rollout-summaries|memory)(?:-|$)/.test(name);
}
export async function topicNames(directory: string) {
  try {
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || path.relative(directory, await fs.realpath(directory)))
      throw Error('记忆目录不能通过符号链接读取。');
    const keys = Object.keys(defaults);
    const rank = (key: string) => keys.includes(key) ? keys.indexOf(key) : keys.length;
    return (await fs.readdir(directory)).filter(file => file.endsWith('.md') && validTopic(file.slice(0, -3)))
      .map(file => file.slice(0, -3)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'en'));
  } catch (error: any) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export const factPattern = /^- (.+) · (\d{4}-\d\d-\d\d) \[\[\^(msg-u-[a-f0-9]{32})\]\]$/;
const digest = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);
export function topicVersion(files: Map<string, string>) {
  return digest(JSON.stringify([...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, text]) => [key, text.replace(/\r\n/g, '\n').trim()])));
}

// A synchronized draft can arrive before or after its sources. Never retrieve a
// generated paragraph against another revision, even if a batch was interrupted.
const start = '<!-- shale-memory ';
const end = '<!-- /shale-memory -->';
const region = /<!-- shale-memory ([a-f0-9]{24}) ([a-f0-9]{24}) -->\r?\n([\s\S]*?)\r?\n<!-- \/shale-memory -->/;
export function readDraft(text: string, version: string) {
  const match = region.exec(text);
  if (!match) return { content: text.includes(start) || text.includes(end) ? '' : text, current: false,
    locked: text.includes(start) || text.includes(end) };
  const outside = text.replace(region, '');
  const body = match[3].replace(/\r\n/g, '\n');
  const edited = digest(body) !== match[2];
  const current = version === match[1];
  if (outside.includes(start) || outside.includes(end)) return { content: '', current: false, locked: true };
  return { content: current ? text.replace(region, () => body) : outside, current, locked: edited };
}
export function updateDraft(text: string, version: string, body: string) {
  if (readDraft(text, version).locked) return text;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const block = [start + version + ' ' + digest(body) + ' -->', body, end].join('\n').replace(/\n/g, newline);
  return region.test(text) ? text.replace(region, () => block) : text + (text ? newline + newline : '') + block + newline;
}
