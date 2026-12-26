import { useEffect, useState, useSyncExternalStore } from 'react';
import { actions, contexts, contextCommands, excerptId, type ActionContext } from '../lib/contextActions';
import { MENU_CONFIG_ROOT } from '../lib/configuredMenus/config';
import type { MenuConfigurationController } from '../lib/configuredMenus/controller';
import { changeSceneRule } from '../lib/configuredMenus/sceneRules';
import type { MenuCondition, MenuContext, MenuRule } from '../lib/configuredMenus/types';
import { requestHotkeySettings } from '../lib/search';
import { formatUserError } from '../lib/userError';
import { SettingError, SettingGroup, SettingRow } from './SettingRow';
import Icon from './Icon';
import '../styles/hotkeys.css';

type Kind = Exclude<ActionContext, 'selection'> | 'editor' | 'web' | 'paged';
type Scene = { kind: Kind; selection: 'text' | 'none'; split: boolean };
const initial: Scene = { kind: 'editor', selection: 'text', split: true };
let requested: Scene | undefined;
export function openMenuScene(command: typeof contextCommands[number]) {
  requested = command.kind === 'selection' ? initial : {
    kind: command.kind, selection: command.selection === 'text' ? 'text' : 'none', split: command.split,
  };
  window.dispatchEvent(new Event('menus:open-settings'));
}

function menuEntries({ kind, selection, split }: Scene) {
  const selected = selection === 'text';
  if (kind === 'tab') return [...actions.tab];
  if (kind === 'image') return [{ id: 'image:properties', label: '添加属性' }, ...actions.image];
  const excerpt = split && selected ? actions.selection : [];
  if (kind === 'paged') return [...excerpt, { id: 'pdf:reference', label: '引用页面' }, { id: 'pdf:toggle-dark', label: 'PDF / PPT 反色' }];
  if (kind === 'web') return [...excerpt];
  return [
    ...kind === 'editor' ? [] : actions[kind], ...excerpt,
    ...selected ? [
      { id: 'editor:ask-agent-floating', label: '在浮窗中问 Agent' },
      { id: 'editor:ask-agent', label: '问 Agent' },
      { id: 'content-reference:range', label: '复制选中文字的范围引用' },
    ] : [],
    { id: 'editor:format', label: '格式' }, { id: 'editor:paragraph', label: '段落' }, { id: 'editor:insert', label: '插入' },
    ...selected ? [{ id: 'editor:cut', label: '剪切' }, { id: 'editor:copy', label: '复制' }] : [],
    { id: 'editor:paste', label: '粘贴' }, { id: 'editor:select-all', label: '全选' },
    { id: 'editor:add-mcp-context', label: selected ? '添加选中内容到 MCP 上下文' : '添加当前页面到 MCP 上下文' },
  ];
}

export default function MenuSceneSettings({ controller }: { controller: MenuConfigurationController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [scene, setScene] = useState(requested ?? initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { requested = undefined; }, []);
  const { kind, selection, split } = scene;
  const source = state.sources.find(item => item.path === MENU_CONFIG_ROOT);
  const busy = saving || state.loading || !!state.diagnostics.length || !source;
  const when: MenuCondition = { contexts: [kind], split, ...kind === 'tab' ? {} : { selection } };
  const context: MenuContext = { kind, split, source: 'editor', link: kind === 'link' ? 'target' : undefined,
    selection: selection === 'text' ? { text: 'text' } : undefined };
  const entries = menuEntries(scene);
  const shown = controller.apply(entries, context).filter(item => entries.some(entry => entry.id === item.id));
  const hidden = entries.filter(entry => !shown.some(item => item.id === entry.id));
  const save = async (id: string, patch: Pick<MenuRule, 'hide' | 'move'>) => {
    if (!source || busy) return;
    setSaving(true); setError('');
    try {
      const next = changeSceneRule(source.content, when, id, patch);
      await controller.save(source, next);
    } catch (e) { setError(formatUserError(e)); await controller.reload(); }
    finally { setSaving(false); }
  };
  return <section className="menu-scenes">
    <h3>按场景安排</h3>
    <div className="scene-filters">
      <select className="text-input" aria-label="菜单对象" value={kind} onChange={event => {
        const next = event.target.value as Kind;
        setScene({ ...scene, kind: next, ...next === 'web' ? { selection: 'text', split: true } : next === 'tab' ? { selection: 'none' } : {} });
      }}>
        <option value="editor">正文</option>
        {Object.entries(contexts).filter(([key]) => key !== 'selection').map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        <option value="paged">PDF / PPT</option>
        <option value="web">内置网页选文</option>
      </select>
      <select className="text-input" aria-label="菜单布局" value={split ? 'split' : 'single'} disabled={kind === 'web'}
        onChange={e => setScene({ ...scene, split: e.target.value === 'split' })}>
        <option value="single">单页</option><option value="split">分屏</option>
      </select>
      {kind !== 'tab' && <select className="text-input" aria-label="菜单选区" value={selection} disabled={kind === 'web'}
        onChange={e => setScene({ ...scene, selection: e.target.value as Scene['selection'] })}>
        <option value="text">有选区</option><option value="none">无选区</option>
      </select>}
    </div>
    <p className="setting-description">更改只应用于当前场景。隐藏菜单项仍可使用快捷键，实际菜单只提供当前页面支持的操作。</p>
    <SettingError>{error}</SettingError>
    <SettingGroup>
      {[...shown, ...hidden].map((item, index) => {
        const id = item.id!, visible = index < shown.length;
        const command = contextCommands.find(c => c.menuId === id && (id === excerptId ||
          c.split === split && c.selection === (kind === 'tab' ? 'any' : selection)));
        return <SettingRow key={id} name={item.label} desc={id === excerptId ? '必需条件 · 有选区、已分屏、另一页可编辑' : undefined}>
          <div className="scene-buttons">
            {command && <button className="btn secondary" type="button" onClick={() => requestHotkeySettings(command.id)}>快捷键</button>}
            {visible && kind !== 'web' && <>
              <button className="hotkey-icon-button" type="button" disabled={busy || !index} aria-label={'上移' + item.label}
                onClick={() => void save(id, { move: { parent: null, before: shown[index - 1].id } })}><Icon name="arrow-up" size={16} /></button>
              <button className="hotkey-icon-button" type="button" disabled={busy || index + 1 === shown.length} aria-label={'下移' + item.label}
                onClick={() => void save(id, { move: { parent: null, after: shown[index + 1].id } })}><Icon name="arrow-down" size={16} /></button>
            </>}
            <button className="btn secondary" type="button" disabled={busy} aria-label={(visible ? '隐藏' : '显示') + item.label}
              onClick={() => void save(id, { hide: visible })}>{visible ? '隐藏' : '加入菜单'}</button>
          </div>
        </SettingRow>;
      })}
    </SettingGroup>
  </section>;
}
