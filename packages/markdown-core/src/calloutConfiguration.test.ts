import { expect, it } from 'vitest';
import { parseCalloutConfiguration, calloutTypeDefinition, calloutConfigurationExample } from './calloutConfiguration.js';

it('shares arbitrary type keys and labels without deriving identity from the label', () => {
  const configuration = parseCalloutConfiguration('\uFEFF// comment\n{"types":{"PROOF":{"label":"Demonstration","icon":"lucide-check-circle","color":"34, 197, 94",},"my-result":{},"解答":{"label":"Answer"}}}');
  expect(calloutTypeDefinition(configuration, 'proof')).toEqual({ label: 'Demonstration', icon: 'lucide-check-circle', color: '34, 197, 94' });
  expect(calloutTypeDefinition(configuration, 'my-result').label).toBe('My result');
  expect(calloutTypeDefinition(configuration, '解答').label).toBe('Answer');
  expect(calloutTypeDefinition(configuration, 'unknown').label).toBe('Unknown');
});
it.each([
  '{ broken', '{}', '{"types":[]}', '{"types":{"proof":{"colour":"red"}}}',
  '{"types":{"proof":{"label":""}}}', '{"types":{"proof":{"label":"A","label":"B"}}}',
  '{"types":{"proof":{},"PROOF":{}}}', '{"types":{"bad type":{}}}', '{"types":{},"other":true}',
])('rejects malformed/ambiguous definitions: %s', source => {
  expect(() => parseCalloutConfiguration(source)).toThrow(/Callout 配置第 \d+ 行/);
});
it('creates editable labels for existing types without overriding theme colors/icons', () => {
  const configuration = parseCalloutConfiguration(calloutConfigurationExample());
  expect(configuration.types.proof).toEqual({ label: 'Proof' });
  expect(configuration.types.definition).toEqual({ label: 'Definition' });
  expect(parseCalloutConfiguration('{"types":{}}')).toEqual({ types: {} });
});
it('treats prototype-shaped keys as ordinary data', () => {
  const configuration = parseCalloutConfiguration('{"types":{"__proto__":{"label":"Custom"}}}');
  expect(calloutTypeDefinition(configuration, '__proto__').label).toBe('Custom');
  expect(calloutTypeDefinition(configuration, 'constructor').label).toBe('Constructor');
});
