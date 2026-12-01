import { RuleType, type Options } from '../rules';
import RuleBuilder, { type ExampleBuilder, type OptionBuilderBase } from './rule-builder';
import { collapseDisplayMath } from '../../mathLayout';

class CollapseDisplayMathOptions implements Options {}

@RuleBuilder.register
export default class CollapseDisplayMath extends RuleBuilder<CollapseDisplayMathOptions> {
  constructor() {
    super({
      nameKey: 'rules.collapse-display-math.name',
      descriptionKey: 'rules.collapse-display-math.description',
      type: RuleType.SPACING,
      hasSpecialExecutionOrder: true,
    });
  }
  get OptionsClass() { return CollapseDisplayMathOptions; }
  apply(text: string) { return collapseDisplayMath(text); }
  get exampleBuilders(): ExampleBuilder<CollapseDisplayMathOptions>[] { return []; }
  get optionBuilders(): OptionBuilderBase<CollapseDisplayMathOptions>[] { return []; }
}
