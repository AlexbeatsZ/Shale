import { useEffect, useState } from 'react';
import { vaultRequestIdentity } from '../lib/api';
import { agentModes, type AgentAccount, type AgentAccess, type AccessChange } from '../../../desktop/src/agentTypes';
import { SettingGroup, SettingRow as Row, SettingError } from './SettingRow';
import LoadingIndicator from './LoadingIndicator';
import { refreshAgentModels } from '../lib/agentModels';

export default function AgentSettings() {
  const host = window.shaleDesktop!.agent!;
  const [accounts, set] = useState<AgentAccount[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const run = async (operation: () => Promise<unknown>, reload = true) => {
    wait(true); fail('');
    try {
      await operation();
      if (reload) { set(await host.accounts()); refreshAgentModels(); }
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
    finally { wait(false); }
  };
  const [access, setAccess] = useState<AgentAccess>();
  const load = async (change?: AccessChange) => setAccess(await host.access(await vaultRequestIdentity(), change));
  useEffect(() => {
    void run(async () => { await load(); set(await host.accounts()); }, false);
    return host.onAccessChange(() => { void load().catch(e => fail(String(e))); });
  }, [host]);
  const change = (request?: AccessChange) => run(() => load(request), false);
  const description = {
    vault: '只读取当前仓库中的文件。不能写入、执行命令或使用联网工具。',
    machine: '可读取本机文件，包括仓库外的私人资料。不能写入、执行命令或使用联网工具。',
    ask: '可读取本机文件。写入、执行命令、联网、启动和调用外部工具前都会询问。',
    full: '可自动读写本机文件、运行命令、联网并调用已启用的工具，无需逐次确认。',
  };
  return <div>
    <h2>学习对话</h2>
    <SettingError>{error}</SettingError>
    {access && <>
    <SettingGroup title="访问权限" desc="仅对本机当前仓库生效。所选模型服务会收到读取的内容。更改权限或工具会停止正在进行的回答。">
      <Row name="权限范围" desc={description[access.mode]}>
        <button className="btn secondary" disabled={busy} onClick={() => void change('choose')}>{agentModes[access.mode]} ▾</button>
      </Row>
    </SettingGroup>
    <SettingGroup title="技能与工具">
      <Row name="自动选择技能" desc="有候选技能时额外请求一次。手动输入 @ 指定的技能优先。">
        <input type="checkbox" disabled={busy} checked={access.autoSkill} onChange={e => void change({ autoSkill: e.target.checked })} />
      </Row>
      <Row name="本机工具包" desc="在学习对话文件夹的 Prompts/Skills 下，每个技能可添加 tool.json。只启用可信的本机程序，配置改动后需要重新启用。只读模式不运行工具包。">
        <button className="btn secondary" disabled={busy} onClick={() => void change('folder')}>打开技能目录</button>
        <button className="btn secondary" disabled={busy} onClick={() => void change()}>重新扫描</button>
      </Row>
      {access.packs.map(pack => <Row key={pack.id} name={pack.label} error={pack.error}>
        <input type="checkbox" disabled={busy || !!pack.error} checked={pack.enabled}
          onChange={e => void change({ pack: pack.id, enabled: e.target.checked })} />
      </Row>)}
    </SettingGroup>
    </>}
    <SettingGroup title="模型服务与账号" desc="所选模型服务会收到对话、固定资料和按需检索的笔记内容。外部 API 可能单独计费。">
      <Row name="模型服务" desc="刷新后，所有可用模型都会出现在对话的模型选择器中。">
        {busy && <LoadingIndicator size="inline" label="处理中" />}
        <button className="btn secondary" disabled={busy} onClick={() => void run(async () => {})}>刷新服务</button>
      </Row>
      {accounts.map(a => <Row key={a.id} name={a.label} desc={!a.enabled ? '请检查授权' : a.kind === 'codex' ? '独立 Codex 运行时可能附加工具和协作指令。' : undefined}>
        {a.kind === 'plan' && <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.login(a.id))}>重新授权</button>}
        {a.kind !== 'plus' && <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.remove(a.id))}>移除账号</button>}
      </Row>)}
      <Row name="添加账号">
        <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.login())}>Continue with ChatGPT</button>
        <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.importFile())}>导入 auth.json 或服务配置</button>
      </Row>
    </SettingGroup>
  </div>;
}
