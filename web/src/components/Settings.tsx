import { useSystemTheme, refreshSystemTheme } from '../lib/materialTheme';
import { appVersion } from '../lib/platform';
import { chooseInput } from '../lib/shale/ui';
import LoadingIndicator from './LoadingIndicator';
import { useSearch, updateSearch, matchName } from '../lib/search';
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  pluginRevision,
  subscribePlugins,
  pluginTabs,
  pluginStatuses,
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
import AgentSettings from './AgentSettings';
import { SettingRow as Row, SettingGroup, SettingsMobileContext, SettingError, SettingEmpty, SettingsDraftActions } from './SettingRow';
import { NAV_GROUPS, PLUGIN_TABS_GROUP, DEFAULT_SECTION, SECTION_ICONS, SECTION_LABELS as labels, SECTION_SUMMARIES, SETTINGS_INDEX,
  searchSettings, type SettingsIndexEntry, type SettingsSection as Section } from './settingsCatalog';
import { useAutosave } from '../lib/settingsAutosave';
import { usePresence, reducedMotion } from '../lib/motion';
import { formatRules } from '../lib/writing/format';
import { formatterHelp } from './formatterHelp';
import { mathPackages } from '@shale/markdown-core';
import { GitPreferencesSchema, type GitPreferences } from '../../../server/src/contracts/gitPreferences';
import { useIsMobile } from '../lib/useIsMobile';
import { useDialogEscape } from '../lib/useDialogEscape';
import { pagePalette } from '../lib/pageColors';
import { pageDefaults, documentAppearance, typingPointerGuardDelay, UiSettingsSchema, type UiSettings } from '../../../server/src/contracts/uiSettings';
import { FilePlacementSchema, type FilePlacement } from '../../../server/src/contracts/filePlacement';
import { useBoardToolbarPosition, useHeadingNavigation, useLineNumbers, type LineNumberStyle } from '../lib/documentViewSettings';
import { saveMarkdownSyntax, MARKDOWN_SYNTAX_PATH, type MarkdownSyntaxState } from '../lib/markdownSyntax';
import { formatUserError } from '../lib/userError';
import type { MarkdownSyntaxOptions } from '@shale/markdown-core';

/** The last page stays selected while the app runs (Android Settings keeps its back stack). */
let rememberedPage: { section: Section; pluginTab: string | null } = { section: DEFAULT_SECTION, pluginTab: null };
type Axis = 'forward' | 'backward' | null;
const detachedSaveError = (message: string) => useStore.getState().notify(`设置${message}`, 0);

