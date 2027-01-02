import { fileTitleError } from '@shale/search-core';

export function needsAgentTitle(path: string) {
  return /(?:^|\/)(?:新建对话|学习对话)(?: [1-9]\d*)?\.md$/.test(path);
}

// Treat model output as a single filename stem, never as a path.
export function titledPath(from: string, raw: string, siblings: string[], explicit = false): string | undefined {
  if (!explicit && !needsAgentTitle(from)) return;
  const stem = raw.trim().normalize('NFC')
    .replace(/^(?:标题|title)\s*[：:]\s*/i, '')
    .replace(/^[「“"'《`]+|[」”"'》`]+$/gu, '')
    .replace(/\.md$/i, '').replace(/[<>:"|?*#\[\]^]/gu, ' ')
    .replace(/[ \t]+/g, ' ').trim().replace(/[.。]+$/u, '').trim();
  if (!stem || stem.startsWith('.') || /[\/\\\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(stem) ||
      !/[\p{L}\p{N}]/u.test(stem) || Array.from(stem).length > 60 ||
      /^(?:none|untitled|新对话|未命名|(?:新建对话|学习对话)(?: \d+)?)$/i.test(stem) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(stem) || fileTitleError(stem)) return;
  const key = (value: string) => value.normalize('NFC').toLowerCase();
  const taken = new Set(siblings.map(key));
  let name = stem + '.md';
  if (explicit && key(name) === key(from.split('/').at(-1)!)) return;
  for (let n = 1; taken.has(key(name)); n++) name = stem + ' ' + n + '.md';
  return from.slice(0, from.lastIndexOf('/') + 1) + name;
}

export function titleInput(question: string, answer: string) {
  const excerpt = (s: string) => Array.from(s.slice(0, 1200)).slice(0, 600).join('');
  return JSON.stringify({
    question: excerpt(question.replace(/^(?:\s*@[\p{L}\p{M}\p{N}_-]+\s+)+/u, '').replace(/!\[\[[^\]\n]*\]\]/g, '[图片]').trim()),
    answer: excerpt(answer.trim()),
  });
}
