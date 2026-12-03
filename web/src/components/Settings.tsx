import { useSystemTheme, refreshSystemTheme, themeSeedFromImage } from '../lib/materialTheme';
import LoadingIndicator from './LoadingIndicator';
import { useSearch, updateSearch } from '../lib/search';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import {
  pluginRevision,
  subscribePlugins,
  pluginTabs,
  pluginStatuses,
  nativePluginReplacements,
  setPluginEnabled,
  sharedApp,
} from '../lib/plugins';
import { useStore, saveWorkspaceBeforeExit } from '../lib/store';
import { api, request } from '../lib/api';
import FileSyncSettings from './FileSyncSettings';
import Icon from './Icon';
import NativeVimSettings from './NativeVimSettings';
import WritingSettings from './WritingSettings';
import ConfiguredMenuSettings from './ConfiguredMenuSettings';
import TagSettings from './TagSettings';
import AutomationSettings from './AutomationSettings';
import HotkeySettings from './HotkeySettings';
import DebugSettings from './DebugSettings';
import McpSettings from './McpSettings';
import { UserscriptSettings } from './UserscriptSettings';
import { userscriptBridge } from '../lib/userscripts/client';
import ConfigurationFile from './ConfigurationFile';
import CalloutSettings from './CalloutSettings';
import { readCssSnippets, setCssSnippetEnabled, type CssSnippets } from '../lib/cssSnippets';
import { readNativeFeatures, saveNativeFeatures, type NativeFeaturePreferences } from '../lib/nativeFeatures';
import { notifyIndexChanged } from '../lib/indexEvents';
import { documents } from '../lib/documents';
import { workspaceMaintenanceBlockers } from '../lib/vaultMaintenance';
import { SettingRow as Row, SettingGroup, SettingsMobileContext } from './SettingRow';
import { useIsMobile } from '../lib/useIsMobile';
import { useDialogEscape } from '../lib/useDialogEscape';
import { documentAppearance, typingPointerGuardDelay, UiSettingsSchema, type UiSettings } from '../../../server/src/contracts/uiSettings';
import { FilePlacementSchema, type FilePlacement } from '../../../server/src/contracts/filePlacement';
import { ensureLineNumbers, useLineNumbers, type LineNumberStyle } from '../lib/lineNumberSettings';
import { saveMarkdownSyntax, MARKDOWN_SYNTAX_PATH, type MarkdownSyntaxState } from '../lib/markdownSyntax';
import type { MarkdownSyntaxOptions } from '@shale/markdown-core';

type Section =
  'search' | 'hotkeys' | 'mcp' | 'automation' | 'writing' | 'formatting' | 'userscripts' | 'menus' | 'tags' | 'vault' | 'sync' | 'git' | 'plugins' | 'appearance' | 'interface' | 'editor' | 'about' | 'debug';

