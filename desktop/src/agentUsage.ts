import type { AgentUsage } from './agentTypes';

interface Meter {
  input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number };
  prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number };
}
const valid = (v?: number): v is number => v !== undefined && Number.isSafeInteger(v) && v >= 0;
type Counts = Pick<AgentUsage, 'input' | 'cached' | 'output' | 'cacheReportedInput'>;

// Use the same denominator across tool calls within a turn and across turns.
export function addUsage(previous: Counts = {}, next: Counts): Counts {
  const total: Counts = {};
  let reported = 0;
  for (const { input, output, cached, cacheReportedInput } of [previous, next]) {
    if (valid(output)) total.output = (total.output ?? 0) + output;
    if (!valid(input)) continue;
    total.input = (total.input ?? 0) + input;
    const covered = cacheReportedInput ?? input;
    if (!valid(cached) || !valid(covered) || covered > input || cached > covered) continue;
    total.cached = (total.cached ?? 0) + cached;
    reported += covered;
  }
  if (total.cached !== undefined && reported !== total.input) total.cacheReportedInput = reported;
  return total;
}

export class TurnMeter {
  private total: Counts = {};
  last?: number;
  record = (usage?: Meter) => {
    if (!usage) return;
    const input = usage.input_tokens ?? usage.prompt_tokens;
    const output = usage.output_tokens ?? usage.completion_tokens;
    const cached = usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens;
    this.total = addUsage(this.total, { input, output, cached });
    if (valid(input) && valid(output)) this.last = input + output;
  };
  result(window: number, estimate: number): AgentUsage {
    return { ...this.total, window, used: this.last ?? estimate, estimated: this.last === undefined };
  }
}
