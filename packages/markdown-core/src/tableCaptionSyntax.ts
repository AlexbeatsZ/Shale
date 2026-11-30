import type { MarkdownConfig } from '@lezer/markdown';
export const tableCaptionParts = (text: string) => text.match(/^\[([^\]\n|]*)\|([^\]\n]*)\][\t ]*$/);
/** A separate block prevents the caption from absorbing the GFM table's first row. */
export const tableCaptionSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'TableCaption', block: true }],
  parseBlock: [{ name: 'TableCaption', before: 'BlockEffectMark',
    parse(cx, line) {
      if (line.indent - line.baseIndent >= 4 || !tableCaptionParts(line.text.slice(line.pos)) || !!tableCaptionParts(line.text.slice(line.pos))?.[1].trim()) return false;
      const from = cx.lineStart + line.pos, element = cx.elt('TableCaption', from, cx.lineStart + line.text.length);
      cx.nextLine(); cx.addElement(element); return true;
    },
    endLeaf(_cx, line) { return line.indent - line.baseIndent < 4 && !!tableCaptionParts(line.text.slice(line.pos)) && !tableCaptionParts(line.text.slice(line.pos))?.[1].trim(); },
  }],
};
