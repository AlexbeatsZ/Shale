import { RuleType, type Options } from '../rules';
import RuleBuilder, { type ExampleBuilder, type OptionBuilderBase } from './rule-builder';
import { collapseInlineMath } from '../../mathLayout';

class CollapseInlineMathOptions implements Options {}

@RuleBuilder.register
export default class CollapseInlineMath extends RuleBuilder<CollapseInlineMathOptions> {
  constructor() {
    super({ nameKey: 'rules.collapse-inline-math.name', descriptionKey: 'rules.collapse-inline-math.description',
      type: RuleType.SPACING, hasSpecialExecutionOrder: true });
  }
  get OptionsClass() { return CollapseInlineMathOptions; }
  apply(text: string) { return collapseInlineMath(text); }
  get exampleBuilders(): ExampleBuilder<CollapseInlineMathOptions>[] { return []; }
  get optionBuilders(): OptionBuilderBase<CollapseInlineMathOptions>[] { return []; }
}
