import { agentPage, contentTargets } from '@shale/markdown-core';
import { writingModel } from './analysis';

/** Let ordinary prose follow the vault rules. A message header, a pin snapshot
 * and the offsets inside an automatically referenced answer are storage data. */
export function formatWithMessageProtection(text: string, format: (source: string) => string) {
  if (!text.startsWith('---') || !text.includes('shale-page')) return format(text);
  const model = writingModel(text);
  const page = agentPage(model);
  if (!page) return format(text);
  if (page.error) return text;
  const { targets } = contentTargets(model);
  const messages = targets.filter(target => target.kind === 'message');
  const automatic = targets.filter(target => !target.protectedSpans.length);
  const parts: string[] = [];
  let key = '\uE025';
  while (text.includes(key)) key += '\uE025';
  let cursor = 0, masked = '';
  const protect = (from: number, to: number) => {
    masked += text.slice(cursor, from) + key + parts.length + '\uE026';
    parts.push(text.slice(from, to));
    cursor = to;
  };
  for (const [i, target] of messages.entries()) {
    const message = page.messages[i];
    const start = text.lastIndexOf('\n', target.anchor!.from) + 1;
    const end = text.indexOf('\n', target.anchor!.to);
    if (message.state === 'streaming' || automatic.some(t => t.from >= target.from && t.to <= target.to)) {
      protect(start, target.to);
    } else {
      protect(start, end);
      if (message.pins) protect(message.from + message.text.length + 2, target.to);
    }
  }
  const formatted = format(masked + text.slice(cursor));
  let restored = 0;
  const output = formatted.replace(new RegExp(key + '\\d+\uE026', 'g'), token =>
    restored < parts.length && token === key + restored + '\uE026' ? parts[restored++] : token);
  if (restored !== parts.length || output.includes(key)) return text;
  const after = writingModel(output);
  const next = agentPage(after);
  if (!next || next.error || next.id !== page.id || next.effort !== page.effort ||
      next.messages.length !== messages.length || next.messages.some((m, i) =>
        m.id !== page.messages[i].id || !!m.pins !== !!page.messages[i].pins)) return text;
  const ids = new Set(contentTargets(after).targets.map(t => t.id));
  return targets.every(t => ids.has(t.id)) ? output : text;
}