export default function Settings() {
  const open = useStore((s) => s.settingsOpen);
  const presence = usePresence(open);
  const mobile = useIsMobile();
  const [mobileDetail, setMobileDetailState] = useState(false);
  // Phone list/detail uses the shared axis X transition; null until the user moves.
  const [axis, setAxis] = useState<Axis>(null);
  const setOpen = useStore((s) => s.setSettings);
  const [section, setSection] = useState<Section>(() => rememberedPage.section);
  const [settings, setSettings] = useState<any>(null);
  const [settingsError, setSettingsError] = useState('');
  const [pluginTab, setPluginTab] = useState<string | null>(() => rememberedPage.pluginTab);
  const [features, setFeatures] = useState<NativeFeaturePreferences | null>(null);
  const [featureError, setFeatureError] = useState('');
  const [navQuery, setNavQuery] = useState('');
  const [locate, setLocate] = useState<SettingsIndexEntry | null>(null);
  const modal = useRef<HTMLDivElement>(null);
  const mac = window.shaleDesktop?.platform === 'darwin';
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number }>();
  const showDetail = (detail: boolean) => { setMobileDetailState(detail); setAxis(detail ? 'forward' : 'backward'); };
  useEffect(() => { rememberedPage = { section, pluginTab }; }, [section, pluginTab]);
  useEffect(() => {
    if (!open) return;
    // Dragging uses the individual `translate` property so it composes with the enter animation's `transform`.
    const center = () => { modal.current?.style.removeProperty('translate'); drag.current = undefined; };
    center();
    window.addEventListener('resize', center);
    return () => window.removeEventListener('resize', center);
  }, [open]);
  const vaultName = useStore(s => s.tree?.name ?? '仓库');
  const goBack = () => mobile && mobileDetail ? showDetail(false) : setOpen(false);
  useDialogEscape(open, goBack);
  useEffect(() => { if (!presence.mounted) { setMobileDetailState(false); setAxis(null); setNavQuery(''); setLocate(null); } }, [presence.mounted]);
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
    void readNativeFeatures().then(value => { if (live) setFeatures(value); }).catch(error => { if (live) setFeatureError(formatUserError(error)); });
    return () => { live = false; };
  }, [open]);
  useEffect(() => {
    const page = (next: Section) => () => { setMobileDetailState(true); setPluginTab(null); setSection(next); };
    const menus = page('menus'), scripts = page('userscripts'), automation = page('automation'), vault = page('vault'), git = page('git');
    window.addEventListener('menus:open-settings', menus);
    window.addEventListener('userscripts:open-settings', scripts);
    window.addEventListener('automation:open-settings', automation);
    window.addEventListener('vault-settings-open', vault);
    window.addEventListener('git-settings-open', git);
    return () => {
      window.removeEventListener('menus:open-settings', menus);
      window.removeEventListener('userscripts:open-settings', scripts);
      window.removeEventListener('automation:open-settings', automation);
      window.removeEventListener('vault-settings-open', vault);
      window.removeEventListener('git-settings-open', git);
    };
  }, []);
  useSyncExternalStore(subscribePlugins, pluginRevision);
  useEffect(() => {
    const listener = (e: Event) => { setMobileDetailState(true); setPluginTab((e as CustomEvent<string>).detail); };
    window.addEventListener('plugin-settings-open', listener);
    return () => window.removeEventListener('plugin-settings-open', listener);
  }, []);

  const loadSettings = useCallback(() => {
    setSettingsError('');
    return api.getSettings().then(value => { setSettings(value); setSettingsError(''); })
      .catch(cause => setSettingsError(formatUserError(cause, '读取设置失败')));
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true, changed = false;
    setSettingsError('');
    const update = (event: Event) => { changed = true; setSettings((event as CustomEvent).detail); setSettingsError(''); };
    window.addEventListener('settings-changed', update);
    void api.getSettings().then(value => { if (active && !changed) setSettings(value); })
      .catch(cause => { if (active && !changed) setSettingsError(formatUserError(cause, '读取设置失败')); });
    return () => { active = false; window.removeEventListener('settings-changed', update); };
  }, [open]);

  useEffect(() => {
    const show = (event: Event) => {
      setMobileDetailState(true); setPluginTab(null);
      setSection(event.type === 'hotkeys-settings-open' || (event as CustomEvent<string>).detail ? 'hotkeys' : 'search');
    };
    window.addEventListener('search-settings-open', show);
    window.addEventListener('hotkeys-settings-open', show);
    return () => { window.removeEventListener('search-settings-open', show); window.removeEventListener('hotkeys-settings-open', show); };
  }, []);

  // Rows are found by name once their page has rendered (pages may load data first).
  useEffect(() => {
    if (!locate || !presence.mounted || !modal.current) return;
    const root = modal.current, names = [locate.name, ...(locate.alt ?? [])];
    const find = () => {
      for (const content of root.querySelectorAll('.settings-content:not([hidden])'))
        for (const name of names) {
          const element = content.querySelector<HTMLElement>(`[data-setting-name="${CSS.escape(name)}"]`);
          if (element) return element;
        }
      return null;
    };
    let observer: MutationObserver | undefined, timeout = 0;
    const reveal = (element: HTMLElement) => {
      observer?.disconnect(); window.clearTimeout(timeout); setLocate(null);
      element.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      element.classList.remove('is-located'); void element.offsetWidth; element.classList.add('is-located');
      window.setTimeout(() => element.classList.remove('is-located'), 2000);
      // Desktop moves focus to the control; phones keep focus on Back so no soft keyboard opens.
      if (!mobile && element.classList.contains('setting-row'))
        element.querySelector<HTMLElement>('input:not([hidden]), select:not([hidden]), textarea, button')?.focus({ preventScroll: true });
    };
    const found = find();
    if (found) { reveal(found); return; }
    observer = new MutationObserver(() => { const element = find(); if (element) reveal(element); });
    observer.observe(root, { childList: true, subtree: true });
    timeout = window.setTimeout(() => { observer?.disconnect(); setLocate(null); }, 5000);
    return () => { observer?.disconnect(); window.clearTimeout(timeout); };
  }, [locate, presence.mounted, mobile]);

  const searchIndex = useMemo<SettingsIndexEntry[]>(() => [...SETTINGS_INDEX,
    ...formatRules.map(rule => ({ section: 'formatting' as const, name: formatterHelp(rule.getName()).text, desc: formatterHelp(rule.getDescription()).text, keywords: '格式化 linter' })),
    ...mathPackages.map(entry => ({ section: 'writing' as const, name: entry.name, keywords: 'mathjax 宏包' })),
  ], []);
  const query = navQuery.trim();
  const available = (s: Section) => s === 'agent' ? !!window.shaleDesktop?.agent : s !== 'userscripts' || !!userscriptBridge();
  const match = (term: string, text: string) => !!matchName(term, text);
  const results = useMemo(() => query ? searchSettings(query, searchIndex.filter(entry => available(entry.section)), match).slice(0, 60) : [],
    [query, searchIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  const sectionVisible = (s: Section) => available(s) && (!query
    || searchSettings(query, [{ section: s, name: labels[s], desc: SECTION_SUMMARIES[s] }], match).length > 0
    || results.some(result => result.entry.section === s));

  if (!presence.mounted) return null;
  const activePlugin = pluginTab && pluginTabs.has(pluginTab) ? pluginTab : null;
  // Opening a page ends the search so the page itself is shown.
  const openSection = (next: Section) => { setNavQuery(''); setSection(next); setPluginTab(null); showDetail(true); };
  const openPlugin = (id: string) => { setNavQuery(''); setPluginTab(id); showDetail(true); };
  const chooseResult = (entry: SettingsIndexEntry) => { openSection(entry.section); setLocate(entry); };
  const navButton = (key: string, label: string, icon: string, summary: string, active: boolean, onClick: () => void) => (
    <button key={key} type="button" aria-label={label} aria-current={active ? 'page' : undefined} className={active ? 'active' : ''} onClick={onClick}>
      <span className="settings-category-icon"><Icon name={icon} size={20} /></span>
      <span className="settings-category-text"><span>{label}</span><small>{summary}</small></span>
      <Icon className="settings-category-chevron" name="chevron-right" size={20} />
    </button>);
  const pluginEntries = [...pluginTabs].filter(([, tab]) => !query || searchSettings(query, [{ section: 'plugins', name: tab.name }], match).length > 0);
  const pluginGroup = pluginEntries.length > 0 && <div className="settings-nav-group" key="plugin-tabs">
    <div className="settings-nav-label">{PLUGIN_TABS_GROUP.title}</div>
    {pluginEntries.map(([id, tab]) => {
      const owner = (tab as { plugin?: { manifest?: { name?: string } } }).plugin?.manifest?.name;
      return navButton(id, tab.name, 'puzzle', owner && owner !== tab.name ? owner : '插件设置', activePlugin === id, () => openPlugin(id));
    })}
  </div>;
  const searchResults = query ? <div className="settings-search-results" role="region" aria-label="设置搜索结果">
    {results.length > 0 ? <><div className="settings-search-results-label">设置项</div><ul>{results.map(({ entry }) => <li key={`${entry.section}:${entry.name}`}>
      <button type="button" className="settings-search-result" onClick={() => chooseResult(entry)}>
        <span className="settings-search-result-section">{labels[entry.section]}</span>
        <span className="settings-search-result-name">{entry.name}</span>
        {entry.desc && <small>{entry.desc}</small>}
      </button></li>)}</ul></> : <SettingEmpty>没有匹配的设置项</SettingEmpty>}
  </div> : null;

  return (
    <SettingsMobileContext.Provider value={mobile}>
    <div className="modal-bg settings-backdrop" {...(presence.exiting ? { inert: '' } : {})} aria-hidden={presence.exiting || undefined} data-motion={presence.motion} onClick={() => setOpen(false)}>
      <div ref={modal} className={`modal settings-modal${mac ? ' is-macos' : ''}${mobile ? ' settings-mobile' : ''}${mobileDetail ? ' settings-detail' : ''}`}
        data-axis={mobile && axis ? axis : undefined} role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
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
          element.style.translate = `${left - centeredLeft}px ${top - centeredTop}px`;
        }} onPointerUp={() => { drag.current = undefined; }} onPointerCancel={() => { drag.current = undefined; }} onLostPointerCapture={() => { drag.current = undefined; }}>
          {mobile && mobileDetail && <button type="button" className="settings-back" aria-label="返回设置分类" onClick={() => showDetail(false)}><Icon name="arrow-left" size={24} /></button>}
          <span id="settings-title">{mobile ? mobileDetail ? (activePlugin ? pluginTabs.get(activePlugin)?.name : labels[section]) : '设置' : `设置 — ${vaultName}`}</span>
          <button type="button" title="关闭设置" aria-label="关闭设置" onClick={() => setOpen(false)}><Icon name="x" size={24} /></button></div>
        <div className="settings-layout">
          <div className="settings-nav" hidden={mobile && mobileDetail}>
            {mobile && <div className="settings-home-intro"><span>{vaultName}</span><h1 tabIndex={-1}>设置</h1></div>}
            <label className="settings-search"><Icon name="search" size={15} /><input type="search" aria-label="搜索设置" placeholder="搜索设置" value={navQuery}
              onChange={event => setNavQuery(event.target.value)} onKeyDown={event => {
                if (event.key === 'Escape' && navQuery && !event.nativeEvent.isComposing) { event.preventDefault(); setNavQuery(''); }
                if (event.key === 'Enter' && !event.nativeEvent.isComposing && query) {
                  event.preventDefault();
                  const first = NAV_GROUPS.flatMap(group => group.sections).find(s => sectionVisible(s));
                  if (results[0]) chooseResult(results[0].entry); else if (first) openSection(first);
                }
              }} /></label>
            {mobile && searchResults}
            {NAV_GROUPS.map(group => {
              const entries = group.sections.filter(sectionVisible);
              return <Fragment key={group.title}>
                {group.title === PLUGIN_TABS_GROUP.before && pluginGroup}
                {entries.length > 0 && <div className="settings-nav-group">
                  <div className="settings-nav-label">{group.title}</div>
                  {entries.map(s => navButton(s, labels[s], SECTION_ICONS[s], SECTION_SUMMARIES[s], !activePlugin && section === s, () => openSection(s)))}
                </div>}
              </Fragment>;
            })}
          </div>
          {!mobile && searchResults && <div className="settings-content settings-search-panel">{searchResults}</div>}
          <div className="settings-content" hidden={(mobile && !mobileDetail) || (!mobile && !!searchResults)} style={activePlugin ? { display: 'none' } : undefined}>
            {!settings && ['vault', 'appearance', 'git'].includes(section) && (settingsError
              ? <div><h2>{labels[section]}</h2><SettingError>{settingsError}</SettingError><div className="setting-actions"><button type="button" className="btn secondary" onClick={() => void loadSettings()}>重试</button></div></div>
              : <div className="loading-state"><LoadingIndicator label="正在读取设置" compact /></div>)}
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
            }} /> : featureError ? <div><h2>标签</h2><SettingError>{featureError}</SettingError></div>
              : <div className="loading-state"><LoadingIndicator label="正在读取标签设置" compact /></div>)}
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
            {section === 'agent' && window.shaleDesktop?.agent && <AgentSettings />}
            {section === 'mcp' && <McpSettings />}
          </div>
          {activePlugin && (!mobile || mobileDetail) && <PluginSettingsTab id={activePlugin} hidden={!mobile && !!searchResults} />}
        </div>
      </div>
    </div>
    </SettingsMobileContext.Provider>
  );
}

