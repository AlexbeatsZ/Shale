import { EditorView } from '@codemirror/view';
import { eventHotkey, hasHotkeyOverride, hotkeySignature, resolveHotkeys, type Hotkey, type HotkeyPreferences } from '@shale/search-core';
import type { RenderMenuItem } from './renderContext';
import { isMacOS } from './platform';
import { hotkeySettings } from './search';
import { useStore } from './store';

export const mouseKeys = { MouseLeft: '左键', MouseMiddle: '中键' };
export const contexts = {
  selection: '分屏中选中文本', link: '指针在链接上', formula: '指针在公式上',
  image: '指针在图片上', callout: '指针在 Callout 上', tab: '指针在标签页上',
};
export type ActionContext = keyof typeof contexts;
export const excerptId = 'selection:insert-other';
interface Action { id: string; label: string; defaults?: Hotkey[]; icon?: string }
export const actions = {
  selection: [{ id: excerptId, label: '插入到另一页光标处', icon: 'arrow-up-right', defaults: [{ modifiers: ['Ctrl', 'Alt'], key: 'J' }] }],
  link: [
    { id: 'link:open', label: '打开链接', defaults: [{ modifiers: [], key: 'MouseLeft' }] },
    { id: 'link:background', label: '在中央标签栏末尾后台打开', defaults: [
      { modifiers: ['Ctrl'], key: 'MouseLeft' }, { modifiers: [], key: 'MouseMiddle' },
    ] },
    { id: 'link:tab', label: '在新侧栏标签页打开' },
    { id: 'link:side', label: '在分栏打开', defaults: [{ modifiers: ['Shift'], key: 'MouseLeft' }] },
    { id: 'link:copy', label: '复制链接' },
  ],
  image: [{ id: 'image:copy-embed', label: '复制图片嵌入', icon: 'clipboard' }, { id: 'image:copy-link', label: '复制图片引用', icon: 'link' }],
  formula: [{ id: 'formula:copy', label: '复制公式', icon: 'copy' }, { id: 'formula:tex', label: '复制纯 TeX', icon: 'copy' }],
  callout: [{ id: 'callout:copy', label: '复制 Callout', icon: 'copy' }],
  tab: [{ id: 'tab:close', label: '关闭标签页', icon: 'x', defaults: [{ modifiers: [], key: 'MouseMiddle' }] }, { id: 'tab:close-others', label: '关闭其他标签页' }],
} as const satisfies Record<ActionContext, readonly Action[]>;

const splitScope = (kind: ActionContext) => 'split' + kind[0].toUpperCase() + kind.slice(1);
const kinds = Object.keys(contexts) as ActionContext[];
export const scopes = kinds.flatMap(kind => [
  { id: kind, name: contexts[kind] },
  ...kind === 'selection' ? [] : [{ id: splitScope(kind), name: '分屏时' + contexts[kind] }],
]);
export const contextCommands = kinds.flatMap(kind => (actions[kind] as readonly Action[]).flatMap(action => {
  const suffix = action.id === 'link:open' ? 'current' : action.id === 'link:tab' ? 'sidebar' : action.id.split(':')[1];
  const conditions = kind === 'selection' || kind === 'tab' ? ['any'] as const : ['any', 'text', 'none'] as const;
  return [...conditions].flatMap(selection => (kind === 'selection' ? [false] : [false, true]).map(split => {
    const scope = split ? splitScope(kind) : kind;
    return { id: kind === 'selection' ? action.id : 'pointer:' + scope + ':' + suffix + (selection === 'any' ? '' : ':' + selection),
      name: (split ? '分屏时' : '') + contexts[kind] + (selection === 'any' ? '' : selection === 'text' ? ' · 有选区' : ' · 无选区') + ' · ' + action.label,
      menuId: action.id, kind, scope, split, selection, hotkeys: split || selection !== 'any' ? [] : action.defaults ?? [] };
  }));
}));
const byId = new Map(contextCommands.map(command => [command.id, command]));
export const contextCommand = (id: string) => byId.get(id);

export function actionItems<K extends ActionContext>(kind: K,
  handlers: Record<(typeof actions)[K][number]['id'], () => void>): RenderMenuItem[] {
  return actions[kind].map(({ id, label, ...rest }) => ({
    id, label, icon: 'icon' in rest ? rest.icon : undefined, onClick: handlers[id as keyof typeof handlers],
  }));
}

export function resolveActions(config: HotkeyPreferences, kind: ActionContext, binding: Hotkey, split: boolean, mac: boolean, selected = false) {
  if (kind === 'selection' && (!split || !selected)) return [];
  const signature = hotkeySignature(binding, mac);
  for (const scope of split && kind !== 'selection' ? [splitScope(kind), kind] : [kind]) {
    const eligible = contextCommands.filter(command => command.scope === scope &&
      resolveHotkeys(config, command.id, command.hotkeys, mac).some(key => hotkeySignature(key, mac) === signature));
    const exact = eligible.filter(command => command.selection === (selected ? 'text' : 'none'));
    const matches = exact.length ? exact : eligible.filter(command => command.selection === 'any');
    const custom = matches.filter(command => hasHotkeyOverride(config, command.id, mac));
    if (matches.length) return custom.length ? custom : matches;
  }
  return [];
}

export function dispatchContext(kind: ActionContext, binding: Hotkey, items: () => RenderMenuItem[], repeat = false, check = false, selected = false) {
  const state = useStore.getState();
  const matches = resolveActions(hotkeySettings(), kind, binding, !!state.panes.split.path, isMacOS(), selected);
  if (!matches.length) return false;
  const available = items();
  const valid = matches.filter(command => available.some(item => item.id === command.menuId && !item.disabled && item.onClick));
  if (!valid.length) return false;
  if (!repeat && !check) {
    if (valid.length > 1) state.notify('快捷键冲突：' + valid.map(command => command.name).join('、'));
    else available.find(item => item.id === valid[0].menuId)!.onClick!();
  }
  return true;
}

export function mouseBinding(event: Pick<MouseEvent, 'button' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>) {
  if (event.button !== 0 && event.button !== 1) return null;
  return eventHotkey({ key: event.button ? 'MouseMiddle' : 'MouseLeft', code: '', ctrlKey: event.ctrlKey,
    metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey });
}

export function copyActionText(text: string) {
  void navigator.clipboard.writeText(text).catch(() => useStore.getState().notify('复制失败'));
}

export function hasSelection(node: HTMLElement) {
  const view = EditorView.findFromDOM(node);
  if (!view) return false;
  if (!view.state.readOnly) return view.state.selection.ranges.some(range => !range.empty);
  const selection = document.getSelection();
  return !!selection && !selection.isCollapsed && view.contentDOM.contains(selection.anchorNode) && view.contentDOM.contains(selection.focusNode);
}
