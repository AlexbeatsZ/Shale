import { contextCommand, scopes, mouseBinding, mouseKeys, excerptId } from '../lib/contextActions';
import { openMenuScene } from './MenuSceneSettings';
import BoardPenSettings from './BoardPenSettings';
import { api } from '../lib/api';
import { useBoardDragCopyModifier, type BoardDragCopyModifier } from '../lib/documentViewSettings';
import { isAndroid, isMacOS } from '../lib/platform';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { bindingFromString, eventHotkey, hotkeyLabel, hotkeySignature, hasHotkeyOverride, isReservedMacHotkey,
  type Hotkey, type HotkeyPlatform } from '@shale/search-core';
import { sharedApp, pluginRevision, subscribePlugins } from '../lib/plugins';
import { consumeHotkeySettingsRequest, peekHotkeySettingsRequest, matchName, updateHotkeys, useSearch, refreshHotkeys } from '../lib/search';
import { SettingEmpty, SettingError, SettingGroup, SettingRow } from './SettingRow';
import { formatUserError } from '../lib/userError';
import Icon from './Icon';
import '../styles/hotkeys.css';

type Filter = 'all' | 'assigned' | 'unassigned' | 'custom' | 'conflicts' | 'unavailable';
const platforms = ['windows', 'mac'] as const;
const platformName = (platform: HotkeyPlatform) => platform === 'mac' ? 'Mac' : 'Windows';

const labelFor = (binding: Hotkey, mac: boolean) => hotkeyLabel({ ...binding,
  key: mouseKeys[binding.key as keyof typeof mouseKeys] ?? binding.key }, mac);
const collisionKey = (id: string, binding: Hotkey, platform: HotkeyPlatform) =>
  (contextCommand(id)?.scope ?? 'global') + ':' + (contextCommand(id)?.selection ?? '') + ':' + hotkeySignature(binding, platform === 'mac');

