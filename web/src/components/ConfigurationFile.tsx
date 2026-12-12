import { useState, type ReactNode } from 'react';
import Icon from './Icon';
import { SettingRow } from './SettingRow';
import { useStore } from '../lib/store';
import { formatUserError } from '../lib/userError';

/** Configuration files use the desktop's single external-open boundary. */
export default function ConfigurationFile({ path, name = '配置文件', desc, onOpen, children }: {
  path: string; name?: string; desc?: ReactNode; onOpen?: () => Promise<unknown>; children?: ReactNode;
}) {
  const [error, setError] = useState('');
  const desktop = window.shaleDesktop;
  const open = onOpen ?? (desktop ? () => desktop.openVaultPath(path) : undefined);
  const run = (work: () => Promise<unknown>) => {
    setError('');
    void Promise.resolve().then(work).catch(cause => setError(formatUserError(cause)));
  };
  const copy = () => run(async () => {
    await navigator.clipboard.writeText(path);
    useStore.getState().notify('已复制路径');
  });
  return <>
    <SettingRow name={name} desc={<>{desc}{desc && <br />}<code>{path}</code></>} error={error}>
      <div className="config-file-actions">
        {children}
        {open && <button type="button" className="tool-btn" title="在外部打开" aria-label={`在外部打开${name}`}
          onClick={() => run(open)}><Icon name="folder" size={16} /></button>}
        <button type="button" className="tool-btn" title="复制路径" aria-label={`复制${name}路径`} onClick={copy}><Icon name="copy" size={16} /></button>
      </div>
    </SettingRow>
  </>;
}
