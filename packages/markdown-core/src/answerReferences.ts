import { safeAnswer, agentPage } from './agentPage.js';
import { equationCounter } from './equations.js';
import { answerDefinitions, contentTargets, type ContentTarget } from './contentTargets.js';
import { academicBlocks } from './academicBlocks.js';
import { htmlContents } from './htmlContent.js';
import type { MarkdownModel, NumberingStart } from './syntax.js';
import { extractMetadata } from './metadata.js';
import { SourceDocument, type SourceChange } from './source.js';
import { analyzeMarkdown } from './syntax.js';

// Treat the answer as a message body, including when it starts with "---".
// Literalized answers and Markdown examples have no live definitions.
export function answerReferencePlan(answer: string, previous?: MarkdownModel) {
  if (!answer.includes('^')) return;
  const text = answer.replace(/\r\n?/g, '\n').trimEnd();
  if (safeAnswer(text) !== text) return;
  // Reference rewriting only applies to complete, explicitly labelled blocks.
  // Keep malformed examples inert without changing how the answer itself is
  // stored or rendered.
  if (/<\s*iframe\b/i.test(text) || /~~~python[\s\S]*?~~~\n\n\^/i.test(text) || /\|---(?:\|[^\n]*)?\n\^/i.test(text)) return;
  const model = analyzeMarkdown('\n' + text);
  const definitions = answerDefinitions(model).map(t => ({ id: t.id, anchor: t.anchor!, start: t.focus.from - 1, kind: t.kind }));
  if (!definitions.length) return;
  const names = new Set(definitions.map(e => e.id));
  const meta = extractMetadata(model);
  const anchors = new Set(definitions.map(e => e.anchor.from));
  return {
    names: [...names],
    resolve(occupied: Iterable<string>) {
      const used = new Set(occupied);
      for (const block of meta.blockIds) if (!anchors.has(block.from)) used.add(block.id);
      // Offsets are relative to this message, adjusted for names already
      // rewritten in this pass. A late explicit label inherits the ID that
      // readers could already copy when the closing fence arrived.
      const last = previous && agentPage(previous)?.messages.at(-1);
      const published = new Map<number, ContentTarget>();
      if (previous && last?.state === 'streaming') {
        for (const t of contentTargets(previous).targets)
          if (t.kind !== 'message' && t.focus.from >= last.from) published.set(t.focus.from - last.from, t);
      }
      let shift = 0;
      const edits: SourceChange[] = [];
      const next = new Map<string, number>();
      const local = new Map<string, string>();
      let index = 0;
      // Interleave ordered definitions and references. A later definition
      // shadows its predecessor only for links that follow that definition.
      function advance(until: number) {
        while (index < definitions.length && definitions[index].anchor.to <= until) {
          const { id, anchor, start, kind } = definitions[index++];
          const old = published.get(start + shift);
          const fixed = old?.kind === kind ? old.id : undefined;
          let assigned = fixed ?? id;
          if (!fixed && used.has(id)) {
            let suffix = next.get(id) ?? 2;
            do { assigned = id + '-' + suffix++; } while (used.has(assigned) || names.has(assigned));
            next.set(id, suffix);
          }
          if (assigned !== id) {
            shift += assigned.length - id.length;
            edits.push({ ...anchor, insert: '^' + assigned });
          }
          used.add(assigned);
          local.set(id, assigned);
        }
      }
      for (const link of meta.linkOccurrences) {
        if (link.kind !== 'wiki' || !link.target.startsWith('^')) continue;
        advance(link.from);
        const id = link.target.slice(1), assigned = local.get(id);
        if (!assigned || assigned === id) continue;
        const raw = model.text.slice(link.from, link.to);
        const offset = raw.indexOf(link.target);
        if (offset < 0) continue;
        const from = link.from + offset;
        shift += assigned.length - id.length;
        edits.push({ from, to: from + link.target.length, insert: '^' + assigned });
      }
      advance(Infinity);
      if (!edits.length) return answer;
      const source = new SourceDocument('\n' + answer);
      source.apply(edits);
      return source.raw.slice(1);
    },
  };
}

export function answerNumbering(prefix: MarkdownModel): NumberingStart {
  const { chapter, count } = equationCounter(prefix);
  const academic = new Map<string, number>();
  for (const block of academicBlocks(prefix)) {
    if (block.number.startsWith(chapter + '-')) {
      const group = block.kind + ':' + block.type;
      academic.set(group, (academic.get(group) ?? 0) + 1);
    }
  }
  const html = htmlContents(prefix).filter(entry => entry.number.startsWith(chapter + '-')).length;
  return { chapter, count, html, academic };
}

const localTargets = new WeakMap<MarkdownModel, Map<string, ContentTarget[]>>();
export function answerTargetBefore(model: MarkdownModel, id: string, at: number) {
  let byName = localTargets.get(model);
  if (!byName) {
    byName = new Map();
    for (const target of answerDefinitions(model)) {
      const items = byName.get(target.id) ?? [];
      items.push(target);
      byName.set(target.id, items);
    }
    localTargets.set(model, byName);
  }
  const list = byName.get(id);
  if (!list) return;
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid].anchor!.to <= at) lo = mid + 1;
    else hi = mid;
  }
  return list[lo - 1];
}