export default function Settings() {
  const open = useStore((s) => s.settingsOpen);
  const mobile = useIsMobile();
  const [mobileDetail, setMobileDetail] = useState(false);
  const setOpen = useStore((s) => s.setSettings);
  const [section, setSection] = useState<Section>('vault');
  const [settings, setSettings] = useState<any>(null);
  const [pluginTab, setPluginTab] = useState<string | null>(null);
  const [features, setFeatures] = useState<NativeFeaturePreferences | null>(null);
  const [featureError, setFeatureError] = useState('');
  const [navQuery, setNavQuery] = useState('');
  const modal = useRef<HTMLDivElement>(null);
  const mac = window.shaleDesktop?.platform === 'darwin';
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number }>();
  useEffect(() => {
    if (!open) return;
    const center = () => { modal.current?.style.removeProperty('transform'); drag.current = undefined; };
    center();
    window.addEventListener('resize', center);
    return () => window.removeEventListener('resize', center);
  }, [open]);
  const vaultName = useStore(s => s.tree?.name ?? 'Vault');
  const goBack = () => mobile && mobileDetail ? setMobileDetail(false) : setOpen(false);
  useDialogEscape(open, goBack);
  useEffect(() => { if (!open) { setMobileDetail(false); setNavQuery(''); } }, [open]);
  useEffect(() => {
    if (!open || !mobile) return;
    if (mobileDetail) {
      modal.current?.querySelector<HTMLElement>('.settings-back')?.focus({ preventScroll: true });
      modal.current?.querySelector('.settings-content')?.scrollTo(0, 0);
    } else {
      requestAnimationFrame(() => modal.current?.querySelector<HTMLElement>('.settings-home-intro h1')?.focus({ preventScroll: true }));
    }
  }, [open, mobile, mobileDetail]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setFeatures(null); setFeatureError('');
    void readNativeFeatures().then(value => { if (live) setFeatures(value); }).catch(error => { if (live) setFeatureError(String(error)); });
    return () => { live = false; };
  }, [open]);
  useEffect(() => {
    const menus = () => { setMobileDetail(true); setPluginTab(null); setSection('menus'); };
    const scripts = () => { setMobileDetail(true); setPluginTab(null); setSection('userscripts'); };
    const automation = () => { setMobileDetail(true); setPluginTab(null); setSection('automation'); };
    const vault = () => { setMobileDetail(true); setPluginTab(null); setSection('vault'); };
    window.addEventListener('menus:open-settings', menus);
    window.addEventListener('userscripts:open-settings', scripts);
    window.addEventListener('automation:open-settings', automation);
    window.addEventListener('vault-settings-open', vault);
    return () => {
      window.removeEventListener('menus:open-settings', menus);
      window.removeEventListener('userscripts:open-settings', scripts);
      window.removeEventListener('automation:open-settings', automation);
      window.removeEventListener('vault-settings-open', vault);
    };
  }, []);
  useSyncExternalStore(subscribePlugins, pluginRevision);
  useEffect(() => {
    const listener = (e: Event) => { setMobileDetail(true); setPluginTab((e as CustomEvent<string>).detail); };
    window.addEventListener('plugin-settings-open', listener);
    return () => window.removeEventListener('plugin-settings-open', listener);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true, changed = false;
    const update = (event: Event) => { changed = true; setSettings((event as CustomEvent).detail); };
    window.addEventListener('settings-changed', update);
    void api.getSettings().then(value => { if (active && !changed) setSettings(value); }).catch(() => {});
    return () => { active = false; window.removeEventListener('settings-changed', update); };
  }, [open]);

  useEffect(() => {
    const show = (event: Event) => {
      setMobileDetail(true); setPluginTab(null);
      setSection(event.type === 'hotkeys-settings-open' || (event as CustomEvent<string>).detail ? 'hotkeys' : 'search');
    };
    window.addEventListener('search-settings-open', show);
    window.addEventListener('hotkeys-settings-open', show);
    return () => { window.removeEventListener('search-settings-open', show); window.removeEventListener('hotkeys-settings-open', show); };
  }, []);
  if (!open) return null;

  return (
    <SettingsMobileContext.Provider value={mobile}>
    <div className="modal-bg settings-backdrop" onClick={() => setOpen(false)}>
      <div ref={modal} className={`modal settings-modal${mac ? ' is-macos' : ''}${mobile ? ' settings-mobile' : ''}${mobileDetail ? ' settings-detail' : ''}`} role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header" onPointerDown={event => {
          if (event.button !== 0 || (event.target as HTMLElement).closest('button') || !modal.current || window.innerWidth <= 768) return;
          const box = modal.current.getBoundingClientRect();
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: box.left, top: box.top };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.preventDefault();
        }} onPointerMove={event => {
          const start = drag.current, element = modal.current;
          if (!start || start.id !== event.pointerId || !element) return;
          const left = Math.max(8, Math.min(window.innerWidth - element.offsetWidth - 8, start.left + event.clientX - start.x));
          const top = Math.max(8, Math.min(window.innerHeight - element.offsetHeight - 8, start.top + event.clientY - start.y));
          const centeredLeft = (window.innerWidth - element.offsetWidth) / 2;
          const centeredTop = (window.innerHeight - element.offsetHeight) / 2;
          element.style.transform = `translate(${left - centeredLeft}px, ${top - centeredTop}px)`;
        }} onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }} onLostPointerCapture={() => { drag.current = undefined; }}>
          {mobile && mobileDetail && <button type="button" className="settings-back" aria-label="返回设置分类" onClick={() => setMobileDetail(false)}><Icon name="arrow-left" size={24} /></button>}
          <span id="settings-title">{mobile ? mobileDetail ? (pluginTab ? pluginTabs.get(pluginTab)?.name : labels[section]) : '设置' : `设置 — ${vaultName}`}</span>
          <button type="button" title="关闭设置" aria-label="关闭设置" onClick={() => setOpen(false)}><Icon name="x" size={24} /></button></div>
        <div className="settings-layout">
          <div className="settings-nav" hidden={mobile && mobileDetail}>
            {mobile && <div className="settings-home-intro"><span>{vaultName}</span><h1 tabIndex={-1}>设置</h1><p>让 Shale 适合你的工作方式</p></div>}
            <label className="settings-search"><Icon name="search" size={15} /><input aria-label="搜索设置" placeholder="搜索设置…" value={navQuery} onChange={event => setNavQuery(event.target.value)} /></label>
            {NAV_GROUPS.map(group => {
              const entries = group.sections.filter(s => (s !== 'userscripts' || userscriptBridge()) && labels[s].toLowerCase().includes(navQuery.toLowerCase()));
              return entries.length ? <div className="settings-nav-group" key={group.title}>
                <div className="settings-nav-label">{group.title}</div>
                {entries.map((s) => (
              <button
                key={s}
                type="button" aria-label={labels[s]} aria-current={!pluginTab && section === s ? 'page' : undefined}
                className={!pluginTab && section === s ? 'active' : ''}
                onClick={() => {
                  setSection(s);
                  setPluginTab(null); setMobileDetail(true);
                }}
              >
                <span className="settings-category-icon"><Icon name={sectionIcons[s]} size={20} /></span><span className="settings-category-text"><span>{labels[s]}</span><small>{sectionDescriptions[s]}</small></span><Icon className="settings-category-chevron" name="chevron-right" size={20} />
              </button>
            ))}</div> : null; })}
            {pluginTabs.size > 0 && <div className="settings-nav-label">第三方插件</div>}
            {[...pluginTabs].filter(([, tab]) => tab.name.toLowerCase().includes(navQuery.toLowerCase())).map(([id, tab]) => (
              <button key={id} type="button" aria-current={pluginTab === id ? 'page' : undefined} className={pluginTab === id ? 'active' : ''} onClick={() => { setPluginTab(id); setMobileDetail(true); }}>
                <Icon name="puzzle" size={16} /><span>{tab.name}</span>
              </button>
            ))}
          </div>
          <div className="settings-content" hidden={mobile && !mobileDetail} style={pluginTab ? { display: 'none' } : undefined}>
            {!settings && ['vault', 'appearance', 'git'].includes(section) && <div className="loading-state"><LoadingIndicator label="正在读取设置" /></div>}
            {section === 'search' && <SearchSettingsPanel />}
            {section === 'hotkeys' && <HotkeySettings />}
            {section === 'automation' && <AutomationSettings />}
            {section === 'writing' && <WritingSettings />}
            {section === 'formatting' && <WritingSettings formatting />}
            {section === 'userscripts' && <UserscriptSettings />}
            {section === 'menus' && <ConfiguredMenuSettings />}
            {section === 'tags' && (features ? <TagSettings value={features.tags} vault={features.vault} onChange={async patch => {
              setFeatures(await saveNativeFeatures({ vault: features.vault, tags: patch }));
              notifyIndexChanged();
            }} /> : <p role="status">{featureError || <span className="loading-state"><LoadingIndicator label="正在读取标签设置" compact /></span>}</p>)}
            {settings && section === 'vault' && (
              <VaultSettings s={settings} reload={() => api.getSettings().then(setSettings)} />
            )}
            {section === 'sync' && <FileSyncSettings />}
            {settings && section === 'git' && (
              <GitSettings s={settings} reload={() => api.getSettings().then(setSettings)} />
            )}
            {section === 'plugins' && <Plugins />}
            {settings && section === 'appearance' && <Appearance s={settings} />}
            {section === 'interface' && <InterfaceSettings s={settings} />}
            {section === 'editor' && <EditorSettings />}
            {section === 'about' && <About />}
            {section === 'debug' && <DebugSettings />}
            {section === 'mcp' && <McpSettings />}
          </div>
          {pluginTab && (!mobile || mobileDetail) && <PluginSettingsTab id={pluginTab} />}
        </div>
      </div>
    </div>
    </SettingsMobileContext.Provider>
  );
}

