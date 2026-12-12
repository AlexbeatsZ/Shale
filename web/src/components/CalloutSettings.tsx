import { useState, useSyncExternalStore } from 'react';
import { CALLOUT_CONFIGURATION_PATH } from '@shale/markdown-core';
import { calloutConfigurationSnapshot, subscribeCalloutConfiguration, createCalloutConfiguration, reloadCalloutConfiguration } from '../lib/calloutConfiguration';
import { formatUserError } from '../lib/userError';
import ConfigurationFile from './ConfigurationFile';
import { SettingError, SettingGroup, SettingRow } from './SettingRow';

export default function CalloutSettings() {
  const snapshot = useSyncExternalStore(subscribeCalloutConfiguration, calloutConfigurationSnapshot);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = (action: () => Promise<void>) => {
    setBusy(true); setError('');
    void action().catch(cause => setError(formatUserError(cause))).finally(() => setBusy(false));
  };
  return <SettingGroup title="Callout 类型">
    <ConfigurationFile name="类型定义" path={CALLOUT_CONFIGURATION_PATH}
      desc="在外部编辑类型标签、图标和颜色，保存后自动生效。">
      <button type="button" className="btn secondary" disabled={busy} onClick={() => run(reloadCalloutConfiguration)}>重新加载</button>
    </ConfigurationFile>
    {!snapshot.source?.exists && <SettingRow name="创建配置文件" desc="创建默认 Callout 类型配置文件并打开。">
      <button type="button" className="btn secondary" disabled={busy || !snapshot.source} onClick={() => run(async () => {
        await createCalloutConfiguration();
        await window.shaleDesktop?.openVaultPath(CALLOUT_CONFIGURATION_PATH);
      })}>创建配置文件</button>
    </SettingRow>}
    <SettingError>{error || snapshot.error}</SettingError>
  </SettingGroup>;
}
