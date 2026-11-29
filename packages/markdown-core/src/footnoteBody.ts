import { footnotes, type Footnote } from './footnotes.js';
import { stripQuotePrefix } from './blocks.js';
import { updateMarkdown, type MarkdownModel } from './syntax.js';
import type { SourceChange } from './source.js';

/** Editable text is a projection of the existing grammar-owned definition. */
export function footnoteBody(model: MarkdownModel, note: Footnote) {
  if (note.status !== 'resolved') return null;
  const definition = note.definitions[0];
  if (note.inline) return { from: definition.bodyFrom, to: definition.to - 1,
    text: model.text.slice(definition.bodyFrom, definition.to - 1), prefix: '', inline: true };
  const node = model.nodes.find(node => node.name === 'FootnoteDefinition' && node.from === definition.from);
  if (!node) return null;
  const start = model.text.lastIndexOf('\n', definition.from - 1) + 1;
  const container = model.text.slice(start, definition.from).replace(/[^>\t ]/g, ' ');
  const prefix = container + '    ';
  let to = Math.max(node.to, definition.bodyFrom);
  // Keep trailing spaces and our indented blank continuation lines editable.
  let end = model.text.indexOf('\n', to);
  to = end < 0 ? model.text.length : end;
  while (to < model.text.length) {
    end = model.text.indexOf('\n', to + 1);
    const line = model.text.slice(to + 1, end < 0 ? model.text.length : end);
    if (!line.startsWith(prefix) || line.trim()) break;
    to = end < 0 ? model.text.length : end;
  }
  const depth = (container.match(/>/g) ?? []).length;
  const indent = stripQuotePrefix(container, depth).replace(/\t/g, '    ').length + 4;
  const text = model.text.slice(definition.bodyFrom, to).split('\n').map((line, index) => {
    if (!index) return line;
    if (line.startsWith(prefix)) return line.slice(prefix.length);
    let value = stripQuotePrefix(line, depth), columns = 0, chars = 0;
    while (chars < value.length && columns < indent && /[\t ]/.test(value[chars])) {
      columns += value[chars] === '\t' ? 4 - columns % 4 : 1; chars++;
    }
    return value.slice(chars);
  }).join('\n');
  return { from: definition.bodyFrom, to, text, prefix, inline: false };
}

/** Only the definition body changes; IDs, containers and the rest of the note stay owned by the source. */
export function changeFootnoteBody(model: MarkdownModel, note: Footnote, text: string) {
  const body = footnoteBody(model, note);
  if (!body) throw new Error('脚注定义缺失或重复，请先在原文中修复');
  const value = text.replace(/\r\n|\r/g, '\n');
  const encoded = body.inline ? value : value.split('\n').map((line, index) => index ? body.prefix + line : line).join('\n');
  const original = model.text.slice(body.from, body.to);
  let left = 0, right = 0;
  while (left < original.length && left < encoded.length && original[left] === encoded[left]) left++;
  while (right < original.length - left && right < encoded.length - left && original[original.length - 1 - right] === encoded[encoded.length - 1 - right]) right++;
  const change: SourceChange = { from: body.from + left, to: body.to - right, insert: encoded.slice(left, encoded.length - right) };
  const nextText = model.text.slice(0, change.from) + change.insert + model.text.slice(change.to);
  const next = updateMarkdown(model, nextText, [{ fromA: change.from, toA: change.to, fromB: change.from, toB: change.from + change.insert.length }]);
  const updated = footnotes(next).notes.find(candidate => candidate.id === note.id);
  const nextBody = updated && footnoteBody(next, updated);
  if (!nextBody || updated!.status !== 'resolved' || nextBody.from !== body.from || nextBody.text !== value ||
      nextBody.to !== body.to + change.insert.length - (change.to - change.from))
    throw new Error('这次编辑会改变脚注边界，请在原文中修改');
  return { change, model: next };
}