function PluginSettingsTab({ id }: { id: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const tab = pluginTabs.get(id);
    if (!tab) return;
    setError('');
    sharedApp.setting.activeTab = tab;
    host.current!.append(tab.containerEl);
    try {
      tab.display();
    } catch (e) {
      setError(String(e));
    }
    return () => {
      tab.hide();
      tab.containerEl.remove();
      if (sharedApp.setting.activeTab === tab) sharedApp.setting.activeTab = null;
    };
  }, [id]);
  return (
    <div className="settings-content">
      <div ref={host} />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

const labels: Record<Section, string> = {
  automation: '用户指令与模板',
  userscripts: '内置浏览器脚本',
  menus: '右键菜单',
  tags: '标签',
  writing: '公式与片段',
  formatting: '文档格式化',
  search: '搜索',
  hotkeys: '快捷键',
  vault: '文件与链接',
  sync: '文件同步',
  git: 'Git 备份与版本',
  plugins: '第三方插件',
  appearance: '外观',
  interface: '界面',
  editor: '编辑器',
  about: '关于',
  debug: '调试',
  mcp: 'MCP',
};
const sectionDescriptions: Record<Section, string> = {
  about: '版本与项目', appearance: '主题、字体与样式片段', interface: '侧栏与触控板', editor: 'Vim、行号与文档视图',
  vault: '工作区、文件位置与删除方式', hotkeys: '按键绑定与平台设置', plugins: '已安装插件与运行状态', debug: '运行状态与诊断',
  search: '拼音、标签与搜索结果', writing: '数学公式、宏包与输入片段', formatting: '保存、粘贴与排版规则', tags: '标签操作与文件夹规则',
  automation: '命令、模板与自动化', userscripts: '脚本导入、权限与更新', menus: '菜单项目与操作顺序', sync: '设备连接与文件同步',
  git: '备份计划与版本历史', mcp: '连接、工具与内容审阅',
};
const sectionIcons: Record<Section, string> = {
  search: 'search', hotkeys: 'key', automation: 'command', writing: 'brackets', formatting: 'align-left', menus: 'list', userscripts: 'globe',
  tags: 'hash', vault: 'folder', sync: 'refresh-cw', git: 'git-branch', plugins: 'puzzle', appearance: 'palette', interface: 'layout-dashboard', editor: 'square-pen', about: 'info', debug: 'code', mcp: 'cpu',
};
const NAV_GROUPS: { title: string; sections: Section[] }[] = [
  { title: '选项', sections: ['about', 'appearance', 'interface', 'editor', 'vault', 'hotkeys', 'plugins', 'debug'] },
  { title: '核心功能', sections: ['search', 'writing', 'formatting', 'tags', 'automation', 'userscripts', 'menus', 'sync', 'git', 'mcp'] },
];

function VaultSettings({ s, reload }: { s: any; reload: () => Promise<unknown> }) {
  const [path, setPath] = useState(s.vault.path);
  const [deleteMode, setDeleteMode] = useState(s.vault.deleteMode ?? 'trash');
  const [browser, setBrowser] = useState<any>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');
  const save = async () => {
    if (switching) return;
    setSwitching(true); setSwitchError('');
    try {
      for (const snapshot of documents.snapshots()) if (snapshot.dirty) await documents.get(snapshot.id)?.save();
      const blockers = workspaceMaintenanceBlockers();
      if (blockers.length) throw new Error(blockers.join('；'));
      await api.putSettings({ vault: { path } });
      // The server has switched its watcher/index and saved each Vault's layout.
      // Only clean sessions passed the lease; a fresh page opens the new layout.
      window.location.reload();
    } catch (error) { setSwitchError(String(error)); setSwitching(false); }
  };
  const saveDeleteMode = async (mode: string) => {
    setDeleteMode(mode);
    await api.putSettings({ vault: { deleteMode: mode } });
    await reload();
  };
  const browse = async (dir?: string) =>
    setBrowser(await api.browse(dir).catch((e) => ({ error: e.message })));
  return (
    <div>
      <h2>文件与链接</h2>
      <FileLocationSettings vault={s.vault} onSaved={reload} />
      <SettingGroup title="仓库位置">
      <Row name="仓库路径" desc="本机存放笔记的文件夹">
        <input
          className="text-input"
          value={path}
          onChange={(e) => setPath(e.target.value)}
        />
      </Row>
      <div className="setting-actions">
        <button className="btn secondary" onClick={() => browse()}>
          浏览…
        </button>
        <button className="btn" onClick={save} disabled={switching}>
          {switching ? '正在切换…' : '切换仓库'}
        </button>
      </div>
      {switchError && <p className="editor-error" role="alert">{switchError}</p>}
      {browser && !browser.error && (
        <div className="settings-folder-browser">
          <div className="settings-folder-dir">{browser.dir}</div>
          <div className="settings-folder-entry" onClick={() => browse(browser.parent)}>
            <Icon name="folder" size={15} /><span>..</span>
          </div>
          {browser.folders.map((f: any) => (
            <div
              className="settings-folder-entry"
              key={f.path}
              title={f.path}
              onClick={() => browse(f.path)}
              onDoubleClick={() => setPath(f.path)}
            >
              <Icon name="folder" size={15} /><span>{f.name}</span>
              <button
                type="button"
                className="btn secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  setPath(f.path);
                }}
              >
                选择
              </button>
            </div>
          ))}
        </div>
      )}
      {browser?.error && <p className="editor-error" role="alert">{browser.error}</p>}
      </SettingGroup>
      <SettingGroup title="文件删除">
      <Row
        name="删除文件时"
        desc="移入回收站可恢复；永久删除会立即移除文件。"
      >
        <select
          className="text-input"
          value={deleteMode}
          onChange={(e) => saveDeleteMode(e.target.value)}
        >
          <option value="trash">移入 .trash 回收站（可恢复）</option>
          <option value="permanent">永久删除</option>
        </select>
      </Row>
      </SettingGroup>
    </div>
  );
}

