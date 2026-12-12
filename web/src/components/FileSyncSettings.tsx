import LoadingIndicator from './LoadingIndicator';
import { useEffect, useState } from 'react';
import { request } from '../lib/api';
import { SettingError, SettingGroup, SettingRow, SettingsDraftActions } from './SettingRow';
import { useStore } from '../lib/store';
import { useAutosave } from '../lib/settingsAutosave';
import { formatUserError } from '../lib/userError';
import { FileSyncPreferencesSchema, type FileSyncPreferences, type FileSyncStatus } from '../../../server/src/contracts/fileSync';
import { defaultPort } from '../../../sync-server/protocol.mjs';

type Connection = { preferences: FileSyncPreferences; status: FileSyncStatus };
const resolutionLabels = { 'fast-forward': '更新为服务器版本', deleted: '按服务器删除', merged: '自动合并' } as const;
const phases: Record<FileSyncStatus['phase'], string> = {
  disabled: '未启用', idle: '就绪', syncing: '同步中', error: '连接失败', conflict: '等待处理冲突', recovery: '等待恢复',
};

const preferenceMessages: Partial<Record<keyof FileSyncPreferences, string>> = {
  endpoints: '最多 16 个地址，每个不超过 2048 个字符', token: '访问令牌过长', intervalSec: '请输入 5–3600 之间的整数',
};
const validatePreference = (key: keyof FileSyncPreferences, value: unknown) =>
  FileSyncPreferencesSchema.shape[key].safeParse(value).success ? undefined : preferenceMessages[key] ?? '值无效';
const endpointList = (text: string) => text.split(/\r?\n/).map(value => value.trim()).filter(Boolean);

