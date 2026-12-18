import type { AgentUsage } from './agentTypes';

interface Meter {
  input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number };
  prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number };
}
const valid = (v?: number): v is number => v !== undefined && Number.isSafeInteger(v) && v >= 0;
export class TurnMeter {
  private total: Partial<AgentUsage> = {};
  last?: number;
  record = (usage?: Meter) => {
    if (!usage) return;
    const input = usage.input_tokens ?? usage.prompt_tokens;
    const output = usage.output_tokens ?? usage.completion_tokens;
    const cached = (usage.input_tokens_details ?? usage.prompt_tokens_details)?.cached_tokens;
    if (valid(input)) this.total.input = (this.total.input ?? 0) + input;
    if (valid(output)) this.total.output = (this.total.output ?? 0) + output;
    if (valid(cached)) this.total.cached = (this.total.cached ?? 0) + cached;
    if (valid(input) && valid(output)) this.last = input + output;
  };
  result(window: number, estimate: number): AgentUsage {
    return { ...this.total, window, used: this.last ?? estimate, estimated: this.last === undefined };
  }
}