function FileLocationSettings({ vault, onSaved }: { vault: unknown; onSaved: () => Promise<unknown> }) {
  const [value, setValue] = useState(() => FilePlacementSchema.parse(vault));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const folderList = useId();
  const folders = useSearch().entries.filter(entry => entry.kind === 'folder');
  useEffect(() => { setValue(FilePlacementSchema.parse(vault)); }, [vault]);
  const save = async () => {
    const parsed = FilePlacementSchema.safeParse(value);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setSaving(true); setError('');
    try {
      await api.putSettings({ vault: parsed.data });
      await onSaved();
      useStore.getState().notify('已保存默认位置');
    }
    catch (cause) { setError(String(cause)); }
    finally { setSaving(false); }
  };
  const patch = <K extends keyof FilePlacement>(key: K, next: FilePlacement[K]) => setValue(current => ({ ...current, [key]: next }));
  return <SettingGroup title="默认位置">
    <fieldset disabled={saving}>
      <Row name="新建文件的默认位置"><select className="text-input" aria-label="新建文件的默认位置" value={value.newFileLocation} onChange={event => patch('newFileLocation', event.target.value as FilePlacement['newFileLocation'])}>
        <option value="root">仓库根目录</option><option value="current">当前文件所在文件夹</option><option value="folder">指定文件夹</option>
      </select></Row>
      {value.newFileLocation === 'folder' && <>
        <Row name="选择已有文件夹"><select className="text-input" aria-label="选择已有文件夹" value="" onChange={event => patch('newFileFolder', event.target.value)}>
          <option value="" disabled>选择仓库中的文件夹…</option>
          {folders.map(folder => <option key={folder.path} value={folder.path}>{folder.path}</option>)}
        </select></Row>
        <Row name="新建文件夹路径" desc="相对于仓库的路径；也可输入新路径，创建笔记时自动建立目录。"><input className="text-input" aria-label="新建文件夹路径" placeholder="如 Notes/Inbox" list={folderList} value={value.newFileFolder} onChange={event => patch('newFileFolder', event.target.value)} /></Row>
      </>}
      <Row name="附件的默认位置"><select className="text-input" aria-label="附件的默认位置" value={value.attachmentLocation} onChange={event => patch('attachmentLocation', event.target.value as FilePlacement['attachmentLocation'])}>
        <option value="root">仓库根目录</option><option value="current">当前文件所在文件夹</option><option value="folder">指定文件夹</option><option value="subfolder">当前文件夹下的子文件夹</option>
      </select></Row>
      {(value.attachmentLocation === 'folder' || value.attachmentLocation === 'subfolder') && <Row name={value.attachmentLocation === 'subfolder' ? '附件子文件夹路径' : '附件文件夹路径'}><input className="text-input" aria-label="附件文件夹路径" placeholder="如 attachments" list={folderList} value={value.attachmentDir} onChange={event => patch('attachmentDir', event.target.value)} /></Row>}
      <datalist id={folderList}>{folders.map(folder => <option key={folder.path} value={folder.path} />)}</datalist>
      <div className="setting-actions"><button className="btn" onClick={() => void save()}>{saving ? '正在保存…' : '保存默认位置'}</button></div>
    </fieldset>
    {error && <p className="editor-error" role="alert">{error}</p>}
  </SettingGroup>;
}

