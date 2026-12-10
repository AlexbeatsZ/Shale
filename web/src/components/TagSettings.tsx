import { useEffect, useState } from 'react';
import type { TagPreferences } from '@shale/markdown-core';
import { emptyFolderTags, normalizeFolderTags } from '@shale/markdown-core';
import { openTagOperation } from '../lib/tags/actions';
import { useStore } from '../lib/store';
import { useSearch } from '../lib/search';
import { SettingError, SettingGroup, SettingRow } from './SettingRow';

export interface TagSettingsProps { value: TagPreferences; vault: string; onChange: (patch: Partial<TagPreferences>) => Promise<unknown> }
export default function TagSettings({ value, vault, onChange }: TagSettingsProps) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [rulesError, setRulesError] = useState('');
  const saved = value.folderTags ?? emptyFolderTags();
  const draftOf = (rules: typeof saved.rules) => rules.map(rule => ({ ...rule, text: rule.tags.join(', ') }));
  const [rules, setRules] = useState(() => draftOf(saved.rules));
  const { entries } = useSearch();
  const savedRules = JSON.stringify(saved.rules);
  useEffect(() => { setRules(draftOf(saved.rules)); }, [savedRules, vault]); // eslint-disable-line react-hooks/exhaustive-deps
  const parsedRules = rules.map(({ folder, text, recursive }) => ({ folder, recursive, tags: text.split(/[,，\s]+/u).filter(Boolean) }));
  // Compared without normalizing: an incomplete draft rule must not throw while rendering.
  const dirty = JSON.stringify(parsedRules) !== JSON.stringify(saved.rules.map(({ folder, recursive, tags }) => ({ folder, recursive, tags })));
  const updateRule = (index: number, patch: Partial<(typeof rules)[number]>) => {
    setRules(current => current.map((rule, i) => i === index ? { ...rule, ...patch } : rule));
  };
  // The rule list is edited as one draft and saved explicitly; the switches apply at once.
  async function saveRules() {
    setBusy(true); setRulesError('');
    try { await onChange({ folderTags: normalizeFolderTags({ ...saved, rules: parsedRules }) }); }
    catch (error) { setRulesError(String(error)); } finally { setBusy(false); }
  }
  async function change(patch: Partial<TagPreferences>) {
    setBusy(true); setError('');
    try { await onChange(patch); } catch (error) { setError(String(error)); } finally { setBusy(false); }
  }
  const toggleFolderTags = (patch: { enabled?: boolean; pruneAncestors?: boolean }) =>
    void change({ folderTags: normalizeFolderTags({ ...saved, ...patch }) });
  return <section>
    <h2>标签</h2>
    <SettingGroup title="标签操作">
    <SettingRow name="批量标签操作"><input type="checkbox" aria-label="批量标签操作" checked={value.batchEnabled} disabled={busy} onChange={(e) => { void change({ batchEnabled: e.target.checked }); }} /></SettingRow>
    <SettingRow name="重命名、标签页和拖放"><input type="checkbox" aria-label="重命名、标签页和拖放" checked={value.wranglerEnabled} disabled={busy} onChange={(e) => { void change({ wranglerEnabled: e.target.checked }); }} /></SettingRow>
    </SettingGroup>
    <SettingGroup title="按文件夹自动补标签" desc="为指定目录配置固定标签。匹配的父目录和子目录规则会叠加；目录按完整路径段匹配。规则在之后的新建和保存时生效。">
      <SettingRow name="自动补齐" desc="新建和保存 Markdown 笔记时补齐固定标签"><input type="checkbox" aria-label="自动补齐" checked={saved.enabled} disabled={busy} onChange={event => toggleFolderTags({ enabled: event.target.checked })} /></SettingRow>
      <SettingRow name="移除重复的父标签" desc="例如保留 _资料/AI，移除 _资料"><input type="checkbox" aria-label="移除重复的父标签" checked={saved.pruneAncestors} disabled={busy} onChange={event => toggleFolderTags({ pruneAncestors: event.target.checked })} /></SettingRow>
      <SettingError>{error}</SettingError>
      <datalist id="folder-tag-directories">{entries.filter(entry => entry.kind === 'folder').map(entry => <option key={entry.path} value={entry.path} />)}</datalist>
      {rules.map((rule, index) => <div key={index} className="setting-folder-rule">
        <input className="text-input" aria-label={`规则 ${index + 1} 文件夹`} list="folder-tag-directories" value={rule.folder} placeholder="Vault 相对目录；留空为根目录" onChange={event => updateRule(index, { folder: event.target.value })} />
        <input className="text-input" aria-label={`规则 ${index + 1} 固定标签`} value={rule.text} placeholder="标签，逗号分隔" onChange={event => updateRule(index, { text: event.target.value })} />
        <label><input type="checkbox" checked={rule.recursive} onChange={event => updateRule(index, { recursive: event.target.checked })} />含子目录</label>
        <button type="button" className="btn secondary" aria-label={`删除规则 ${index + 1}`} onClick={() => setRules(current => current.filter((_, i) => i !== index))}>删除</button>
      </div>)}
      <div className="setting-actions">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setRules(current => [...current, { folder: '', tags: [], text: '', recursive: true }])}>添加规则</button>
        <button type="button" className="btn" disabled={busy || !dirty} onClick={() => { void saveRules(); }}>保存文件夹规则</button>
        <button type="button" className="btn secondary" disabled={busy || dirty || !saved.rules.length} onClick={() => {
          useStore.getState().setSettings(false);
          openTagOperation({ scope: { kind: 'vault' }, operation: { kind: 'folder-rules' }, title: '按文件夹规则补标签' });
        }}>预览补齐已有笔记</button>
      </div>
      <SettingError>{rulesError}</SettingError>
    </SettingGroup>
  </section>;
}