export default function FileSyncSettings() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [addresses, setAddresses] = useState('');
  const [intervalText, setIntervalText] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const loadConnection = () => {
    setLoadError('');
    return request<Connection>('/api/file-sync').then(value => {
      const preferences = { ...value.preferences, ...saver.draft };
      setConnection({ ...value, preferences });
      setAddresses(preferences.endpoints.join('\n')); setIntervalText(Number.isNaN(preferences.intervalSec) ? '' : String(preferences.intervalSec));
    }).catch(failure => setLoadError(formatUserError(failure, '读取同步设置失败')));
  };
  useEffect(() => {
    let active = true;
    void request<Connection>('/api/file-sync').then(value => {
      if (!active) return;
      const preferences = { ...value.preferences, ...saver.draft };
      setConnection({ ...value, preferences });
      setAddresses(preferences.endpoints.join('\n')); setIntervalText(Number.isNaN(preferences.intervalSec) ? '' : String(preferences.intervalSec));
    }).catch(failure => { if (active) setLoadError(formatUserError(failure, '读取同步设置失败')); });
    return () => { active = false; };
  }, []);
  // Preferences apply as they change; the endpoint keeps the whole preference object.
  const saver = useAutosave<FileSyncPreferences>({ scope: 'file-sync',
    onDetachedError: message => useStore.getState().notify(`设置${message}`, 0),
    validate: validatePreference,
    persist: async patch => {
      const current = await request<Connection>('/api/file-sync');
      const preferences = { ...current.preferences, ...patch };
      await request('/api/file-sync', { method: 'PUT', body: JSON.stringify(preferences) });
      const value = await request<Connection>('/api/file-sync');
      setConnection(current => current && { ...current, status: value.status });
    },
  });
  const { errors } = saver;
  const update = <K extends keyof FileSyncPreferences>(key: K, value: FileSyncPreferences[K], debounce = false) => {
    setConnection(current => current && ({ ...current, preferences: { ...current.preferences, [key]: value } }));
    saver.change(key, value, debounce);
  };
  const action = async (kind: 'run' | 'refresh' | 'recheck') => {
    if (!connection) return;
    setBusy(true); setActionError('');
    try {
      if (!await saver.flush()) { setActionError('请先修正并保存设置，再执行操作。'); return; }
      if (kind !== 'refresh') await request(`/api/file-sync/${kind === 'run' ? 'run' : 'resolve'}`, {
        method: 'POST', body: JSON.stringify(kind === 'run' ? {} : { choice: kind }),
      });
      const value = await request<Connection>('/api/file-sync');
      setConnection(current => current && { ...current, status: value.status });
    } catch (failure) { setActionError(formatUserError(failure)); }
    finally { setBusy(false); }
  };
  const status = connection?.status;
  return <div>
    <h2>文件同步</h2>
    {!connection ? loadError ? <><SettingError>{loadError}</SettingError><div className="setting-actions"><button type="button" className="btn secondary" onClick={() => void loadConnection()}>重试</button></div></> : <div className="loading-state"><LoadingIndicator label="正在读取同步设置" compact /></div> : <>
      <SettingGroup title="连接">
        <SettingRow name="启用文件同步" error={errors.enabled}><input type="checkbox" checked={connection.preferences.enabled} onChange={event => update('enabled', event.target.checked)} /></SettingRow>
        <SettingRow name="同步地址" desc="每行一个地址，按顺序依次尝试连接。" error={errors.endpoints}>
          <textarea className="text-input" rows={5} value={addresses}
            placeholder={`192.168.1.10:${defaultPort}\nhttps://example.com/shale-sync/v1/`}
            onChange={event => { setAddresses(event.target.value); saver.change('endpoints', endpointList(event.target.value), true); }} />
        </SettingRow>
        <SettingRow name="访问令牌" desc="保存在当前仓库配置中，请勿公开分享仓库。" error={errors.token}>
          {/* Secret edits use the same delayed save and close flush as other text fields. */}
          <input className="text-input" type="password" autoComplete="new-password" value={connection.preferences.token}
            onChange={event => update('token', event.target.value, true)} />
        </SettingRow>
        <SettingRow name="检查间隔（秒）" error={errors.intervalSec}>
          <input className="text-input" type="number" min={5} max={3600} value={intervalText}
            onChange={event => { setIntervalText(event.target.value); update('intervalSec', event.target.value.trim() ? Number(event.target.value) : Number.NaN, true); }} />
        </SettingRow>
      </SettingGroup>
      <div className="setting-actions">
        <button type="button" className="btn" disabled={busy || !status?.enabled} onClick={() => void action('run')}>立即同步</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void action('refresh')}>刷新状态</button>
        {busy && <LoadingIndicator label="正在同步" compact />}
      </div>
      <SettingsDraftActions saver={saver} onDiscard={() => {
        setActionError('');
        void request<Connection>('/api/file-sync').then(value => {
          setConnection(value); setAddresses(value.preferences.endpoints.join('\n')); setIntervalText(String(value.preferences.intervalSec));
        }).catch(cause => setActionError(formatUserError(cause)));
      }} />
      <SettingError>{actionError}</SettingError>
      <SettingGroup title="状态">
        <SettingRow name="同步状态"><span role="status">{status && phases[status.phase]}{status?.message && ` · ${status.message}`}</span></SettingRow>
        {status?.activeEndpoint && <SettingRow name="当前地址"><span>{status.activeEndpoint}</span></SettingRow>}
        {status?.lastSuccess && <SettingRow name="上次完成"><time>{new Date(status.lastSuccess).toLocaleString()}</time></SettingRow>}
        {status?.conflictDirectory && <SettingRow name="保留的冲突文件"><span>{status.conflictDirectory}</span></SettingRow>}
        {!!status?.conflictBranches.length && <SettingRow name="冲突分支"><span className="setting-multiline">{status.conflictBranches.join('\n')}</span></SettingRow>}
        {status?.phase === 'conflict' && <div className="setting-actions">
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void action('recheck')}>重新比较</button>
        </div>}
      </SettingGroup>
      {!!status?.recentResolutions.length && <SettingGroup title="最近自动处理">
        {status.recentResolutions.map(item => <SettingRow key={`${item.at}-${item.path}`} name={item.path}
          desc={new Date(item.at).toLocaleString()}><span>{resolutionLabels[item.kind]}</span></SettingRow>)}
      </SettingGroup>}
    </>}
  </div>;
}