function PluginSettingsTab({ id, hidden }: { id: string; hidden: boolean }) {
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
      setError(formatUserError(e));
    }
    return () => {
      tab.hide();
      tab.containerEl.remove();
      if (sharedApp.setting.activeTab === tab) sharedApp.setting.activeTab = null;
    };
  }, [id]);
  return (
    <div className="settings-content" hidden={hidden}>
      <div ref={host} />
      <SettingError>{error}</SettingError>
    </div>
  );
}

function VaultSettings({ s, reload }: { s: any; reload: () => Promise<unknown> }) {
  const [path, setPath] = useState(s.vault.path);
  const [deleteMode, setDeleteMode] = useState(s.vault.deleteMode ?? 'trash');
  const [deleteError, setDeleteError] = useState('');
  const [browser, setBrowser] = useState<any>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState('');
  // Switching stays an explicit action: it reloads the window into the other Vault.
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
    } catch (error) { setSwitchError(formatUserError(error)); setSwitching(false); }
  };
  const saveDeleteMode = async (mode: string) => {
    const previous = deleteMode;
    setDeleteMode(mode); setDeleteError('');
    try {
      await api.putSettings({ vault: { deleteMode: mode } });
      await reload();
    } catch (cause) { setDeleteMode(previous); setDeleteError(`保存失败：${formatUserError(cause)}`); }
  };
  const browse = async (dir?: string) =>
    setBrowser(await api.browse(dir).catch((e) => ({ error: formatUserError(e) })));
  return (
    <div>
      <h2>文件与链接</h2>
      <FileLocationSettings vault={s.vault} onSaved={reload} />
      <SettingGroup title="仓库位置">
        <Row name="仓库路径" desc="本机存放笔记的文件夹">
          <input className="text-input" value={path} disabled={switching} onChange={(e) => setPath(e.target.value)} />
        </Row>
        <div className="setting-actions">
          <button type="button" className="btn secondary" disabled={switching} onClick={() => browse()}>浏览…</button>
          <button type="button" className="btn" onClick={save} disabled={switching || !path.trim()}>切换仓库</button>
          {switching && <LoadingIndicator label="正在切换仓库" compact />}
        </div>
        <SettingError>{switchError}</SettingError>
        {browser && !browser.error && (
          <div className="settings-folder-browser" role="group" aria-label="浏览文件夹">
            <div className="settings-folder-dir">
              <span>{browser.dir}</span>
              <button type="button" className="tool-btn" title="收起文件夹列表" aria-label="收起文件夹列表" onClick={() => setBrowser(null)}><Icon name="x" size={14} /></button>
            </div>
            <div className="settings-folder-entry">
              <button type="button" className="settings-folder-open" aria-label="上一级文件夹" onClick={() => browse(browser.parent)}>
                <Icon name="folder" size={15} /><span>..</span>
              </button>
            </div>
            {browser.folders.length === 0 && <SettingEmpty>此目录下没有子文件夹。</SettingEmpty>}
            {browser.folders.map((f: any) => (
              <div className="settings-folder-entry" key={f.path}>
                <button type="button" className="settings-folder-open" title={f.path} aria-label={`打开 ${f.name}`} onClick={() => browse(f.path)}>
                  <Icon name="folder" size={15} /><span>{f.name}</span><Icon name="chevron-right" size={16} />
                </button>
                <button type="button" className="btn secondary" aria-label={`选择 ${f.name}`} disabled={switching} onClick={() => setPath(f.path)}>选择</button>
              </div>
            ))}
          </div>
        )}
        <SettingError>{browser?.error}</SettingError>
      </SettingGroup>
      <SettingGroup title="文件删除">
        <Row
          name="删除文件时"
          desc="移入回收站可恢复；永久删除将无法恢复。"
          error={deleteError}
        >
          <select
            className="text-input"
            value={deleteMode}
            onChange={(e) => void saveDeleteMode(e.target.value)}
          >
            <option value="trash">移入回收站（可恢复）</option>
            <option value="permanent">永久删除</option>
          </select>
        </Row>
      </SettingGroup>
    </div>
  );
}

