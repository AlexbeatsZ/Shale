import LoadingIndicator from './LoadingIndicator';
import { useEffect, useState } from 'react';
import { bootstrapUserscripts, refreshUserscripts, useUserscripts, userscriptRequest } from '../lib/userscripts/client';
import type { ScriptRecord, ScriptMenu } from '../lib/userscripts/types';
import { formatUserError } from '../lib/userError';
import { confirmAction } from '../lib/shale/ui';
import { SettingEmpty, SettingError, SettingGroup, SettingRow } from './SettingRow';
import ConfigurationFile from './ConfigurationFile';

const UPDATE_STATE_LABELS: Record<string, string> = {
  saved: '已保存',
  current: '已是最新版本',
  updated: '已更新',
  available: '有可用更新',
  'approval-required': '新版本等待批准',
  'import-review': '等待批准',
  unavailable: '无更新源',
  error: '检查失败',
};

const RUNTIME_STATE_LABELS: Record<string, string> = {
  injected: '已注入',
  running: '运行中',
  ready: '就绪',
  skipped: '已跳过',
  disabled: '未启用',
  unapproved: '未批准',
  blocked: '已拦截',
  error: '执行出错',
};

function labelFor(map: Record<string, string>, value: string) {
  return map[value] ?? value;
}

function permissions(script: ScriptRecord) {
  return `${script.metadata.grants.join(', ') || '(无特殊权限，运行于页面环境)'}\n@connect: ${script.metadata.connects.join(', ') || '(仅同源)'}\nURL: ${[...script.metadata.matches, ...script.metadata.includes].join(', ') || '(无匹配)'}\n排除: ${[...script.metadata.excludes, ...script.metadata.excludeMatches].join(', ') || '(无)'}`;
}
function ScriptSettings({ script, run }: { script: ScriptRecord; run: (work: () => Promise<unknown>) => void }) {
  const [reviewed, setReviewed] = useState(false);
  useEffect(() => setReviewed(false), [script.revision, script.update.candidateId]);
  const action = (name: string, extra: Record<string, unknown> = {}) => userscriptRequest(name, { id: script.id, revision: script.revision, ...extra });
  const pending = script.update.pending;
  const hasUpdate = Boolean(pending || script.update.availableVersion || script.update.state === 'available');
  const scriptDesc = [script.metadata.version || '无版本号', script.metadata.description].filter(Boolean).join(' · ');
  return <SettingGroup title={script.metadata.name} desc={scriptDesc}>
    <SettingRow name="启用脚本" desc="下次页面加载生效。"><input type="checkbox" checked={script.enabled} onChange={event => run(() => action('configure', { enabled: event.target.checked }))} /></SettingRow>
    <SettingRow name="允许自动更新"><input type="checkbox" checked={script.autoUpdate} onChange={event => run(() => action('configure', { autoUpdate: event.target.checked }))} /></SettingRow>
    <SettingRow name="脚本源码" desc="仅用于外部查看；如需修改，请编辑后重新导入并批准。"><button type="button" className="btn secondary" onClick={() => run(() => action('open-source'))}>外部打开</button></SettingRow>
    <SettingRow name="检查更新" desc={`${labelFor(UPDATE_STATE_LABELS, script.update.state)}${script.update.availableVersion ? ` → ${script.update.availableVersion}` : ''}`}><button type="button" className="btn secondary" onClick={() => run(() => action('check'))}>检查更新</button></SettingRow>
    {hasUpdate && <SettingRow name="安装可用更新"><button type="button" className="btn" onClick={() => run(() => action('update'))}>更新</button></SettingRow>}
    <SettingError>{script.update.error && `${formatUserError(script.update.error)}；已保留原版本。`}</SettingError>
    <details><summary>匹配、权限与兼容提示</summary><pre>{permissions(script)}</pre>
      {script.warnings.map(warning => <p key={warning}>{warning}</p>)}
      <p>执行时机：{script.metadata.runAt}；仅顶层页面。{script.sourceUrl && ` 导入来源：${script.sourceUrl}`}</p>
      <SettingRow name="已检查当前源码、匹配范围与权限"><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} /></SettingRow>
      <button type="button" className="btn" disabled={!reviewed} onClick={() => run(async () => { await action('approve'); setReviewed(false); })}>批准当前版本权限</button>
    </details>
    {pending && <details><summary>待更新版本 {pending.metadata.version}</summary>
      <pre>{permissions({ ...script, metadata: pending.metadata })}</pre>
      {pending.warnings.map(warning => <p key={warning}>{warning}</p>)}
      <div className="setting-actions">
        <button type="button" className="btn secondary" onClick={() => run(() => action('open-source', { pending: true, candidateId: script.update.candidateId }))}>外部查看待更新源码</button>
        <button type="button" className="btn" onClick={() => run(() => action('approve', { pending: true, candidateId: script.update.candidateId }))}>批准并安装以上更新</button>
      </div>
    </details>}
    <SettingRow name="卸载脚本" desc="同时删除此脚本的全部数据，卸载后请刷新已打开的匹配页面。"><button type="button" className="btn danger" onClick={() => void confirmAction(`确定要卸载「${script.metadata.name}」吗？此操作将同时删除该脚本的全部数据，卸载后请刷新已打开的匹配页面。`, { title: '卸载脚本', confirmText: '卸载', warning: true }).then(ok => { if (ok) run(() => action('remove')); })}>卸载</button></SettingRow>
  </SettingGroup>;
}

