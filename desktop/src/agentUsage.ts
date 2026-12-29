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

export interface RequestUsage {
  step: number;
  input?: number;
  cached?: number;
  uncached?: number;
  output?: number;
  hitRate?: number;
}

export class TurnMeter {
  private total: Counts = {};
  incomplete = false;
  last?: number;
  /** Sampling metadata belongs to one response, never to the cumulative usage. */
  topP?: number;
  readonly steps: RequestUsage[] = [];
  constructor(private onRecord?: (step: RequestUsage) => void) {}
  record = (usage?: Meter) => {
    if (!usage) return;
    const input = usage.input_tokens ?? usage.prompt_tokens;
    const output = usage.output_tokens ?? usage.completion_tokens;
    const cached = usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens;
    if (!valid(input) || !valid(output)) this.incomplete = true;
    this.total = addUsage(this.total, { input, output, cached });
    if (valid(input) && valid(output)) this.last = input + output;
    const validCache = valid(input) && valid(cached) && cached <= input;
    const step: RequestUsage = {
      step: this.steps.length + 1,
      ...(valid(input) ? { input } : {}),
      ...(validCache ? { cached, uncached: input - cached, hitRate: input > 0 ? Math.round((cached / input) * 1000) / 10 : undefined } : {}),
      ...(valid(output) ? { output } : {}),
    };
    this.steps.push(step);
    this.onRecord?.(step);
  };
  snapshot() {
    return { counts: { ...this.total }, reports: this.steps.length, incomplete: this.incomplete };
  }
  result(window: number, estimate: number): AgentUsage {
    return { ...this.total, window, used: this.last ?? estimate, estimated: this.last === undefined };
  }
}
