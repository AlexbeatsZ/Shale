import { HighlightStyle, LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { tags as t } from '@lezer/highlight';

/** Widget fences share the ordinary JavaScript parser, including in source mode. */
export function codeLanguage(info: string) {
  const name = info.trim().split(/\s+/, 1)[0].toLowerCase();
  return LanguageDescription.matchLanguageName(languages,
    name === 'js-widget' || name === 'javascript-widget' ? 'javascript' : name);
}

/** The same maintained language catalog used by fenced code, selected by full filename. */
export function fileLanguage(path: string) {
  const name = path.split('/').pop() ?? path;
  return LanguageDescription.matchFilename(languages, name)
    ?? (/\.jsonc?$/i.test(name) || /\.canvas$/i.test(name) ? codeLanguage('json') : null);
}

/**
 * Shale-style syntax colors (docs §19, "Variable editor/markdown"):
 * comment=faint, function=yellow, keyword=pink, string=green, operator/tag=red,
 * property=cyan, value/number=purple, important=orange. Colors are CSS variables
 * so the same style serves light & dark.
 *
 * Deliberately does NOT style markdown structure tags (emphasis, heading, link,
 * escape…) — Live Preview decorations own those. This is what fixes stray red
 * escapes/brackets that defaultHighlightStyle painted in body text.
 */
export const shaleHighlightStyle = HighlightStyle.define([
  { tag: t.comment, color: 'var(--text-faint)' },
  { tag: t.lineComment, color: 'var(--text-faint)' },
  { tag: t.blockComment, color: 'var(--text-faint)' },
  { tag: t.docComment, color: 'var(--text-faint)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: 'var(--color-yellow)' },
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--color-pink)' },
  { tag: [t.string, t.special(t.string), t.character, t.regexp], color: 'var(--color-green)' },
  { tag: [t.operator, t.tagName, t.angleBracket, t.derefOperator], color: 'var(--color-red)' },
  { tag: [t.propertyName, t.attributeName, t.definition(t.variableName)], color: 'var(--color-cyan)' },
  { tag: [t.number, t.bool, t.atom, t.null, t.unit, t.color, t.constant(t.variableName)], color: 'var(--color-purple)' },
  { tag: [t.annotation, t.self, t.changed], color: 'var(--color-orange)' },
  { tag: [t.className, t.namespace, t.typeName], color: 'var(--color-cyan)' },
  { tag: t.invalid, color: 'var(--text-error, var(--color-red))' },
]);
