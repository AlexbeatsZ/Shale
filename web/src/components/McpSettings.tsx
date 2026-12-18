import { useEffect, useMemo, useState } from 'react';
import { request, type VaultConfigurationSource } from '../lib/api';
import { useSearch } from '../lib/search';
import { useStore } from '../lib/store';
import { formatUserError } from '../lib/userError';
import McpLauncher from './McpLauncher';
import LoadingIndicator from './LoadingIndicator';
import { SettingEmpty, SettingError, SettingGroup } from './SettingRow';
import ConfigurationFile from './ConfigurationFile';

const CONFIGURATION_PATH = '.shale/mcp.jsonc';
const LIMIT = 20;
interface McpPreferencesState { source: VaultConfigurationSource; preferences: { instructionNotes: string[] } }

/** Settings › MCP: Vault notes every MCP client receives as standing instructions. */
export default function McpSettings() {
  const [state, setState] = useState<McpPreferencesState>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { entries } = useSearch();
  const markdown = useMemo(() => entries.filter(entry => entry.kind === 'file' && /\.md$/i.test(entry.path)
    && !entry.path.split('/').some(part => part.startsWith('.'))).map(entry => entry.path).sort(), [entries]);
  const known = useMemo(() => new Set(markdown), [markdown]);

  useEffect(() => {
    let live = true;
    const load = () => request<McpPreferencesState>('/api/settings/mcp')
      .then(value => { if (live) { setState(value); setError(''); } })
      .catch(cause => { if (live) setError(formatUserError(cause)); });
    const changed = (event: Event) => { if ((event as CustomEvent<{ path?: string }>).detail?.path === CONFIGURATION_PATH) void load(); };
    void load();
    window.addEventListener('vault-configuration-changed', changed);
    return () => { live = false; window.removeEventListener('vault-configuration-changed', changed); };
  }, []);

  const notes = state?.preferences.instructionNotes ?? [];
  async function save(next: string[]) {
    if (!state) return;
    setBusy(true); setError('');
    try {
      setState(await request<McpPreferencesState>('/api/settings/mcp', { method: 'PUT',
        body: JSON.stringify({ source: state.source, preferences: { instructionNotes: next } }) }));
    } catch (cause) { setError(formatUserError(cause)); } finally { setBusy(false); }
  }
  function add() {
    const path = draft.trim();
    if (!known.has(path)) { setError('请从列表中选择仓库中已有的 Markdown 笔记'); return; }
    if (notes.includes(path)) { setError('这篇笔记已经在列表中'); return; }
    setDraft(''); void save([...notes, path]);
  }
  const open = (path: string) => { useStore.getState().setSettings(false); void useStore.getState().openFile(path); };

  return <section>
    <h2>MCP</h2>
    {window.shaleDesktop?.mcp && <SettingGroup><McpLauncher settings /></SettingGroup>}
    <SettingGroup title="说明笔记" desc="选中的笔记会作为固定说明提供给通过 MCP 连接的 AI，始终读取最新保存的内容。修改列表后需重新连接 MCP 生效。">
      {!state && !error && <div className="loading-state"><LoadingIndicator label="正在读取 MCP 设置" compact /></div>}
      {state && !notes.length && <SettingEmpty>还没有选择说明笔记。</SettingEmpty>}
      {notes.length > 0 && <ul className="mcp-instruction-notes">
        {notes.map(path => <li key={path} className="mcp-instruction-note-item">
          <span className={known.has(path) ? 'mcp-instruction-note-path' : 'mcp-instruction-note-path mod-warning'} title={path}>
            {path}{known.has(path) ? '' : '（找不到这篇笔记）'}
          </span>
          <button type="button" className="btn secondary" disabled={!known.has(path)} onClick={() => open(path)}>打开</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => { void save(notes.filter(note => note !== path)); }}>移除</button>
        </li>)}
      </ul>}
      <datalist id="mcp-instruction-note-options">{markdown.map(path => <option key={path} value={path} />)}</datalist>
      <form className="mcp-instruction-note-form" onSubmit={event => { event.preventDefault(); add(); }}>
        <input className="text-input" aria-label="添加说明笔记" list="mcp-instruction-note-options" value={draft}
          placeholder="输入笔记名或路径，从列表中选择" disabled={busy || !state || notes.length >= LIMIT}
          onChange={event => { setDraft(event.target.value); setError(''); }} />
        <button type="submit" className="btn" disabled={busy || !state || !draft.trim() || notes.length >= LIMIT}>添加</button>
      </form>
      {notes.length >= LIMIT && <p className="setting-description">最多 {LIMIT} 篇。</p>}
      <SettingError>{error}</SettingError>
      <ConfigurationFile path={CONFIGURATION_PATH} desc="随当前仓库同步。" />
    </SettingGroup>
  </section>;
}
