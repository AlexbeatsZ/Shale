import { applyEdits, modify } from 'jsonc-parser';
import { MENU_CONFIG_ROOT, parseMenuConfig } from './config';
import type { MenuCondition, MenuRule } from './types';

/** Preserve user comments, includes, renames, custom commands, and other contexts. */
export function changeSceneRule(content: string, when: MenuCondition, id: string, patch: Pick<MenuRule, 'hide' | 'move'>) {
  const bom = content.startsWith('\uFEFF') ? '\uFEFF' : '';
  const source = content.slice(bom.length) || '{\n  "version": 1,\n  "rules": []\n}\n';
  const { config } = parseMenuConfig(MENU_CONFIG_ROOT, source);
  if (!config) throw new Error('请先修复菜单配置');
  const rule = { match: { id }, when, ...patch };
  const options = { formattingOptions: { insertSpaces: true, tabSize: 2, eol: source.includes('\r\n') ? '\r\n' : '\n' } };
  const rules = config.rules ?? [];
  const last = rules.findLastIndex(item => item.match.id === id && item.hide !== undefined);
  const replace = patch.hide !== undefined && last >= 0 && JSON.stringify(rules[last].when) === JSON.stringify(when);
  const path = replace ? ['rules', last, 'hide'] : config.rules ? ['rules', -1] : ['rules'];
  const edited = applyEdits(source, modify(source, path, replace ? patch.hide : config.rules ? rule : [rule], options));
  if (!parseMenuConfig(MENU_CONFIG_ROOT, edited).config) throw new Error('菜单规则无效或数量已达上限');
  return bom + edited;
}
