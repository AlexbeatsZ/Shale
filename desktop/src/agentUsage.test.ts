import { expect, it } from 'vitest';
import { addUsage, TurnMeter } from './agentUsage';

it('distinguishes a reported zero from an unreported or impossible cache count', () => {
  const meter = new TurnMeter();
  meter.record({ input_tokens: 11544, output_tokens: 824, input_tokens_details: { cached_tokens: 0 } });
  expect(meter.result(258400, 0).cached).toBe(0);
  expect(addUsage(undefined, { input: 10 })).toEqual({ input: 10 });
  expect(addUsage(undefined, { input: 10, cached: 20 })).toEqual({ input: 10 });
  expect(addUsage(undefined, { cached: 2 })).toEqual({});
});

it('keeps the reported denominator across tool calls and model switches in either order', () => {
  const meter = new TurnMeter();
  meter.record({ input_tokens: 160, output_tokens: 20 });
  meter.record({ prompt_tokens: 80, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 } });
  const turn = meter.result(4096, 0);
  expect(turn).toMatchObject({ input: 240, output: 30, cached: 40, cacheReportedInput: 80, used: 90 });
  const other = { input: 20, cached: 0, output: 8 };
  for (const sum of [addUsage(turn, other), addUsage(other, turn)]) {
    expect(sum).toEqual({ input: 260, cached: 40, cacheReportedInput: 100, output: 38 });
    expect(addUsage(sum, { input: 250 })).toEqual({ ...sum, input: 510 });
  }
  expect(addUsage({ input: 120 }, other)).toMatchObject({ cached: 0, cacheReportedInput: 20 });
});
