import { useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api';
import { debugStatus, subscribeDebug, updateDebug, captureDebug, flushDebug, exportDebug } from '../lib/debug';
import { formatUserError } from '../lib/userError';
import { confirmAction } from '../lib/shale/ui';
import { SettingError, SettingGroup, SettingRow } from './SettingRow';

export default function DebugSettings() {
  const status = useSyncExternalStore(subscribeDebug, debugStatus);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = async (work: () => Promise<unknown>) => { setBusy(true); setError(''); try { await work(); } catch (cause) { setError(formatUserError(cause)); } finally { setBusy(false); } };
  return <div><h2>调试</h2>
    <SettingGroup title="编辑器记录">
      <SettingRow name="开启调试记录" desc="在本地记录编辑操作与渲染异常以排查问题，重启后保持开启。">
        <input type="checkbox" checked={status.enabled} disabled={busy} onChange={event => void run(() => updateDebug(event.target.checked, status.source))} />
      </SettingRow>
      <SettingRow name="包含笔记源码" desc="记录笔记正文与输入内容以还原问题（导出文件将包含这些内容）。">
        <input type="checkbox" checked={status.source} disabled={busy} onChange={event => void run(() => updateDebug(status.enabled, event.target.checked))} />
      </SettingRow>
      <SettingRow name="记录当前现场" desc="出现异常时抓取当前编辑器状态快照。">
        <button type="button" className="btn secondary" disabled={busy || !status.enabled} onClick={() => void run(async () => { captureDebug(); await flushDebug(); })}>记录现场</button>
      </SettingRow>
    </SettingGroup>
    <SettingGroup title="日志">
      <SettingRow name="记录状态">
        <span role="status">{status.enabled ? '正在记录' : '已关闭'} · 本页 {status.recorded} 条{status.dropped ? ` · 已丢弃 ${status.dropped} 条` : ''}</span>
      </SettingRow>
      <SettingRow name="导出调试日志" desc="将本地调试记录导出为日志文件（最多保留 32 MB）。">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void run(exportDebug)}>导出日志</button>
      </SettingRow>
      <SettingRow name="清空调试日志" desc={status.enabled ? '删除本地已保存的调试记录（需先关闭调试记录）。' : '删除本地已保存的调试记录。'}>
        <button type="button" className="btn danger" disabled={busy || status.enabled} onClick={() => void confirmAction('确定要清空本地已保存的全部调试日志吗？此操作无法撤销。', { title: '清空调试日志', confirmText: '清空日志', warning: true }).then(ok => { if (ok) void run(() => api.clearDebug()); })}>清空日志</button>
      </SettingRow>
      <SettingError>{error || status.error}</SettingError>
    </SettingGroup>
  </div>;
}