/** Both platform columns edit the same synchronized authority and command catalog. */
export default function HotkeySettings() {
  const { hotkeys, hotkeyError } = useSearch();
  const dragCopyModifier = useBoardDragCopyModifier();
  const [savingDragCopy, setSavingDragCopy] = useState(false);
  const revision = useSyncExternalStore(subscribePlugins, pluginRevision);
  const [query, setQuery] = useState(peekHotkeySettingsRequest);
  const [scope, setScope] = useState('all');
  const [selection, setSelection] = useState('any');
  const supportsSelection = !['selection', 'tab', 'splitTab', 'general'].includes(scope);
  const [filter, setFilter] = useState<Filter>('all');
  const [recording, setRecording] = useState<{ id: string; platform: HotkeyPlatform } | null>(null);
  const [combination, setCombination] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const recorder = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    consumeHotkeySettingsRequest();
    const focus = (event: Event) => {
      const id = (event as CustomEvent<string>).detail || consumeHotkeySettingsRequest();
      consumeHotkeySettingsRequest(); setQuery(id || ''); setScope('all'); setSelection('any'); setFilter('all'); search.current?.focus();
    };
    window.addEventListener('hotkeys-settings-open', focus);
    window.addEventListener('search-settings-open', focus);
    return () => { window.removeEventListener('hotkeys-settings-open', focus); window.removeEventListener('search-settings-open', focus); };
  }, []);
  useEffect(() => { if (recording) recorder.current?.focus(); }, [recording]);
  const catalog = useMemo(() => sharedApp.commands.hotkeyCatalog().map(command => ({ ...command,
    windows: sharedApp.commands.getHotkeys(command.id, false), mac: sharedApp.commands.getHotkeys(command.id, true),
    custom: platforms.some(platform => hasHotkeyOverride(hotkeys, command.id, platform === 'mac')),
  })), [hotkeys, revision]);
  const collisions = useMemo(() => {
    const result = { windows: new Map<string, typeof catalog>(), mac: new Map<string, typeof catalog>() };
    for (const platform of platforms) for (const command of catalog) if (command.installed) for (const binding of command[platform]) {
      const signature = collisionKey(command.id, binding, platform), list = result[platform].get(signature) ?? [];
      if (!list.some(other => other.id === command.id)) result[platform].set(signature, [...list, command]);
    }
    return result;
  }, [catalog]);
  const conflictNames = (id: string, binding: Hotkey, platform: HotkeyPlatform) => {
    const group = collisions[platform].get(collisionKey(id, binding, platform)) ?? [];
    const effective = group.some(command => hasHotkeyOverride(hotkeys, command.id, platform === 'mac'))
      ? group.filter(command => hasHotkeyOverride(hotkeys, command.id, platform === 'mac')) : group;
    return effective.some(command => command.id === id) && effective.length > 1 ? effective.filter(command => command.id !== id).map(command => command.name) : [];
  };
  const conflicted = (command: typeof catalog[number]) => platforms.some(platform => command[platform].some(binding =>
    conflictNames(command.id, binding, platform).length || platform === 'mac' && isReservedMacHotkey(binding)));
  const filtered = catalog.filter(command => {
    if (scope !== 'all' && (contextCommand(command.id)?.scope ?? 'general') !== scope) return false;
    const scene = contextCommand(command.id);
    const requiredSelection = scene?.kind === 'selection' && selection === 'text';
    if (scene && scene.selection !== selection && !requiredSelection && query !== command.id &&
      !(scope === 'all' && selection === 'any' && command.custom)) return false;
    if (!scene && selection !== 'any') return false;
    if (contextCommand(query) && query !== command.id) return false;
    const assigned = command.windows.length || command.mac.length;
    if (filter === 'assigned' && !assigned || filter === 'unassigned' && assigned || filter === 'custom' && !command.custom || filter === 'unavailable' && command.installed || filter === 'conflicts' && !conflicted(command)) return false;
    const haystack = `${command.name} ${command.id} ${platforms.flatMap(platform => command[platform].map(binding => labelFor(binding, platform === 'mac'))).join(' ')}`;
    return query.trim().split(/\s+/).filter(Boolean).every(term => !!matchName(term, haystack));
  });
  const save = async (id: string, bindings: Hotkey[] | null, platform: HotkeyPlatform) => {
    setBusy(id); setError('');
    try { await updateHotkeys(id, bindings, platform); setRecording(null); }
    catch (failure) { setError(formatUserError(failure)); await refreshHotkeys(); }
    finally { setBusy(''); }
  };
  const append = (command: typeof catalog[number], platform: HotkeyPlatform, binding: Hotkey | null) => {
    if (!binding) { setError('组合键格式无效，例如 Ctrl+K、Command+K 或 Control+K。'); return; }
    const mouse = Object.hasOwn(mouseKeys, binding.key);
    if (mouse && !command.id.startsWith('pointer:')) { setError('此操作需要键盘快捷键。'); return; }
    if (!mouse && !binding.modifiers.length && !/^F\d{1,2}$/.test(binding.key)) { setError('请使用带修饰键的组合键，或功能键。'); return; }
    if (command[platform].some(existing => hotkeySignature(existing, platform === 'mac') === hotkeySignature(binding, platform === 'mac'))) { setRecording(null); return; }
    void save(command.id, [...command[platform], binding], platform);
  };
  const record = (command: typeof catalog[number], platform: HotkeyPlatform, binding: Hotkey | null) => {
    if (!binding || busy) return;
    if (platform === 'windows') binding.modifiers = binding.modifiers.map(mod => mod === 'PhysicalCtrl' || isMacOS() && mod === 'Meta' ? 'Ctrl' : mod);
    else if (!isMacOS()) binding.modifiers = binding.modifiers.map(mod => mod === 'PhysicalCtrl' ? 'Ctrl' : mod);
    append(command, platform, binding);
  };
  const conflictCount = catalog.filter(conflicted).length;
  return <div className="hotkey-settings">
    <h2>快捷键</h2>
    {isAndroid() && <BoardPenSettings />}
    <SettingGroup>
      <SettingRow name="白板拖拽复制修饰键" desc="在白板中按住该键拖动选区时，直接拖出一份副本并选中。">
        <select className="text-input" aria-label="白板拖拽复制修饰键" disabled={savingDragCopy} value={dragCopyModifier} onChange={async event => {
          const next = event.target.value as BoardDragCopyModifier;
          setSavingDragCopy(true);
          try {
            const res = await api.putSettings({ ui: { boardDragCopyModifier: next } });
            window.dispatchEvent(new CustomEvent('settings-changed', { detail: res }));
          } catch (failure) { setError(formatUserError(failure)); }
          finally { setSavingDragCopy(false); }
        }}>
          <option value="mod">{isMacOS() ? 'Command（Windows 为 Ctrl）' : 'Ctrl（Mac 为 Command）'}</option>
          <option value="alt">{isMacOS() ? 'Option（Windows 为 Alt）' : 'Alt（Mac 为 Option）'}</option>
          <option value="off">关闭</option>
        </select>
      </SettingRow>
    </SettingGroup>
    <p className="setting-description">快捷键随仓库同步；Mac 默认将 Ctrl/Alt 映射为 Command/Option，也可单独设置。</p>
    <div className="hotkey-toolbar">
      <div className="hotkey-search"><Icon name="search" size={16} /><input ref={search} type="search" value={query} placeholder="搜索命令或快捷键…" aria-label="搜索快捷键" onChange={event => setQuery(event.target.value)} /></div>
      <select className="text-input" aria-label="使用场景" value={scope} onChange={event => { setScope(event.target.value); setSelection('any'); }}>
        <option value="all">全部场景</option><option value="general">常规命令</option>
        {scopes.map(({id: key, name}) => <option key={key} value={key}>{name}</option>)}
      </select>
      {supportsSelection && <select className="text-input" aria-label="选区条件" value={selection} onChange={event => setSelection(event.target.value)}>
        <option value="any">不限选区</option><option value="text">有选区</option><option value="none">无选区</option>
      </select>}
      <select className="text-input" aria-label="快捷键筛选"  value={filter} onChange={event => setFilter(event.target.value as Filter)}>
        <option value="all">全部</option><option value="assigned">已分配</option><option value="unassigned">未分配</option><option value="custom">已自定义</option><option value="conflicts">冲突</option><option value="unavailable">不可用</option>
      </select>
    </div>
    {(scope.startsWith('split') || selection !== 'any') && <p className="setting-description">此场景的绑定优先，其他按键沿用通用设置。</p>}
    <p className="hotkey-summary" role="status">共 {filtered.length} / {catalog.length} 项{conflictCount > 0 ? `（${conflictCount} 项冲突）` : ''}</p>
    <SettingError>{error}</SettingError>
    <SettingError>{hotkeyError}</SettingError>
    <SettingGroup className="hotkey-list">
      {!filtered.length && <SettingEmpty>没有匹配的命令。</SettingEmpty>}
      {filtered.map(command => <SettingRow key={command.id} className={command.installed ? '' : 'hotkey-unavailable'} name={<><span>{command.name}</span>{!command.installed && <span className="hotkey-status">不可用</span>}</>}>
        {contextCommand(command.id) && <div className="scene-action">
          <span>{command.id === excerptId ? '必需条件 · 有选区、已分屏、另一页可编辑' : '必需条件 · ' + contextCommand(command.id)!.name.split(' · ')[0]}</span>
          <button type="button" className="btn secondary" onClick={() => openMenuScene(contextCommand(command.id)!)}>安排右键菜单</button>
        </div>}
        <div className="hotkey-platforms">
          {platforms.map(platform => {
            const bindings = command[platform], mac = platform === 'mac', own = Object.hasOwn(hotkeys.platforms?.[platform] ?? {}, command.id);
            const label = `${platformName(platform)} ${command.name}`;
            return <div className="hotkey-platform" key={platform} data-hotkey-platform={platform}>
              <div className="hotkey-platform-title">{platformName(platform)}<span className="hotkey-status">{own ? bindings.length ? '单独设置' : '已禁用' : mac ? '跟随 Windows' : Object.hasOwn(hotkeys.bindings, command.id) ? '通用设置' : '默认'}</span></div>
              <div className="hotkey-bindings">{bindings.map((binding, index) => {
                const conflicts = conflictNames(command.id, binding, platform), reserved = mac && isReservedMacHotkey(binding);
                return <span className={`hotkey-binding${conflicts.length || reserved ? ' hotkey-conflict' : ''}`} key={index} title={reserved ? '此组合由 macOS 系统保留，建议改用 Control' : conflicts.length ? `与 ${conflicts.join('、')} 冲突；调整后才能执行` : undefined}>
                  <kbd>{labelFor(binding, mac)}</kbd><button type="button" aria-label={`移除 ${label} 的 ${labelFor(binding, mac)}`} disabled={!!busy} onClick={() => void save(command.id, bindings.filter((_, at) => at !== index), platform)}><Icon name="x" size={12} /></button>
                </span>;
              })}{!bindings.length && <span className="hotkey-empty">未分配</span>}</div>
              <div className="hotkey-actions">
                <button type="button" className="hotkey-icon-button" title="添加快捷键" aria-label={`为 ${label} 添加快捷键`} disabled={!!busy || !hotkeys.vault || bindings.length >= 32} onClick={() => { setCombination(''); setRecording({ id: command.id, platform }); }}><Icon name="plus" size={15} /></button>
                {bindings.length > 0 && <button type="button" className="btn secondary" title="禁用此平台快捷键" aria-label={`禁用 ${label} 的快捷键`} disabled={!!busy} onClick={() => void save(command.id, [], platform)}>禁用</button>}
                {own && <button type="button" className="btn secondary" title="恢复默认" aria-label={`恢复 ${label} 的默认设置`} disabled={!!busy} onClick={() => void save(command.id, null, platform)}>恢复默认</button>}
              </div>
              {recording?.id === command.id && recording.platform === platform && <div className="hotkey-recording">
                <input ref={recorder} data-hotkey-recorder readOnly className="hotkey-recorder" placeholder="按下组合键；Esc 取消" aria-label={`录入 ${label} 的快捷键`} onKeyDown={event => {
                  event.preventDefault(); event.stopPropagation();
                  if (event.nativeEvent.isComposing || event.nativeEvent.getModifierState('AltGraph')) return;
                  if (event.key === 'Escape') { setRecording(null); return; }
                  record(command, platform, eventHotkey(event.nativeEvent));
                }} />
                {command.id.startsWith('pointer:') && <button type="button" className="btn secondary" data-hotkey-recorder
                  onMouseDown={event => event.preventDefault()}
                  onClick={event => record(command, platform, mouseBinding(event))}
                  onAuxClick={event => { event.preventDefault(); record(command, platform, mouseBinding(event)); }}>
                  在此按左键或中键，可同时按修饰键
                </button>}
                <form onSubmit={event => { event.preventDefault(); append(command, platform, bindingFromString(combination)); }}>
                  <input data-hotkey-recorder aria-label={`输入 ${label} 的组合键`} placeholder="文字录入，如 Ctrl+K / Command+K / Control+K" value={combination} onChange={event => setCombination(event.target.value)} />
                  <button type="submit" className="btn" disabled={!!busy}>添加</button>
                  <button type="button" className="btn secondary" onClick={() => setRecording(null)}>取消</button>
                </form>
              </div>}
            </div>;
          })}
        </div>
      </SettingRow>)}
    </SettingGroup>
  </div>;
}
