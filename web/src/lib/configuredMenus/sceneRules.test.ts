import { describe, expect, it } from 'vitest';
import { compileMenuConfig, parseMenuConfig } from './config';
import { changeSceneRule } from './sceneRules';
import { transformMenu } from './transform';

describe('scene menus', () => {
  const when = { contexts: ['link'], split: true, selection: 'text' as const };
  const sample = '{\n  // Keep my menu\n  "version":1, "rules":[{"match":{"id":"a"},"title":"renamed"}],\n}';
  const menu = (source: string, split = true, selection = true, kind = 'link') => {
    const parsed = parseMenuConfig('menu.jsonc', source);
    expect(parsed.diagnostics).toEqual([]);
    return transformMenu([{ id: 'a', label: 'first' }, { id: 'b', label: 'second' }], compileMenuConfig([parsed.config!]),
      { kind, split, selection: { text: selection ? 'x' : '' } }).map(item => item.label);
  };
  it('reorders and hides only for the selected object, layout and selection', () => {
    const next = changeSceneRule(sample, when, 'b', { move: { parent: null, before: 'a' } });
    expect(menu(next)).toEqual(['second', 'renamed']);
    const hidden = changeSceneRule(next, when, 'a', { hide: true });
    expect(menu(hidden)).toEqual(['second']);
    for (const other of [menu(hidden, false), menu(hidden, true, false), menu(hidden, true, true, 'editor')])
      expect(other).toEqual(['renamed','second']);
    const shown = changeSceneRule(hidden, when, 'a', { hide: false });
    expect(shown).toContain('// Keep my menu');
    expect(menu(shown)).toEqual(['second','renamed']);
    expect(parseMenuConfig('menu.jsonc', shown).config!.rules).toHaveLength(3);
  });
  it('creates only on edit, supports missing rules and refuses malformed files', () => {
    for (const content of ['', '{"version":1}']) expect(menu(changeSceneRule(content, when, 'b', {hide: true}))).toEqual(['first']);
    expect(() => changeSceneRule('{', when, 'a', { hide: true })).toThrow();
    expect(parseMenuConfig('menu.jsonc', '{"version":1,"rules":[{"match":{"id":"x"},"when":{"split":"true"}}]}').config).toBeUndefined();
  });
});