function FileLocationSettings({ vault, onSaved }: { vault: unknown; onSaved: () => Promise<unknown> }) {
  const [value, setValue] = useState(() => FilePlacementSchema.parse(vault));
  const folderList = useId();
  const folders = useSearch().entries.filter(entry => entry.kind === 'folder');
  const saver = useAutosave<FilePlacement>({ scope: 'file-placement', onDetachedError: detachedSaveError,
    validate: (key, next) => {
      const result = FilePlacementSchema.shape[key].safeParse(next);
      return result.success ? undefined : result.error.issues[0].message;
    },
    persist: patch => api.putSettings({ vault: patch }),
    onIdle: () => { void onSaved().catch(() => {}); },
  });
  // Adopt the persisted value unless the user is still editing.
  useEffect(() => { if (!saver.busy()) setValue(FilePlacementSchema.parse(vault)); }, [vault]);
  useEffect(() => { setValue(current => ({ ...current, ...saver.draft })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = <K extends keyof FilePlacement>(key: K, next: FilePlacement[K], debounce = false) => {
    setValue(current => ({ ...current, [key]: next }));
    saver.change(key, next, debounce);
  };
  const pickFolder = (key: 'newFileFolder' | 'agentFolder' | 'attachmentDir', title: string) => {
    void chooseInput(undefined, title, folders.map(folder => folder.path)).then(chosen => patch(key, chosen)).catch(() => {});
  };
  const { errors } = saver;
  return <SettingGroup title="默认位置">
    <SettingsDraftActions saver={saver} onDiscard={() => setValue(FilePlacementSchema.parse(vault))} />
    <Row name="新建文件的默认位置" error={errors.newFileLocation}><select className="text-input" aria-label="新建文件的默认位置" value={value.newFileLocation} onChange={event => patch('newFileLocation', event.target.value as FilePlacement['newFileLocation'])}>
      <option value="root">仓库根目录</option><option value="current">当前文件所在文件夹</option><option value="folder">指定文件夹</option>
    </select></Row>
    {value.newFileLocation === 'folder' && (
      <Row name="新建文件夹路径" desc="仓库相对路径；目录不存在时在新建时自动创建。" error={errors.newFileFolder}>
        <div className="setting-inline-field">
          <input className="text-input" aria-label="新建文件夹路径" placeholder="如 Notes/Inbox" list={folderList} value={value.newFileFolder} onChange={event => patch('newFileFolder', event.target.value, true)} />
          <button type="button" className="btn secondary" aria-label="选择新建文件夹路径" disabled={!folders.length} title={folders.length ? '选择仓库中的已有文件夹' : '仓库中暂无文件夹'} onClick={() => pickFolder('newFileFolder', '选择新建文件夹')}>选择</button>
        </div>
      </Row>
    )}
    <Row name="学习对话文件夹" desc="留空沿用普通文件位置。桌面端从此目录的 _Prompts 文件夹读取 System.md 和 Tasks/Compaction.md，保存后下次发送生效。" error={errors.agentFolder}>
      <div className="setting-inline-field">
        <input className="text-input" aria-label="学习对话文件夹" placeholder="如 Agents" list={folderList} value={value.agentFolder ?? ''} onChange={event => patch('agentFolder', event.target.value, true)} />
        <button type="button" className="btn secondary" aria-label="选择学习对话文件夹" disabled={!folders.length} title={folders.length ? '选择仓库中的已有文件夹' : '仓库中暂无文件夹'} onClick={() => pickFolder('agentFolder', '选择学习对话文件夹')}>选择</button>
      </div>
    </Row>
    <Row name="附件的默认位置" error={errors.attachmentLocation}><select className="text-input" aria-label="附件的默认位置" value={value.attachmentLocation} onChange={event => patch('attachmentLocation', event.target.value as FilePlacement['attachmentLocation'])}>
      <option value="root">仓库根目录</option><option value="current">当前文件所在文件夹</option><option value="folder">指定文件夹</option><option value="subfolder">当前文件夹下的子文件夹</option>
    </select></Row>
    {(value.attachmentLocation === 'folder' || value.attachmentLocation === 'subfolder') && <Row name={value.attachmentLocation === 'subfolder' ? '附件子文件夹路径' : '附件文件夹路径'} error={errors.attachmentDir}>
      {value.attachmentLocation === 'folder' ? <div className="setting-inline-field">
        <input className="text-input" aria-label="附件文件夹路径" placeholder="如 attachments" list={folderList} value={value.attachmentDir} onChange={event => patch('attachmentDir', event.target.value, true)} />
        <button type="button" className="btn secondary" aria-label="选择附件文件夹路径" disabled={!folders.length} title={folders.length ? '选择仓库中的已有文件夹' : '仓库中暂无文件夹'} onClick={() => pickFolder('attachmentDir', '选择附件文件夹')}>选择</button>
      </div> : <input className="text-input" aria-label="附件文件夹路径" placeholder="如 attachments" list={folderList} value={value.attachmentDir} onChange={event => patch('attachmentDir', event.target.value, true)} />}
    </Row>}
    <datalist id={folderList}>{folders.map(folder => <option key={folder.path} value={folder.path} />)}</datalist>
  </SettingGroup>;
}

const gitMessages: Partial<Record<keyof GitPreferences, string>> = {
  branch: '请输入分支名称（最多 240 个字符）', intervalSec: '请输入 60–86400 之间的整数',
  remote: '远程 URL 过长', token: '访问令牌过长', authorName: '作者名称过长', authorEmail: '作者邮箱过长', lfsPatterns: '最多 256 条规则',
};
const validateGit = (key: keyof GitPreferences, value: unknown) =>
  GitPreferencesSchema.shape[key].safeParse(value).success ? undefined : gitMessages[key] ?? '值无效';

function GitSettings({ s, reload }: { s: any; reload: () => unknown }) {
  const [g, setG] = useState<GitPreferences>({ ...s.git });
  const [intervalText, setIntervalText] = useState(String(s.git.intervalSec ?? ''));
  const [lfsText, setLfsText] = useState(((s.git.lfsPatterns ?? []) as string[]).join(' '));
  const [nativeSync, setNativeSync] = useState(false);
  useEffect(() => {
    let active = true;
    void request<{ status: { enabled: boolean } }>('/api/file-sync').then(value => { if (active) setNativeSync(value.status.enabled); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [log, setLog] = useState<string[]>([]);
  const logRef = useRef<HTMLTextAreaElement>(null);
  const saver = useAutosave<GitPreferences>({ scope: 'git', onDetachedError: detachedSaveError, validate: validateGit, persist: patch => api.putSettings({ git: patch }),
    onIdle: () => { void Promise.resolve(reload()).catch(() => {}); } });
  const { errors } = saver;
  const [actionError, setActionError] = useState(''), [actionBusy, setActionBusy] = useState(false);
  useEffect(() => {
    if (!Object.keys(saver.draft).length) return;
    setG(current => ({ ...current, ...saver.draft }));
    if (saver.draft.intervalSec !== undefined) setIntervalText(Number.isNaN(saver.draft.intervalSec) ? '' : String(saver.draft.intervalSec));
    if (saver.draft.lfsPatterns) setLfsText(saver.draft.lfsPatterns.join(' '));
  }, []); // Restore an unsaved draft when returning to this page.
  /** Toggles save at once; typed values after a pause. */
  const set = <K extends keyof GitPreferences>(key: K, value: GitPreferences[K], debounce = false) => {
    setG(current => ({ ...current, [key]: value }));
    saver.change(key, value, debounce);
  };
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
  const run = async (fn: () => Promise<any>, label: string) => {
    if (actionBusy) return;
    setActionBusy(true); setActionError('');
    try {
      if (!await saver.flush()) { setActionError('请先修正并保存设置，再执行操作。'); return; }
      append([`${label}…`]);
      const r = await fn();
      const lines: string[] = Array.isArray(r?.log)
        ? [`${label}${r.ok ? '完成' : '失败'}`, ...r.log]
        : [String(r?.message ?? JSON.stringify(r))];
      append(lines.flatMap((line) => String(line).split('\n')));
      if (r?.ok === false) setActionError(`${label}失败，请查看下方日志。`);
    } catch (cause) {
      const message = `${label}失败：${formatUserError(cause)}`;
      append([message]); setActionError(message);
    } finally { setActionBusy(false); }
  };
  const primary = nativeSync ? '立即备份' : '立即同步';
  const logTitle = nativeSync ? '备份日志' : '同步日志';
  return (
    <div>
      <h2>Git 备份与版本</h2>
      <SettingGroup title="连接与身份">
      <Row name="启用 Git" error={errors.enabled}>
        <input type="checkbox" checked={g.enabled} onChange={(e) => set('enabled', e.target.checked)} />
      </Row>
      <Row name="远程 URL" desc="远程仓库地址" error={errors.remote}>
        <input className="text-input" placeholder="https://github.com/owner/repo.git" value={g.remote} onChange={(e) => set('remote', e.target.value, true)} />
      </Row>
      <Row name="分支" error={errors.branch}>
        <input className="text-input" value={g.branch} onChange={(e) => set('branch', e.target.value, true)} />
      </Row>
      <Row name="访问令牌 (PAT)" desc="留空时使用本机 Git 凭据；不修改则保留原令牌。" error={errors.token}>
        {/* Secret edits use the same delayed save and close flush as other text fields. */}
        <input className="text-input" type="password" autoComplete="new-password" value={g.token}
          onChange={(e) => set('token', e.target.value, true)} />
      </Row>
      <Row name="作者名称" error={errors.authorName}>
        <input className="text-input" value={g.authorName} onChange={(e) => set('authorName', e.target.value, true)} />
      </Row>
      <Row name="作者邮箱" error={errors.authorEmail}>
        <input className="text-input" value={g.authorEmail} onChange={(e) => set('authorEmail', e.target.value, true)} />
      </Row>
      </SettingGroup>
      <SettingGroup title={nativeSync ? '备份方式' : '同步方式'}>
      <Row name={nativeSync ? '定时备份' : '自动同步'} desc={nativeSync ? '定期提交并推送到此设备的备份分支' : '按下方间隔自动拉取、提交并推送'} error={errors.autoSync}>
        <input type="checkbox" checked={g.autoSync} onChange={(e) => set('autoSync', e.target.checked)} />
      </Row>
      <Row name="保存时自动提交" desc={nativeSync ? '保存后约 5 秒自动备份' : '保存后约 5 秒自动提交并推送'} error={errors.autoCommitOnSave}>
        <input type="checkbox" checked={g.autoCommitOnSave} onChange={(e) => set('autoCommitOnSave', e.target.checked)} />
      </Row>
      <Row name="间隔（秒）" error={errors.intervalSec}>
        <input className="text-input" type="number" min={60} max={86400} value={intervalText}
          onChange={(e) => { setIntervalText(e.target.value); set('intervalSec', e.target.value.trim() ? Number(e.target.value) : Number.NaN, true); }} />
      </Row>
      <Row name="Git LFS 规则" desc="使用 Git LFS 跟踪的文件匹配规则，以空格分隔" error={errors.lfsPatterns}>
        <input className="text-input" placeholder="如 *.pdf *.zip" value={lfsText}
          onChange={(e) => { setLfsText(e.target.value); set('lfsPatterns', e.target.value.split(/\s+/).filter(Boolean), true); }} />
      </Row>
      </SettingGroup>
      <div className="setting-actions">
        <button type="button" className="btn" disabled={actionBusy} onClick={() => run(() => api.gitSync(), primary)}>{primary}</button>
        <button type="button" className="btn secondary" disabled={actionBusy} onClick={() => run(api.gitInit, '初始化仓库')}>初始化仓库</button>
        <button type="button" className="btn secondary" disabled={actionBusy} onClick={() => run(api.gitClone, '克隆')}>克隆</button>
        <button type="button" className="btn secondary" disabled={actionBusy} onClick={() => run(api.gitPull, '拉取')}>拉取</button>
        <button type="button" className="btn secondary" disabled={actionBusy} onClick={() => run(() => api.gitCommit(), '提交')}>提交</button>
        <button type="button" className="btn secondary" disabled={actionBusy} onClick={() => run(api.gitPush, '推送')}>推送</button>
        {actionBusy && <LoadingIndicator label="正在执行 Git 操作" compact />}
      </div>
      <SettingsDraftActions saver={saver} onDiscard={() => { setG({ ...s.git }); setIntervalText(String(s.git.intervalSec)); setLfsText(s.git.lfsPatterns.join(' ')); setActionError(''); }} />
      <SettingError>{actionError}</SettingError>
      <SettingGroup title={logTitle}>
        <div className="settings-log-head" data-setting-name="同步日志">
          <span>{logTitle}</span>
          {log.length > 0 && (
            <button type="button" className="btn secondary" onClick={() => setLog([])}>
              清空
            </button>
          )}
        </div>
        <textarea
          ref={logRef}
          className="settings-log"
          aria-label={logTitle}
          readOnly
          placeholder="暂无操作记录"
          value={log.join('\n')}
        />
      </SettingGroup>
    </div>
  );
}

function Plugins() {
  useSyncExternalStore(subscribePlugins, pluginRevision);
  const [plugins, setPlugins] = useState<any[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const load = () => {
    setLoadError('');
    return api
      .listPlugins()
      .then((r) => setPlugins(r.plugins))
      .catch((cause) => setLoadError(formatUserError(cause, '读取插件列表失败')));
  };
  useEffect(() => {
    void load();
  }, []);
  return (
    <div>
      <h2>第三方插件</h2>
      <SettingGroup title="已安装插件">
        <ConfigurationFile name="插件文件夹" path=".shale/plugins" />
        {plugins === null && !loadError && <div className="loading-state"><LoadingIndicator label="正在读取插件列表" compact /></div>}
        <SettingError>{loadError}</SettingError>
        {plugins && plugins.length === 0 && <SettingEmpty>尚未安装第三方插件。</SettingEmpty>}
        {plugins?.map((p) => {
          const status = pluginStatuses.get(p.id);
          const statusNode = status?.state === 'loading'
            ? <LoadingIndicator label="正在加载插件" size="inline" />
            : `${pluginStateLabels[status?.state ?? 'disabled']}${status?.error ? `：${formatUserError(status.error)}` : ''}`;
          return <Row
            key={p.id}
            name={<>{p.name} <span className="setting-version">v{p.version}</span></>}
            desc={<>{p.description && <>{p.description}<br /></>}<span role="status">{statusNode}</span></>}
            error={errors[p.id]}
          >
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={async (e) => {
                setErrors(({ [p.id]: _, ...rest }) => rest);
                try {
                  await setPluginEnabled(p.id, e.target.checked);
                  await load();
                } catch (error) {
                  setErrors(current => ({ ...current, [p.id]: formatUserError(error) }));
                }
              }}
              aria-label={`启用 ${p.name}`}
            />
          </Row>;
        })}
      </SettingGroup>
    </div>
  );
}

type PluginState = NonNullable<ReturnType<typeof pluginStatuses.get>>['state'];
const pluginStateLabels: Record<PluginState, string> = {
  loading: '', loaded: '已加载', disabled: '未启用', error: '加载失败', unsupported: '不支持',
};

const THEME_PRESETS = ['#456b55', '#4758b8', '#7855a4', '#a23e55', '#916322', '#267a83'];

function Appearance({ s }: { s: any }) {
  const systemTheme = useSystemTheme();
  const [fontTextSize, setFontTextSize] = useState(String(s.ui.fontTextSize ?? documentAppearance.fontTextSize.default));
  const [fileLineWidth, setFileLineWidth] = useState(String(s.ui.fileLineWidth ?? documentAppearance.fileLineWidth.default));
  const [ctrlWheelFontSize, setCtrlWheelFontSize] = useState(s.ui.ctrlWheelFontSize ?? false);
  const saver = useAutosave<UiSettings>({ scope: 'appearance', onDetachedError: detachedSaveError,
    validate: (key, value) => {
      const result = UiSettingsSchema.shape[key].safeParse(value);
      if (result.success) return undefined;
      const limits = documentAppearance[key as keyof typeof documentAppearance];
      return limits ? `请输入 ${limits.min}–${limits.max} 之间的整数。` : '值无效';
    },
    persist: patch => api.putSettings({ ui: patch }),
  });
  const errors = saver.errors, saving = saver.busy();
  useEffect(() => {
    if (saver.busy()) return;
    setFontTextSize(String(s.ui.fontTextSize ?? documentAppearance.fontTextSize.default));
    setFileLineWidth(String(s.ui.fileLineWidth ?? documentAppearance.fileLineWidth.default));
    setCtrlWheelFontSize(s.ui.ctrlWheelFontSize ?? false);
  }, [s.ui.fontTextSize, s.ui.fileLineWidth, s.ui.ctrlWheelFontSize]);
  useEffect(() => {
    if (saver.draft.fontTextSize !== undefined) setFontTextSize(Number.isNaN(saver.draft.fontTextSize) ? '' : String(saver.draft.fontTextSize));
    if (saver.draft.fileLineWidth !== undefined) setFileLineWidth(Number.isNaN(saver.draft.fileLineWidth) ? '' : String(saver.draft.fileLineWidth));
    if (saver.draft.ctrlWheelFontSize !== undefined) setCtrlWheelFontSize(saver.draft.ctrlWheelFontSize);
  }, []);
  const [snippets, setSnippets] = useState<CssSnippets>();
  const [query, setQuery] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const reloadSnippets = () => {
    setError(''); void readCssSnippets().then(value => {
      setSnippets(value);
      window.dispatchEvent(new CustomEvent('vault-configuration-changed', { detail: { path: '.shale/snippets' } }));
    }).catch(cause => setError(formatUserError(cause)));
  };
  useEffect(() => {
    let active = true;
    void readCssSnippets().then(value => { if (active) setSnippets(value); }).catch(cause => { if (active) setError(formatUserError(cause)); });
    return () => { active = false; };
  }, []);
  const save = (patch: Partial<UiSettings>) => {
    for (const key of Object.keys(patch) as (keyof UiSettings)[]) saver.change(key, patch[key]!);
  };
  const changeNumber = (key: keyof typeof documentAppearance, value: string) => {
    if (key === 'fontTextSize') setFontTextSize(value); else setFileLineWidth(value);
    saver.change(key, value.trim() ? Number(value) : Number.NaN, true);
  };
  const source: UiSettings['themeColorSource'] = saver.draft.themeColorSource ?? s.ui.themeColorSource ?? 'default';
  const seed: string = saver.draft.themeSeed ?? s.ui.themeSeed ?? '#456b55';
  return (
    <div>
      <h2>外观</h2>
      <SettingsDraftActions saver={saver} onDiscard={() => { setFontTextSize(String(s.ui.fontTextSize)); setFileLineWidth(String(s.ui.fileLineWidth)); setCtrlWheelFontSize(s.ui.ctrlWheelFontSize ?? false); }} />
      <SettingGroup title="主题">
      <Row name="基础颜色" desc="应用界面与文档使用浅色、深色，或跟随系统切换。" error={errors.theme}>
        <select className="text-input" value={saver.draft.theme ?? s.ui.theme} onChange={event => void save({ theme: event.target.value as UiSettings['theme'] })}>
          <option value="shale-light">浅色</option>
          <option value="shale-dark">深色</option>
          <option value="system">跟随系统</option>
        </select>
      </Row>
      </SettingGroup>
      <SettingGroup title="主题色">
        <Row name="颜色来源" desc="自动生成配套的浅色与深色界面色板。" error={errors.themeColorSource}>
          <select className="text-input" value={source} onChange={event => void save({ themeColorSource: event.target.value as UiSettings['themeColorSource'] })}>
            <option value="default">默认配色</option><option value="custom">自定义主题色</option><option value="system">跟随系统配色</option>
          </select>
        </Row>
        {source === 'custom' && <>
          <Row name="自定义主题色" desc="选择颜色或下方预设主题色。" error={errors.themeSeed}>
            <input type="color" aria-label="自定义主题色" value={seed} onChange={event => void save({ themeSeed: event.target.value, themeColorSource: 'custom' })} />
          </Row>
          <div className="theme-color-presets" role="group" aria-label="预设主题色">
            {THEME_PRESETS.map(color => <button type="button" key={color} aria-label={`使用主题色 ${color}`}
              aria-pressed={seed.toLowerCase() === color} style={{ '--seed-color': color } as import('react').CSSProperties}
              onClick={() => void save({ themeSeed: color, themeColorSource: 'custom' })} />)}
          </div>
        </>}
        {source === 'system' && <>
          <Row name="系统配色" desc={systemTheme.checking ? <LoadingIndicator label="正在检查系统配色" compact />
            : `${systemTheme.label}${!systemTheme.seed ? '；暂用已保存的备用主题色' : ''}`}>
            <button type="button" className="btn secondary" disabled={systemTheme.checking} onClick={() => { void refreshSystemTheme(); }}>刷新系统配色</button>
          </Row>
          <Row name="备用主题色" desc="系统配色不可用时使用。" error={errors.themeSeed}>
            <input type="color" aria-label="备用主题色" value={seed} onChange={event => void save({ themeSeed: event.target.value })} />
          </Row>
        </>}
        <div className="theme-preview" aria-hidden="true">
          <span className="theme-preview-title">标题</span><span className="theme-preview-body">正文与背景</span><span className="theme-preview-action">主要操作</span>
        </div>
      </SettingGroup>
      <SettingGroup title="页面颜色">
        {(['pageColorLight', 'pageColorDark'] as const).map(key => {
          const label = key === 'pageColorLight' ? '浅色页面' : '深色页面';
          const { base, text, surface, nested, border } = pagePalette(key, saver.draft[key] ?? s.ui[key] ?? pageDefaults[key]);
          return <Fragment key={key}>
            <Row name={label} desc={base.toUpperCase()} error={errors[key]}>
              <input type="color" aria-label={label} value={base} onChange={event => saver.change(key, event.target.value)} />
              <button className="btn secondary" type="button" disabled={base === pageDefaults[key]}
                aria-label={label + '恢复默认'} onClick={() => saver.change(key, pageDefaults[key])}>恢复默认</button>
            </Row>
            <div className="page-color-preview" style={{ background: base, color: text, borderColor: border }}>
              反应速率
              <span style={{ background: surface, borderColor: border }}>速率方程 <code style={{ background: nested }}>v = k[A]</code></span>
            </div>
          </Fragment>;
        })}
      </SettingGroup>
      <SettingGroup title="正文">
        <Row name="Ctrl＋滚轮调整正文字号" desc="在 Markdown 编辑和阅读区域按住 Ctrl 滚动滚轮可缩放正文字号。" error={errors.ctrlWheelFontSize}>
          <input type="checkbox" checked={ctrlWheelFontSize}
            onChange={event => { setCtrlWheelFontSize(event.target.checked); void save({ ctrlWheelFontSize: event.target.checked }); }} />
        </Row>
        <Row name="正文字号" desc={`编辑和阅读同步生效，${documentAppearance.fontTextSize.min}–${documentAppearance.fontTextSize.max} px；不改变界面字号。`} error={errors.fontTextSize}>
          <input className="text-input" type="number" min={documentAppearance.fontTextSize.min} max={documentAppearance.fontTextSize.max}
            step={1} value={fontTextSize} onChange={event => changeNumber('fontTextSize', event.target.value)} />
        </Row>
        <Row name="正文列宽（含左右边距）" desc={`${documentAppearance.fileLineWidth.min}–${documentAppearance.fileLineWidth.max} px（含两侧各 32 px 边距，默认 700 px）；窄窗口自动适配。`} error={errors.fileLineWidth}>
          <input className="text-input" type="number" min={documentAppearance.fileLineWidth.min} max={documentAppearance.fileLineWidth.max}
            step={1} value={fileLineWidth} onChange={event => changeNumber('fileLineWidth', event.target.value)} />
        </Row>
        <Row name="恢复默认正文外观" desc="正文字号 18 px，正文列宽 700 px。">
          <button type="button" className="btn secondary" disabled={saving} onClick={() => {
            setFontTextSize(String(documentAppearance.fontTextSize.default)); setFileLineWidth(String(documentAppearance.fileLineWidth.default));
            void save({ fontTextSize: documentAppearance.fontTextSize.default, fileLineWidth: documentAppearance.fileLineWidth.default });
          }}>恢复默认</button>
        </Row>
      </SettingGroup>
      <CalloutSettings />
      <SettingGroup title="CSS 样式片段">
        <ConfigurationFile name="图片自定义属性" path=".shale/embeds.css" desc="定义 .embed-property-名称 规则，即可在图片的“添加属性”菜单中使用。" />
        <ConfigurationFile name="片段文件夹" path=".shale/snippets">
          <button type="button" className="btn secondary" disabled={busy} onClick={reloadSnippets}>刷新</button>
        </ConfigurationFile>
        {!snippets && !error && <div className="loading-state"><LoadingIndicator label="正在读取样式片段" compact /></div>}
        {snippets && snippets.snippets.length > 0 && (
          <Row name="搜索片段"><input className="text-input" type="search" placeholder="搜索片段…" value={query} onChange={event => setQuery(event.target.value)} /></Row>
        )}
        {snippets && !snippets.snippets.length && <SettingEmpty>暂无 CSS 片段。将 .css 文件放入此文件夹后刷新。</SettingEmpty>}
        {(() => {
          const filteredSnippets = snippets?.snippets.filter(snippet => snippet.name.toLowerCase().includes(query.toLowerCase())) ?? [];
          if (snippets && snippets.snippets.length > 0 && !filteredSnippets.length) {
            return <SettingEmpty>没有匹配的 CSS 片段。</SettingEmpty>;
          }
          return filteredSnippets.map(snippet => <Row key={snippet.name} name={snippet.name}>
            <input type="checkbox" disabled={busy} checked={snippet.enabled} onChange={event => {
              setBusy(true); setError('');
              void setCssSnippetEnabled(snippets!.source, snippet.name, event.target.checked).then(setSnippets)
                .catch(cause => setError(formatUserError(cause))).finally(() => setBusy(false));
            }} />
          </Row>);
        })()}
        <SettingError>{error}</SettingError>
      </SettingGroup>
    </div>
  );
}

function InterfaceSettings({ s }: { s: any }) {
  const leftOpen = useStore(state => state.leftOpen), rightOpen = useStore(state => state.rightOpen);
  return <div>
    <h2>界面</h2>
    <SettingGroup title="侧栏">
      <Row name="显示左侧栏"><input type="checkbox" checked={leftOpen} onChange={() => useStore.getState().toggleLeft()} /></Row>
      <Row name="显示右侧栏"><input type="checkbox" checked={rightOpen} onChange={() => useStore.getState().toggleRight()} /></Row>
    </SettingGroup>
    {s ? <TypingPointerGuardSettings ui={s.ui} /> : <div className="loading-state"><LoadingIndicator label="正在读取设置" compact /></div>}
  </div>;
}

function TypingPointerGuardSettings({ ui }: { ui: Partial<UiSettings> }) {
  const limits = typingPointerGuardDelay;
  const persistedEnabled = ui.typingPointerGuard ?? false, persistedDelay = ui.typingPointerGuardMs ?? limits.default;
  const [enabled, setEnabled] = useState(persistedEnabled);
  const [delay, setDelay] = useState(String(persistedDelay));
  const saver = useAutosave<UiSettings>({ scope: 'typing-pointer-guard', onDetachedError: detachedSaveError,
    validate: (key, value) => UiSettingsSchema.shape[key].safeParse(value).success ? undefined : `请输入 ${limits.min}–${limits.max} 之间的整数。`,
    persist: patch => api.putSettings({ ui: patch }),
  });
  useEffect(() => {
    if (saver.busy()) return;
    setEnabled(persistedEnabled); setDelay(String(persistedDelay));
  }, [persistedEnabled, persistedDelay]);
  useEffect(() => {
    if (saver.draft.typingPointerGuard !== undefined) setEnabled(saver.draft.typingPointerGuard);
    if (saver.draft.typingPointerGuardMs !== undefined) setDelay(Number.isNaN(saver.draft.typingPointerGuardMs) ? '' : String(saver.draft.typingPointerGuardMs));
  }, []);
  const changeDelay = (value: string) => {
    setDelay(value); saver.change('typingPointerGuardMs', value.trim() ? Number(value) : Number.NaN, true);
  };
  return <>
    <SettingGroup title="触控板防误触">
      <SettingsDraftActions saver={saver} onDiscard={() => { setEnabled(persistedEnabled); setDelay(String(persistedDelay)); }} />
      <Row name="打字时忽略触控板点击" desc="打字后短暂忽略触控板或鼠标点击，防止手掌误触（组合键点击、滚动与触屏不受影响）。" error={saver.errors.typingPointerGuard}>
        <input type="checkbox" checked={enabled}
          onChange={event => { setEnabled(event.target.checked); saver.change('typingPointerGuard', event.target.checked); }} />
      </Row>
      <Row name="忽略时长（毫秒）" desc={`最后一次按键后开始计时，${limits.min}–${limits.max} ms，默认 ${limits.default} ms。`} error={saver.errors.typingPointerGuardMs}>
        <input className="text-input" type="number" min={limits.min} max={limits.max} step={100} disabled={!enabled}
          value={delay} onChange={event => changeDelay(event.target.value)} />
      </Row>
    </SettingGroup>
  </>;
}

function EditorSettings() {
  const viewMode = useStore(state => state.defaultViewMode);
  const lineNumbers = useLineNumbers();
  const [error, setError] = useState('');
  const toolbarPosition = useBoardToolbarPosition();
  const [toolbarError, setToolbarError] = useState('');
  const headingNavigation = useHeadingNavigation();
  const [headingError, setHeadingError] = useState('');
  return <div>
    <h2>编辑器</h2>
    <NativeVimSettings />
    <SettingGroup title="文档视图">
      <Row name="白板工具栏位置" desc="选择白板工具栏靠近哪一边。" error={toolbarError}>
        <select className="text-input" aria-label="白板工具栏位置" value={toolbarPosition} onChange={event => {
          setToolbarError('');
          void api.putSettings({ ui: { boardToolbarPosition: event.target.value } })
            .catch(cause => setToolbarError(`保存失败：${formatUserError(cause)}`));
        }}>
          <option value="bottom">底部</option><option value="top">顶部</option>
          <option value="left">左侧</option><option value="right">右侧</option>
        </select>
      </Row>
      <Row name="右侧标题导航" desc="按正文顺序排列。标题层级越深，刻度越短。" error={headingError}>
        <select className="text-input" aria-label="右侧标题导航" value={headingNavigation} onChange={event => {
          setHeadingError('');
          void api.putSettings({ ui: { headingNavigation: event.target.value } })
            .catch(cause => setHeadingError(`保存失败：${formatUserError(cause)}`));
        }}>
          <option value="h1">仅 H1</option>
          <option value="h1-h6">H1–H6（不含 H7）</option>
          <option value="all">全部标题（H1–H7）</option>
        </select>
      </Row>
      <Row name="行号" desc="仅在编辑时显示。混合行号在当前行显示绝对行号，其余行显示相对距离，上方为负，下方为正。" error={error}>
        <select className="text-input" aria-label="行号" value={lineNumbers} onChange={event => {
          setError('');
          void api.putSettings({ ui: { lineNumbers: event.target.value as LineNumberStyle } })
            .catch(cause => setError(`保存失败：${formatUserError(cause)}`));
        }}>
          <option value="off">关闭</option><option value="absolute">绝对行号（1、2、3…）</option><option value="relative">混合行号（−1、当前行号、+1）</option>
        </select>
      </Row>
      <Row name="默认编辑视图" desc="新打开文档时使用的模式，可在文档右下角单独切换。"><select className="text-input" value={viewMode} onChange={event => useStore.setState({ defaultViewMode: event.target.value as typeof viewMode })}>
        <option value="live">实时预览</option><option value="source">源码模式</option><option value="reading">阅读视图</option>
      </select></Row>
    </SettingGroup>
    <MarkdownSyntaxSettings />
  </div>;
}

/** Vault-level grammar switches; saving reloads this window so every view reparses. */
function MarkdownSyntaxSettings() {
  const [state, setState] = useState<MarkdownSyntaxState | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => {
    api.getMarkdownSyntax().then(value => { setState(value); setError(value.error); }, cause => setError(`读取失败：${formatUserError(cause)}`));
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
      setSaving(false); setError(`保存失败：${formatUserError(cause)}`); load();
    });
  };
  return <SettingGroup title="Markdown 语法" desc="随当前仓库同步；更改后将自动保存并重新加载窗口。">
    <Row name="缩进代码块" desc="开启时，行首缩进 4 空格或 1 个 Tab 解析为代码块；关闭后仅识别 ``` 围栏代码块。" error={error}>
      <input type="checkbox" aria-label="缩进代码块" disabled={!state || saving} checked={state?.configuration.indentedCode ?? true}
        onChange={event => change({ ...state!.configuration, indentedCode: event.target.checked })} />
    </Row>
    {saving && <div className="setting-busy"><LoadingIndicator label="正在保存并重新加载" compact /></div>}
  </SettingGroup>;
}

function About() {
  return <div>
    <h2>关于 Shale</h2>
    <p className="setting-description">本地优先的个人知识库与 Markdown 写作应用。</p>
    <SettingGroup title="版本与项目">
      <Row name="当前版本"><span>{appVersion()}</span></Row>
      <Row name="项目仓库" desc="个人维护与定制版本"><a href="https://github.com/AlexbeatsZ/shale" target="_blank" rel="noreferrer">AlexbeatsZ/shale</a></Row>
      <Row name="GitHub"><a href="https://github.com/AlexbeatsZ" target="_blank" rel="noreferrer">AlexbeatsZ</a></Row>
      <Row name="Fork 来源" desc="基于上游开源项目继续开发"><a href="https://github.com/xnohat/webobsidian" target="_blank" rel="noreferrer">上游项目</a></Row>
    </SettingGroup>
  </div>;
}
type SearchTextFields = { fuzzyRules: string; historyKeys: string };
const parseFuzzyRules = (text: string) => text.trim() ? text.split(/[,，]/).map(rule => rule.trim()).filter(Boolean).map(rule => rule.split('=')) : [];
const validateSearchText = (key: keyof SearchTextFields, value: string) => {
  if (key !== 'fuzzyRules') return undefined;
  const pairs = parseFuzzyRules(value);
  return pairs.length > 16 || pairs.some(pair => pair.length !== 2 || pair.some(part => !/^[a-z]{1,6}$/.test(part))) ? '请输入最多 16 组 a=b 规则' : undefined;
};

function SearchSettingsPanel() {
  const { settings } = useSearch();
  const [rules, setRules] = useState(settings.fuzzyRules.map((r) => r.join('=')).join(', '));
  const [historyKeys, setHistoryKeys] = useState(settings.historyKeys);
  const [error, setError] = useState('');
  const save = (patch: Parameters<typeof updateSearch>[0]) => {
    setError('');
    void updateSearch(patch).catch((e) => setError(formatUserError(e)));
  };
  const text = useAutosave<SearchTextFields>({ scope: 'search', onDetachedError: detachedSaveError,
    validate: validateSearchText,
    persist: patch => updateSearch({
      ...(patch.fuzzyRules !== undefined ? { fuzzyRules: parseFuzzyRules(patch.fuzzyRules) as [string, string][] } : {}),
      ...(patch.historyKeys !== undefined ? { historyKeys: patch.historyKeys } : {}),
    }),
  });
  useEffect(() => {
    if (text.draft.fuzzyRules !== undefined) setRules(text.draft.fuzzyRules);
    if (text.draft.historyKeys !== undefined) setHistoryKeys(text.draft.historyKeys);
  }, []); // Restore an unsaved draft when returning to this page.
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
      <SettingGroup title="搜索选项" desc="支持 #标签 和 -#排除，多个以空格分隔；#父标签 自动包含子标签。">
      {toggles.map(([key, label]) => (
        <Row key={key} name={label}>
          <input
            type="checkbox"
            checked={settings[key]}
            onChange={(e) => save({ [key]: e.target.checked })}
          />
        </Row>
      ))}
      <SettingError>{error}</SettingError>
      <SettingsDraftActions saver={text} onDiscard={() => { setRules(settings.fuzzyRules.map(rule => rule.join('=')).join(', ')); setHistoryKeys(settings.historyKeys); }} />
      <Row name="模糊音规则" desc="例如 zh=z, n=l；留空表示不启用模糊音" error={text.errors.fuzzyRules}>
        <input className="text-input" value={rules} onChange={(e) => { setRules(e.target.value); text.change('fuzzyRules', e.target.value, true); }} />
      </Row>
      <Row name="历史文件选择键" desc="快速切换历史文件时使用的按键序列" error={text.errors.historyKeys}>
        <input className="text-input" placeholder="如 1234567890" value={historyKeys} onChange={(e) => { setHistoryKeys(e.target.value); text.change('historyKeys', e.target.value, true); }} />
      </Row>
      </SettingGroup>
    </div>
  );
}