function GitSettings({ s, reload }: { s: any; reload: () => void }) {
  const [g, setG] = useState({ ...s.git });
  const [nativeSync, setNativeSync] = useState(false);
  useEffect(() => {
    let active = true;
    void request<{ status: { enabled: boolean } }>('/api/file-sync').then(value => { if (active) setNativeSync(value.status.enabled); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [log, setLog] = useState<string[]>([]);
  const logRef = useRef<HTMLTextAreaElement>(null);
  const set = (k: string, v: any) => setG((p: any) => ({ ...p, [k]: v }));
  // Append timestamped lines to the running log instead of replacing it, so the
  // textarea keeps a history of every git action across clicks.
  const append = (lines: string[]) => {
    const ts = new Date().toLocaleTimeString();
    setLog((prev) => [...prev, ...lines.map((l, i) => (i === 0 ? `[${ts}] ${l}` : `         ${l}`))]);
  };
  // Auto-scroll to the newest line whenever the log grows.
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [log]);
  const save = async () => {
    await api.putSettings({ git: g });
    await reload();
    append(['已保存 Git 设置']);
  };
  const run = async (fn: () => Promise<any>, label: string) => {
    append([`${label}…`]);
    try {
      const r = await fn();
      // sync returns { ok, log: string[] }; others return { message }. Split any
      // embedded newlines so multi-line git output renders one line per row.
      const lines: string[] = Array.isArray(r?.log)
        ? [`${label} ${r.ok ? 'ok' : 'NOT ok'}`, ...r.log]
        : [String(r?.message ?? JSON.stringify(r))];
      append(lines.flatMap((l) => String(l).split('\n')));
    } catch (e: any) {
      append([`错误: ${e.message}`]);
    }
  };
  return (
    <div>
      <h2>Git 备份与版本</h2>
      <SettingGroup title="连接与身份">
      <Row name="启用 Git">
        <input type="checkbox" checked={g.enabled} onChange={(e) => set('enabled', e.target.checked)} />
      </Row>
      <Row name="远程 URL" desc="https://github.com/owner/repo.git">
        <input
          className="text-input"
          value={g.remote}
          onChange={(e) => set('remote', e.target.value)}
        />
      </Row>
      <Row name="分支">
        <input
          className="text-input"
          value={g.branch}
          onChange={(e) => set('branch', e.target.value)}
        />
      </Row>
      <Row name="访问令牌 (PAT)" desc="可留空使用本机 Git 凭据；保持掩码以保留当前值">
        <input
          className="text-input"
          type="password"
          value={g.token}
          onChange={(e) => set('token', e.target.value)}
        />
      </Row>
      <Row name="作者名称">
        <input
          className="text-input"
          value={g.authorName}
          onChange={(e) => set('authorName', e.target.value)}
        />
      </Row>
      <Row name="作者邮箱">
        <input
          className="text-input"
          value={g.authorEmail}
          onChange={(e) => set('authorEmail', e.target.value)}
        />
      </Row>
      </SettingGroup>
      <SettingGroup title={nativeSync ? '备份方式' : '同步方式'}>
      <Row name={nativeSync ? '定时备份' : '自动同步'} desc={nativeSync ? '定期提交，并推送到此设备的备份分支' : '按下方间隔定期执行 pull+commit+push'}>
        <input type="checkbox" checked={g.autoSync} onChange={(e) => set('autoSync', e.target.checked)} />
      </Row>
      {!nativeSync && <Row name="保存时自动提交" desc="每次编辑约 5 秒后提交 (+push)">
        <input
          type="checkbox"
          checked={g.autoCommitOnSave}
          onChange={(e) => set('autoCommitOnSave', e.target.checked)}
        />
      </Row>}
      <Row name="间隔（秒）">
        <input
          className="text-input"
          type="number"
          value={g.intervalSec}
          onChange={(e) => set('intervalSec', Number(e.target.value))}
        />
      </Row>
      <Row name="Git LFS 规则" desc="通过 LFS 跟踪的空格分隔 glob 规则">
        <input
          className="text-input"
          value={(g.lfsPatterns || []).join(' ')}
          onChange={(e) => set('lfsPatterns', e.target.value.split(/\s+/).filter(Boolean))}
        />
      </Row>
      </SettingGroup>
      <div className="setting-actions">
        <button className="btn" onClick={save}>
          保存
        </button>
        <button className="btn secondary" onClick={() => run(api.gitInit, '初始化仓库')}>
          初始化仓库
        </button>
        <button className="btn secondary" disabled={nativeSync} onClick={() => run(api.gitClone, '克隆')}>
          克隆
        </button>
        <button className="btn secondary" disabled={nativeSync} onClick={() => run(api.gitPull, '拉取')}>
          拉取
        </button>
        <button className="btn secondary" onClick={() => run(() => api.gitCommit(), '提交')}>
          提交
        </button>
        <button className="btn secondary" onClick={() => run(api.gitPush, '推送')}>
          推送
        </button>
        <button className="btn" onClick={() => run(() => api.gitSync(), nativeSync ? '立即备份' : '立即同步')}>
          {nativeSync ? '立即备份' : '立即同步'}
        </button>
      </div>
      <div className="settings-log-head">
        <span>同步日志</span>
        {log.length > 0 && (
          <button type="button" className="btn secondary" onClick={() => setLog([])}>
            清空
          </button>
        )}
      </div>
      <textarea
        ref={logRef}
        className="settings-log"
        aria-label="同步日志"
        readOnly
        placeholder="暂无 Git 活动"
        value={log.join('\n')}
      />
    </div>
  );
}

function Plugins() {
  useSyncExternalStore(subscribePlugins, pluginRevision);
  const [plugins, setPlugins] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const load = () =>
    api
      .listPlugins()
      .then((r) => setPlugins(r.plugins))
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  return (
    <div>
      <h2>第三方插件</h2>
      {msg && <p role="alert">{msg}</p>}
      <SettingGroup title="已安装插件">
        {plugins.length === 0 && <p>尚未在 .shale/plugins 安装插件</p>}
        {plugins.map((p) => (
          <div className="setting-row" key={p.id}>
            <div className="info">
              <div className="name">
                {p.name} <span className="setting-version">v{p.version}</span>
              </div>
              <div className="desc">{p.description}</div>
              <div className="desc" role="status">
                {pluginStatuses.get(p.id)?.state === 'loading' ? <LoadingIndicator label="正在加载插件" compact /> : pluginStateLabels[pluginStatuses.get(p.id)?.state ?? 'disabled']}
                {pluginStatuses.get(p.id)?.error ? `: ${pluginStatuses.get(p.id)!.error}` : ''}
              </div>
            </div>
            <div className="control">
              <input
                type="checkbox"
                disabled={Boolean(nativePluginReplacements[p.id])}
                checked={nativePluginReplacements[p.id] ? false : p.enabled}
                onChange={async (e) => {
                  try {
                    await setPluginEnabled(p.id, e.target.checked);
                    await load();
                  } catch (error) {
                    setMsg(String(error));
                  }
                }}
                aria-label={`启用 ${p.name}`}
              />
            </div>
          </div>
        ))}
      </SettingGroup>
    </div>
  );
}

type PluginState = NonNullable<ReturnType<typeof pluginStatuses.get>>['state'];
const pluginStateLabels: Record<PluginState, string> = {
  loading: '正在加载', loaded: '已加载', disabled: '未启用', error: '加载失败', unsupported: '不支持', builtin: '已由原生功能替代',
};

function Appearance({ s }: { s: any }) {
  const systemTheme = useSystemTheme();
  const [colorError, setColorError] = useState(''), [extracting, setExtracting] = useState(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const [fontTextSize, setFontTextSize] = useState(String(s.ui.fontTextSize ?? documentAppearance.fontTextSize.default));
  const [fileLineWidth, setFileLineWidth] = useState(String(s.ui.fileLineWidth ?? documentAppearance.fileLineWidth.default));
  const [ctrlWheelFontSize, setCtrlWheelFontSize] = useState(s.ui.ctrlWheelFontSize ?? false);
  const [uiError, setUiError] = useState(''), [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const saveGeneration = useRef(0);
  useEffect(() => {
    if (saving || uiError) return;
    setFontTextSize(String(s.ui.fontTextSize ?? documentAppearance.fontTextSize.default));
    setFileLineWidth(String(s.ui.fileLineWidth ?? documentAppearance.fileLineWidth.default));
    setCtrlWheelFontSize(s.ui.ctrlWheelFontSize ?? false);
  }, [s.ui.fontTextSize, s.ui.fileLineWidth, s.ui.ctrlWheelFontSize, saving, uiError]);
  const [snippets, setSnippets] = useState<CssSnippets>();
  const [query, setQuery] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const reloadSnippets = () => {
    setError(''); void readCssSnippets().then(value => {
      setSnippets(value);
      window.dispatchEvent(new CustomEvent('vault-configuration-changed', { detail: { path: '.shale/snippets' } }));
    }).catch(cause => setError(String(cause)));
  };
  useEffect(() => {
    let active = true;
    void readCssSnippets().then(value => { if (active) setSnippets(value); }).catch(cause => { if (active) setError(String(cause)); });
    return () => { active = false; };
  }, []);
  const save = async (patch: Partial<UiSettings>) => {
    const generation = ++saveGeneration.current;
    setUiError(''); setSaving(true); setSaved(false);
    try {
      const persisted = await api.putSettings({ ui: patch });
      if (patch.ctrlWheelFontSize !== undefined && generation === saveGeneration.current) setCtrlWheelFontSize(persisted.ui.ctrlWheelFontSize ?? false);
      if (generation === saveGeneration.current) setSaved(true);
    } catch (cause) {
      if (generation === saveGeneration.current) {
        if (patch.ctrlWheelFontSize !== undefined) setCtrlWheelFontSize(s.ui.ctrlWheelFontSize ?? false);
        setUiError(`保存失败：${String(cause)}`);
      }
    } finally { if (generation === saveGeneration.current) setSaving(false); }
  };
  const changeNumber = (key: keyof typeof documentAppearance, value: string) => {
    if (key === 'fontTextSize') setFontTextSize(value); else setFileLineWidth(value);
    const result = value.trim() ? UiSettingsSchema.shape[key].safeParse(Number(value)) : undefined;
    if (!result?.success) {
      const limits = documentAppearance[key];
      ++saveGeneration.current; setSaving(false); setSaved(false);
      setUiError(`请输入 ${limits.min}–${limits.max} 之间的整数。`);
      return;
    }
    void save({ [key]: result.data });
  };
  return (
    <div>
      <h2>外观</h2>
      <SettingGroup title="主题">
      <Row name="基础颜色" desc="设置应用界面、编辑和阅读视图的配色">
        <select className="text-input" value={s.ui.theme} onChange={event => void save({ theme: event.target.value as UiSettings['theme'] })}>
          <option value="shale-dark">深色</option>
          <option value="shale-light">浅色</option>
        </select>
      </Row>
      </SettingGroup>
      <SettingGroup title="主题色" desc="选择颜色来源，自动生成搭配的背景、文字和控件色板。">
        <Row name="颜色来源" desc={s.ui.themeColorSource === 'system' ? `${systemTheme.label}${!systemTheme.seed ? '；暂用已保存的备用主题色' : ''}` : '主题色会同时生成浅色与深色方案。'}>
          <select value={s.ui.themeColorSource ?? 'default'} onChange={event => void save({ themeColorSource: event.target.value as UiSettings['themeColorSource'] })}>
            <option value="default">Shale 默认配色</option><option value="custom">自定义主题色</option><option value="system">跟随系统配色</option>
          </select>
        </Row>
        <Row name={s.ui.themeColorSource === 'system' ? '备用主题色' : '自定义主题色'} desc="可选择颜色，或从本地图片提取；只保存颜色值。">
          <input type="color" aria-label="自定义主题色" value={s.ui.themeSeed ?? '#456b55'} onChange={event => void save({ themeSeed: event.target.value, themeColorSource: s.ui.themeColorSource === 'system' ? 'system' : 'custom' })} />
        </Row>
        <div className="theme-color-presets" role="group" aria-label="预设主题色">
          {['#456b55', '#4758b8', '#7855a4', '#a23e55', '#916322', '#267a83'].map(color => <button type="button" key={color} aria-label={`使用主题色 ${color}`}
            aria-pressed={(s.ui.themeSeed ?? '#456b55').toLowerCase() === color && s.ui.themeColorSource === 'custom'} style={{ '--seed-color': color } as import('react').CSSProperties}
            onClick={() => void save({ themeSeed: color, themeColorSource: 'custom' })} />)}
        </div>
        <div className="theme-preview" aria-label="当前主题色预览"><span>Shale</span><span>文字与背景</span><button type="button" className="btn" tabIndex={-1}>主要操作</button></div>
        <div className="setting-actions theme-color-actions">
          <button type="button" disabled={extracting} onClick={() => imageInput.current?.click()}>从图片取色</button>
          <button type="button" onClick={() => { void refreshSystemTheme(); }}>刷新系统配色</button>
          <input ref={imageInput} hidden type="file" accept="image/*" aria-label="选择取色图片" onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
            setExtracting(true); setColorError('');
            void themeSeedFromImage(file).then(themeSeed => save({ themeSeed, themeColorSource: 'custom' }))
              .catch(error => setColorError(String(error))).finally(() => setExtracting(false));
          }} />
        </div>
        {extracting && <div className="loading-state"><LoadingIndicator label="正在从图片提取主题色" compact /></div>}
        {colorError && <p role="alert">{colorError}</p>}
      </SettingGroup>
      <SettingGroup title="正文">
        <Row name="Ctrl＋滚轮调整正文字号" desc="默认关闭。开启后，在 Markdown 编辑和阅读区域按住 Ctrl 滚动鼠标滚轮可调整正文字号。">
          <input type="checkbox" checked={ctrlWheelFontSize}
            onChange={event => { setCtrlWheelFontSize(event.target.checked); void save({ ctrlWheelFontSize: event.target.checked }); }} />
        </Row>
        <Row name="正文字号" desc={`编辑和阅读同步生效，${documentAppearance.fontTextSize.min}–${documentAppearance.fontTextSize.max} px；不改变界面字号。`}>
          <input className="text-input" type="number" min={documentAppearance.fontTextSize.min} max={documentAppearance.fontTextSize.max}
            step={1} value={fontTextSize} onChange={event => changeNumber('fontTextSize', event.target.value)} />
        </Row>
        <Row name="正文列宽（含左右边距）" desc={`编辑和阅读共用，${documentAppearance.fileLineWidth.min}–${documentAppearance.fileLineWidth.max} px；默认 700 px，扣除两侧各 32 px 边距后正文为 636 px。窄窗口自动收窄。`}>
          <input className="text-input" type="number" min={documentAppearance.fileLineWidth.min} max={documentAppearance.fileLineWidth.max}
            step={1} value={fileLineWidth} onChange={event => changeNumber('fileLineWidth', event.target.value)} />
        </Row>
        <Row name="恢复默认正文外观" desc="正文字号 18 px，正文列宽 700 px。">
          <button type="button" disabled={saving} onClick={() => {
            setFontTextSize(String(documentAppearance.fontTextSize.default)); setFileLineWidth(String(documentAppearance.fileLineWidth.default));
            void save({ fontTextSize: documentAppearance.fontTextSize.default, fileLineWidth: documentAppearance.fileLineWidth.default });
          }}>恢复默认</button>
        </Row>
      </SettingGroup>
      {uiError && <p role="alert">{uiError}</p>}
      <p role="status" aria-live="polite">{saving ? '正在保存…' : saved ? '已保存' : ''}</p>
      <CalloutSettings />
      <SettingGroup title="CSS 样式片段">
        <ConfigurationFile name="图片自定义属性" path=".shale/embeds.css">
          <span>在此文件定义 .embed-property-NAME 样式，NAME 会出现在图片的“添加属性”菜单。</span>
        </ConfigurationFile>
        <ConfigurationFile name="片段文件夹" path=".shale/snippets">
          <button type="button" disabled={busy} onClick={reloadSnippets}>刷新</button>
        </ConfigurationFile>
        <Row name="搜索片段"><input type="search" placeholder="搜索片段…" value={query} onChange={event => setQuery(event.target.value)} /></Row>
        {!snippets?.snippets.length && <p>暂无 CSS 片段。将 .css 文件放入此文件夹后刷新。</p>}
        {snippets?.snippets.filter(snippet => snippet.name.toLowerCase().includes(query.toLowerCase())).map(snippet => <Row key={snippet.name} name={snippet.name}>
          <input type="checkbox" disabled={busy} checked={snippet.enabled} onChange={event => {
            setBusy(true); setError('');
            void setCssSnippetEnabled(snippets.source, snippet.name, event.target.checked).then(setSnippets)
              .catch(cause => setError(String(cause))).finally(() => setBusy(false));
          }} />
        </Row>)}
      </SettingGroup>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function InterfaceSettings({ s }: { s: any }) {
  const leftOpen = useStore(state => state.leftOpen), rightOpen = useStore(state => state.rightOpen);
  const autoReveal = useStore(state => state.autoReveal);
  return <div>
    <h2>界面</h2>
    <SettingGroup title="侧栏">
      <Row name="显示左侧栏"><input type="checkbox" checked={leftOpen} onChange={() => useStore.getState().toggleLeft()} /></Row>
      <Row name="显示右侧栏"><input type="checkbox" checked={rightOpen} onChange={() => useStore.getState().toggleRight()} /></Row>
      <Row name="自动定位当前文件" desc="在文件列表中展开并显示当前笔记。"><input type="checkbox" checked={autoReveal} onChange={() => useStore.getState().toggleAutoReveal()} /></Row>
    </SettingGroup>
    {s ? <TypingPointerGuardSettings ui={s.ui} /> : <p className="loading-state"><LoadingIndicator label="正在读取设置" compact /></p>}
  </div>;
}

function TypingPointerGuardSettings({ ui }: { ui: Partial<UiSettings> }) {
  const limits = typingPointerGuardDelay;
  const persistedEnabled = ui.typingPointerGuard ?? false, persistedDelay = ui.typingPointerGuardMs ?? limits.default;
  const [enabled, setEnabled] = useState(persistedEnabled);
  const [delay, setDelay] = useState(String(persistedDelay));
  const [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const generation = useRef(0);
  useEffect(() => {
    if (saving || error) return;
    setEnabled(persistedEnabled); setDelay(String(persistedDelay));
  }, [persistedEnabled, persistedDelay, saving, error]);
  const save = async (patch: Pick<Partial<UiSettings>, 'typingPointerGuard' | 'typingPointerGuardMs'>) => {
    const current = ++generation.current;
    setError(''); setSaving(true);
    try { await api.putSettings({ ui: patch }); }
    catch (cause) {
      if (current === generation.current) {
        setEnabled(persistedEnabled); setDelay(String(persistedDelay));
        setError(`保存失败：${String(cause)}`);
      }
    } finally { if (current === generation.current) setSaving(false); }
  };
  const changeDelay = (value: string) => {
    setDelay(value);
    const result = value.trim() ? UiSettingsSchema.shape.typingPointerGuardMs.safeParse(Number(value)) : undefined;
    if (!result?.success) {
      ++generation.current; setSaving(false);
      setError(`请输入 ${limits.min}–${limits.max} 之间的整数。`);
      return;
    }
    void save({ typingPointerGuardMs: result.data });
  };
  return <>
    <SettingGroup title="触控板防误触">
      <Row name="打字时忽略触控板点击" desc="按键后的一段时间内，忽略触控板或鼠标的按下与点击，避免手掌误触移动光标或切走焦点。按住 Shift、Ctrl、Option/Alt 或 ⌘ 的点击，触摸屏、笔、指针移动和滚动不受影响。">
        <input type="checkbox" checked={enabled}
          onChange={event => { setEnabled(event.target.checked); void save({ typingPointerGuard: event.target.checked }); }} />
      </Row>
      <Row name="忽略时长（毫秒）" desc={`最后一次按键后开始计时，${limits.min}–${limits.max} ms，默认 ${limits.default} ms。`}>
        <input className="text-input" type="number" min={limits.min} max={limits.max} step={100} disabled={!enabled}
          value={delay} onChange={event => changeDelay(event.target.value)} />
      </Row>
    </SettingGroup>
    {error && <p role="alert">{error}</p>}
  </>;
}

function EditorSettings() {
  const viewMode = useStore(state => state.defaultViewMode);
  const lineNumbers = useLineNumbers();
  const [error, setError] = useState('');
  useEffect(() => { void ensureLineNumbers(); }, []);
  return <div>
    <h2>编辑器</h2>
    <NativeVimSettings />
    <SettingGroup title="文档视图">
      <Row name="行号" desc="绝对行号从 1 开始；相对行号以光标所在行为 0，上下显示距离。阅读视图不显示行号。">
        <select aria-label="行号" value={lineNumbers} onChange={event => {
          setError('');
          void api.putSettings({ ui: { lineNumbers: event.target.value as LineNumberStyle } })
            .catch(cause => setError(`保存失败：${String(cause)}`));
        }}>
          <option value="off">关闭</option><option value="absolute">绝对行号（1、2、3…）</option><option value="relative">相对行号（光标行 0）</option>
        </select>
      </Row>
      <Row name="默认编辑视图" desc="新打开文档时使用的模式，可在文档右下角单独切换。"><select value={viewMode} onChange={event => useStore.setState({ defaultViewMode: event.target.value as typeof viewMode })}>
        <option value="live">实时预览</option><option value="source">源码模式</option><option value="reading">阅读视图</option>
      </select></Row>
    </SettingGroup>
    {error && <p role="alert">{error}</p>}
    <MarkdownSyntaxSettings />
  </div>;
}

/** Vault-level grammar switches; saving reloads this window so every view reparses. */
function MarkdownSyntaxSettings() {
  const [state, setState] = useState<MarkdownSyntaxState | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    api.getMarkdownSyntax().then(value => { setState(value); setError(value.error); }, cause => setError(`读取失败：${String(cause)}`));
  }, []);
  useEffect(() => {
    load();
    const changed = (event: Event) => { if ((event as CustomEvent<{ path?: string }>).detail?.path === MARKDOWN_SYNTAX_PATH) load(); };
    window.addEventListener('vault-configuration-changed', changed);
    return () => window.removeEventListener('vault-configuration-changed', changed);
  }, [load]);
  const change = (configuration: MarkdownSyntaxOptions) => {
    if (!state || saving) return;
    setSaving(true); setError('');
    saveMarkdownSyntax(state, configuration, saveWorkspaceBeforeExit).catch(cause => {
      setSaving(false); setError(`保存失败：${String(cause)}`); load();
    });
  };
  return <SettingGroup title="Markdown 语法" desc={<>保存在当前 Vault 的 <code>{MARKDOWN_SYNTAX_PATH}</code>，随同步应用到其他设备；编辑、阅读、搜索与附件引用使用同一设置。更改后保存工作区并重新加载窗口。</>}>
    <Row name="缩进代码块" desc="开启时，行首缩进 4 个空格或 1 个 Tab 的段落按代码块显示（CommonMark 默认）。关闭后这类文字按普通段落解析；``` 围栏代码块不受影响。">
      <input type="checkbox" aria-label="缩进代码块" disabled={!state || saving} checked={state?.configuration.indentedCode ?? true}
        onChange={event => change({ ...state!.configuration, indentedCode: event.target.checked })} />
    </Row>
    {saving && <p role="status">正在保存并重新加载…</p>}
    {error && <p role="alert">{error}</p>}
  </SettingGroup>;
}

function About() {
  return <div>
    <h2>关于 Shale</h2>
    <p>面向个人知识管理与写作的笔记应用，提供 Markdown 编辑、公式与片段、文档格式化、搜索、白板和可配置工作流。</p>
    <SettingGroup title="项目">
      <Row name="项目仓库" desc="个人维护与定制版本"><a href="https://github.com/AlexbeatsZ/shale" target="_blank" rel="noreferrer">AlexbeatsZ/shale</a></Row>
      <Row name="GitHub"><a href="https://github.com/AlexbeatsZ" target="_blank" rel="noreferrer">AlexbeatsZ</a></Row>
      <Row name="Fork 来源" desc="基于上游开源项目继续开发"><a href="https://github.com/xnohat/webobsidian" target="_blank" rel="noreferrer">上游项目</a></Row>
    </SettingGroup>
  </div>;
}
function SearchSettingsPanel() {
  const { settings } = useSearch();
  const [rules, setRules] = useState(settings.fuzzyRules.map((r) => r.join('=')).join(', '));
  const [error, setError] = useState('');
  const save = (patch: Parameters<typeof updateSearch>[0]) => {
    setError('');
    void updateSearch(patch).catch((e) => setError(String(e)));
  };
  const toggles = [
    ['enabled', '中文拼音搜索'],
    ['usePath', '文件路径参与搜索'],
    ['attachments', '搜索附件'],
    ['showTags', '显示文件标签'],
    ['showFirstHeading', '显示一级标题'],
    ['headingIndent', '标题层级缩进'],
  ] as const;
  return (
    <div>
      <h2>搜索</h2>
      <SettingGroup title="搜索" desc="文件与正文搜索共用 #标签、-#排除；多个标签以空格分隔。#父标签 同时包含子标签。">
      {toggles.map(([key, label]) => (
        <Row key={key} name={label}>
          <input
            type="checkbox"
            checked={settings[key]}
            onChange={(e) => save({ [key]: e.target.checked })}
          />
        </Row>
      ))}
      <Row name="模糊音规则" desc="例如 zh=z, n=l；留空表示不启用模糊音">
        <input
          className="text-input"
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          onBlur={() => {
            const pairs = rules.trim() ? rules.split(',').map((s) => s.trim().split('=')) : [];
            if (
              pairs.length > 16 ||
              pairs.some((p) => p.length !== 2 || p.some((v) => !/^[a-z]{1,6}$/.test(v)))
            )
              setError('请输入最多 16 组 a=b 规则');
            else save({ fuzzyRules: pairs as [string, string][] });
          }}
        />
      </Row>
      <Row name="历史文件选择键">
        <input
          className="text-input"
          value={settings.historyKeys}
          onChange={(e) => save({ historyKeys: e.target.value })}
        />
      </Row>
      </SettingGroup>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
