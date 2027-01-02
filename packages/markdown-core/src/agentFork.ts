import { agentPage, newAgentPage } from './agentPage.js';
import { contentTargets } from './contentTargets.js';
import { renameDefinition, rewriteContentLinks, type ReferenceRename } from './referenceEdits.js';
import { SourceDocument, type SourceChange } from './source.js';
import { analyzeMarkdown, type MarkdownModel } from './syntax.js';

// Branch the human-readable transcript only. Credentials, transient drafts,
// usage, recovery, tool records and compaction state belong to the old page.
export function forkAgentPage(model: MarkdownModel, path: string, answerId: string, tasks: string[] = []) {
  const page = agentPage(model);
  const index = page?.messages.findIndex(m => m.id === answerId && m.role === 'assistant') ?? -1;
  if (!page || page.error || index < 0) throw Error('所选回答已变化，请重新选择。');
  const answer = page.messages[index];
  const prefix = analyzeMarkdown(newAgentPage(page.effort, tasks) +
    model.text.slice(model.frontmatter!.to, answer.from + answer.text.length) + '\n', path);
  const targets = contentTargets(prefix).targets;
  const explicit: ReferenceRename[] = [];
  const markers: SourceChange[] = [];
  for (const target of targets) {
    if (!target.protectedSpans.length) continue;
    const { id } = target;
    const uuid = crypto.randomUUID().replaceAll('-', '');
    const to = target.kind === 'message' ? id.slice(0, 6) + uuid : id + '-' + uuid;
    explicit.push({ path, from: id, to });
    if (target.kind === 'range') for (const span of target.protectedSpans) {
      const from = prefix.text.indexOf('^' + id + ':', span.from) + 1;
      if (from <= span.from || from >= span.to) throw Error('无法定位分支的范围标记。');
      markers.push({ from, to: from + id.length, insert: to });
    }
    if (target.kind === 'message' && id.startsWith('msg-u-')) {
      const message = page.messages.find(m => m.id === id);
      if (message?.pins) {
        const from = target.from + message.text.length + '\n\n<!--shale-pins:'.length;
        markers.push({ from, to: from + id.length, insert: to });
      }
    }
  }
  const definitions = [...renameDefinition(prefix, explicit), ...markers];
  // Changing a link can shift a later unnamed diagram or equation. Recompute
  // linked targets against the original offsets, as in diagram migration.
  const tracked = targets.filter(t => !t.protectedSpans.length && prefix.text.includes(t.id));
  let derived: ReferenceRename[] = [];
  for (let pass = 0; pass <= tracked.length + 1; pass++) {
    const edits = [...definitions, ...rewriteContentLinks(prefix, path, [path], [...explicit, ...derived], true)];
    const doc = new SourceDocument(prefix.text);
    doc.apply(edits);
    const result = analyzeMarkdown(doc.text, path);
    const next = agentPage(result), after = contentTargets(result).targets;
    if (!next || next.error || next.messages.length !== index + 1 ||
        explicit.some(r => !after.some(t => t.id === r.to))) throw Error('分支校验失败，请检查消息或引用标记。');
    const resolved = tracked.map(t => {
      const offset = edits.reduce((pos, e) => e.to <= t.focus.from ? pos + e.insert.length - (e.to - e.from) : pos, t.focus.from);
      const found = after.find(n => n.kind === t.kind && n.focus.from === offset);
      if (!found) throw Error('无法定位分支中的引用。');
      return { path, from: t.id, to: found.id };
    });
    if (resolved.every((r, i) => r.to === derived[i]?.to)) return doc.text;
    derived = resolved;
  }
  throw Error('分支中的引用互相影响，无法生成独立对话。');
}
