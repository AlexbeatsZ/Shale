import { mathRegions } from '@shale/markdown-core';
import { writingModel } from '../../analysis';
import { RuleType, type Options } from '../rules';
import { IgnoreTypes } from '../utils/ignore-types';
import RuleBuilder, { type ExampleBuilder, type OptionBuilderBase } from './rule-builder';

class RemoveHeadingBoldOptions implements Options {}

@RuleBuilder.register
export default class RemoveHeadingBold extends RuleBuilder<RemoveHeadingBoldOptions> {
  constructor() {
    super({ nameKey: 'rules.remove-heading-bold.name', descriptionKey: 'rules.remove-heading-bold.description',
      type: RuleType.HEADING, ruleIgnoreTypes: [IgnoreTypes.shaleMultiLineComments] });
  }
  get OptionsClass() { return RemoveHeadingBoldOptions; }
  apply(text: string) {
    if (!text.includes('**') && !text.includes('__')) return text;
    // TeX can contain Markdown delimiters. Preserve offsets and prevent a
    // marker inside math from pairing with one outside the formula.
    const masked: string[] = [];
    let start = 0;
    for (const region of mathRegions(writingModel(text))) {
      if (!region.closed) continue;
      const body = text.slice(region.from, region.to);
      if (!/[*_]/.test(body)) continue;
      masked.push(text.slice(start, region.from), body.replace(/[*_]/g, 'x'));
      start = region.to;
    }
    const { nodes, frontmatter } = writingModel(start ? masked.join('') + text.slice(start) : text);
    const parts: string[] = [];
    start = 0;
    for (const mark of nodes) {
      if (mark.name !== 'EmphasisMark' || mark.parent === null || mark.from < (frontmatter?.to ?? 0)) continue;
      const owner = nodes[mark.parent];
      if (owner.name !== 'StrongEmphasis') continue;
      let parent = owner.parent;
      while (parent !== null && !/^(ATXHeading[1-6]|BodyHeading)$/.test(nodes[parent].name))
        parent = nodes[parent].parent;
      if (parent === null) continue;
      parts.push(text.slice(start, mark.from));
      start = mark.to;
    }
    return start ? parts.join('') + text.slice(start) : text;
  }
  get exampleBuilders(): ExampleBuilder<RemoveHeadingBoldOptions>[] { return []; }
  get optionBuilders(): OptionBuilderBase<RemoveHeadingBoldOptions>[] { return []; }
}