export function UserscriptSettings() {
  const { snapshot, error, supported } = useUserscripts();
  const [busy, setBusy] = useState(false), [failure, setFailure] = useState(''), [url, setUrl] = useState('');
  const [menus, setMenus] = useState<ScriptMenu[]>([]);
  const [storePath, setStorePath] = useState('');
  useEffect(() => bootstrapUserscripts(), []);
  useEffect(() => {
    if (!supported) return;
    let active = true;
    void userscriptRequest('paths').then(paths => { if (active) setStorePath(paths.store); })
      .catch(cause => { if (active) setFailure(formatUserError(cause)); });
    return () => { active = false; };
  }, [supported, snapshot?.vault]);
  const run = (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true); setFailure('');
    void work().then(() => refreshUserscripts()).catch(cause => setFailure(formatUserError(cause))).finally(() => setBusy(false));
  };
  if (!supported) return <section><h2>内置浏览器脚本</h2><SettingEmpty>内置浏览器脚本仅支持桌面端。</SettingEmpty></section>;
  return <section aria-label="内置浏览器用户脚本" aria-busy={busy}>
    <h2>内置浏览器脚本</h2>
    {!snapshot && !error && <div className="loading-state"><LoadingIndicator label="正在处理用户脚本" compact /></div>}
    <SettingError>{failure || error}</SettingError>
    <fieldset disabled={busy}>
      <SettingGroup title="配置与源码">
        {storePath && <ConfigurationFile name="脚本配置与存储" path={storePath} desc="本地脚本存储文件；脚本选项请在各脚本界面中设置。" onOpen={() => userscriptRequest('open-store')}>
          <button type="button" className="btn secondary" onClick={() => run(() => userscriptRequest('open-directory'))}>打开文件夹</button>
          <button type="button" className="btn secondary" onClick={() => run(() => refreshUserscripts())}>刷新列表</button>
        </ConfigurationFile>}
      </SettingGroup>
      <SettingGroup title="导入脚本" desc="导入后默认关闭，请先查看源码、匹配范围和权限，批准后再启用。">
        <SettingRow name="从网址导入" desc="输入 .user.js 脚本网址"><div className="setting-inline-field"><input className="text-input" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://…/script.user.js" /><button type="button" className="btn" disabled={!url.trim()} onClick={() => run(async () => { await userscriptRequest('import', { url: url.trim() }); setUrl(''); })}>导入</button></div></SettingRow>
        <SettingRow name="从文件导入"><input aria-label="从文件导入用户脚本" type="file" accept=".js,.user.js,.txt,text/javascript,text/plain" onChange={event => {
          const file = event.target.files?.[0]; event.target.value = '';
          if (file) run(async () => { if (file.size > 8 * 1024 * 1024) throw new Error('文件超过 8 MB'); await userscriptRequest('import', { source: await file.text() }); });
        }} /></SettingRow>
      </SettingGroup>
      {snapshot && <>
        <SettingGroup title="自动更新">
          <SettingRow name="定期检查更新"><input type="checkbox" checked={snapshot.autoUpdate} onChange={event => run(() => userscriptRequest('settings', { autoUpdate: event.target.checked }))} /></SettingRow>
          <SettingRow name="检查间隔（小时）"><input className="text-input" type="number" min={1} max={720} key={snapshot.intervalHours} defaultValue={snapshot.intervalHours} onBlur={event => {
            const value = Number(event.target.value); if (value !== snapshot.intervalHours) run(() => userscriptRequest('settings', { intervalHours: value }));
          }} /></SettingRow>
          <SettingRow name="检查全部更新" desc="发现新版后自动安装；新增权限或匹配范围需手动批准。"><button type="button" className="btn secondary" onClick={() => run(() => userscriptRequest('check'))}>检查更新</button></SettingRow>
        </SettingGroup>
        {!snapshot.scripts.length && <SettingGroup title="已安装脚本"><SettingEmpty>尚未安装脚本。</SettingEmpty></SettingGroup>}
        {snapshot.scripts.map(script => <ScriptSettings key={script.id} script={script} run={run} />)}
        <SettingGroup title="运行状态">
          <details><summary>页面执行状态（{snapshot.statuses.length}）</summary>
            {!snapshot.statuses.length && <SettingEmpty>暂无正在运行的页面脚本。</SettingEmpty>}
            {snapshot.statuses.map((status, index) => <p key={index}>{status.url} · {snapshot.scripts.find(script => script.id === status.scriptId)?.metadata.name || '页面'} · {labelFor(RUNTIME_STATE_LABELS, status.state)}{status.message && `：${status.message}`}</p>)}
          </details>
        </SettingGroup>
      </>}
      <SettingGroup title="已打开页面的脚本菜单">
        <SettingRow name="刷新脚本菜单"><button type="button" className="btn secondary" onClick={() => run(async () => setMenus(await userscriptRequest('menus')))}>刷新</button></SettingRow>
        {!menus.length && <SettingEmpty>暂无可用的脚本菜单项。</SettingEmpty>}
        {menus.map(menu => <SettingRow key={`${menu.guestId}:${menu.scriptId}:${menu.id}`} name={menu.label} desc={menu.url}><button type="button" className="btn secondary" onClick={() => run(() => userscriptRequest('invoke-menu', menu))}>执行</button></SettingRow>)}
      </SettingGroup>
    </fieldset>
  </section>;
}
