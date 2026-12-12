import LoadingIndicator from './LoadingIndicator';
import { useEffect, useState } from 'react';
import { SettingEmpty, SettingError, SettingGroup, SettingRow } from './SettingRow';
import ConfigurationFile from './ConfigurationFile';
import { sharedApp } from '../lib/plugins';
import { readAutomation, type AutomationSettings as Preferences, type AutomationConfiguration } from '../lib/userCommands';
import { formatUserError } from '../lib/userError';

export default function AutomationSettings() {
  const [snapshot, setSnapshot] = useState<AutomationConfiguration>();
  const [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void readAutomation().then(value => { if (active) { setSnapshot(value); setMessage(''); } })
      .catch(error => { if (active) setMessage(formatUserError(error)); });
    return () => { active = false; };
  }, []);
  const run = (work: () => Promise<AutomationConfiguration>) => {
    if (busy) return;
    setBusy(true); setMessage('');
    void work().then(setSnapshot).catch(error => setMessage(formatUserError(error))).finally(() => setBusy(false));
  };
  const save = (patch: Partial<Preferences>) => {
    if (snapshot) run(() => sharedApp.automation.save(snapshot.source, { ...snapshot.settings, ...patch }));
  };
  return <div>
    <h2>用户指令与模板</h2>
    <SettingError>{message}</SettingError>
    {!snapshot && !message && <div className="loading-state"><LoadingIndicator label="正在读取用户指令与模板" compact /></div>}
    <SettingGroup>
      <ConfigurationFile path=".shale/automation.jsonc" desc="在外部编辑指令、模板快捷键和新建文件规则，保存后自动生效。">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => run(async () => { await sharedApp.automation.reload(); return readAutomation(); })}>重新加载</button>
      </ConfigurationFile>
      {snapshot && !snapshot.source.exists && <SettingRow name="创建配置" desc="将当前设置保存为配置文件。">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => save({})}>创建配置文件</button>
      </SettingRow>}
    </SettingGroup>
    {snapshot && <fieldset disabled={busy}>
      <SettingGroup title="JavaScript 指令">
        {!snapshot.settings.commands.length && <SettingEmpty>暂无用户指令。请在配置文件中添加。</SettingEmpty>}
        {snapshot.settings.commands.map(command => <SettingRow key={command.id} name={command.name}>
          <input type="checkbox" checked={command.enabled} onChange={event => save({ commands: snapshot.settings.commands.map(item => item.id === command.id ? { ...item, enabled: event.target.checked } : item) })} />
        </SettingRow>)}
      </SettingGroup>
      <SettingGroup title="笔记模板">
        <SettingRow name="模板目录" desc="使用当前仓库的相对路径。">
          <input className="text-input" key={snapshot.settings.templates.folder} defaultValue={snapshot.settings.templates.folder} onBlur={event => {
            if (event.target.value !== snapshot.settings.templates.folder) save({ templates: { ...snapshot.settings.templates, folder: event.target.value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') } });
          }} />
        </SettingRow>
        {snapshot.settings.templates.folder && <ConfigurationFile name="模板文件夹" path={snapshot.settings.templates.folder} />}
        <SettingRow name="模板指令" desc="在配置文件中维护模板快捷指令。"><span>{snapshot.settings.templates.bindings.length} 个</span></SettingRow>
        <SettingRow name="新建文件模板规则" desc="在配置文件中维护按目录自动应用模板的规则。"><span>{snapshot.settings.templates.folderRules.length} 条</span></SettingRow>
      </SettingGroup>
    </fieldset>}
  </div>;
}
