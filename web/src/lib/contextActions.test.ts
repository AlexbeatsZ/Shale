import { expect, it, vi } from 'vitest';
import { emptyHotkeys } from '@shale/search-core';
import { contextCommands, excerptId, resolveActions } from './contextActions';
vi.mock('./search', () => ({}));
vi.mock('./store', () => ({}));

it('keeps layout and nonempty selection overrides local to the object', () => {
  const config = emptyHotkeys(), key = { key: 'F7', modifiers: [] };
  for (const name of ['link:current','link:copy:none','link:sidebar:text','splitLink:copy:text','splitLink:side'])
    config.bindings['pointer:' + name] = [key];
  const match = (split: boolean, selected: boolean) => resolveActions(config, 'link', key, split, true, selected).map(c => c.menuId);
  expect(match(false, true)).toEqual(['link:tab']);
  expect(match(false, false)).toEqual(['link:copy']);
  expect(match(true, true)).toEqual(['link:copy']);
  expect(match(true, false)).toEqual(['link:side']);
  expect(resolveActions(config, 'image', key, true, true, true)).toEqual([]);
});
it('requires a split for excerpts and keeps tab middle click configurable', () => {
  const config = emptyHotkeys(), key = { key: 'J', modifiers: ['Meta','Alt'] };
  expect(new Set(contextCommands.map(c => c.id)).size).toBe(contextCommands.length);
  expect(resolveActions(config, 'selection', key, true, true, false)).toEqual([]);
  expect(resolveActions(config, 'selection', key, false, true, true)).toEqual([]);
  expect(resolveActions(config, 'selection', key, true, true, true)[0].menuId).toBe(excerptId);
  const middle = { modifiers: [], key: 'MouseMiddle' };
  expect(resolveActions(config, 'tab', middle, true, true)[0].menuId).toBe('tab:close');
  config.bindings['pointer:tab:close'] = [];
  expect(resolveActions(config, 'tab', middle, true, true)).toEqual([]);
});
