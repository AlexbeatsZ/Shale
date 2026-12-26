import { useEffect, useState } from 'react';
import { vaultRequestIdentity } from '../lib/api';
import { agentModes, agentMemoryModes, type AgentAccount, type AgentAccess, type AccessChange,
  type AgentMemoryMode, type AgentMemoryStatus } from '../../../desktop/src/agentTypes';
import { SettingGroup, SettingRow as Row, SettingError } from './SettingRow';
import LoadingIndicator from './LoadingIndicator';
import { AgentAccountManagerModal } from './AgentAccountManager';
import { refreshAgentModels, useAgentModels } from '../lib/agentModels';
import { useStore } from '../lib/store';

function PromptSettings() {
  const [files, setFiles] = useState<Record<string, string>>();
  const [selected, select] = useState('');
  const [working, setWorking] = useState(false);
  const [error, fail] = useState('');
  const groups = new Map<string, string[]>();
  for (const name of Object.keys(files ?? {})) {
    const group = name.startsWith('最近请求/') ? '最近请求' : name.startsWith('Tools/') ? '工具' : name.startsWith('Tasks/') ? '任务' : '提示词模板';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(name);
  }
  async function load(action: 'view' | 'open') {
    setWorking(true); fail('');
    try {
      const next = await window.shaleDesktop!.agent!.prompts(await vaultRequestIdentity(), action);
      if (action === 'view' || files) {
        setFiles(next);
        select(current => Object.hasOwn(next, current) ? current : Object.keys(next)[0] ?? '');
      }
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
    finally { setWorking(false); }
  }
  async function copy(text: string) {
    fail('');
    try {
      await navigator.clipboard.writeText(text);
      useStore.getState().notify('已复制内容');
    } catch { fail('复制失败，请选中文字后手动复制。'); }
  }
  return <SettingGroup title="提示词">
    <Row name="模板与最近请求" desc="最近请求可能包含对话和笔记原文。打开目录会补齐缺失的模板。" error={error}>
      {working && <LoadingIndicator size="inline" label="处理中" />}
      <button className="btn secondary" disabled={working} aria-expanded={!!files}
        onClick={() => { if (files) { setFiles(undefined); fail(''); } else void load('view'); }}>
        {files ? '收起提示词' : '查看提示词'}
      </button>
      <button className="btn secondary" disabled={working} onClick={() => void load('open')}>打开提示词目录</button>
    </Row>
    {files && <>
      <div className="setting-actions agent-prompt-actions">
        <select aria-label="提示词文件" value={selected} disabled={working} onChange={e => select(e.currentTarget.value)}>
          {[...groups].map(([label, names]) => <optgroup key={label} label={label}>
            {names.map(name => <option key={name} value={name}>{name}</option>)}
          </optgroup>)}
        </select>
        <button className="btn secondary" disabled={working} onClick={() => void load('view')}>刷新</button>
        <button className="btn secondary" disabled={!files[selected] || working}
          onClick={() => void copy(files[selected])}>复制内容</button>
      </div>
      <pre key={selected} className="agent-prompt-preview" tabIndex={0}>{files[selected]}</pre>
    </>}
  </SettingGroup>;
}

function MemorySettings({ access, busy, change }: {
  access: AgentAccess; busy: boolean; change: (request: AccessChange) => Promise<void>;
}) {
  const host = window.shaleDesktop!.agent!;
  const [status, setStatus] = useState<AgentMemoryStatus>();
  const [error, fail] = useState('');
  const [working, setWorking] = useState(false);
  const canRun = access.memory === 'auto' && (access.mode === 'ask' || access.mode === 'full');
  useEffect(() => {
    if (working) return;
    let stopped = false, timer: number | undefined;
    async function refresh() {
      try {
        const next = await host.memory(await vaultRequestIdentity(), 'status');
        if (stopped) return;
        setStatus(next);
        if (canRun) timer = window.setTimeout(refresh, next.running ? 1500 : 5000);
      } catch (e) {
        if (!stopped) fail(e instanceof Error ? e.message : String(e));
      }
    }
    void refresh();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [host, access, canRun, working]);
  async function perform(action: 'run' | 'open') {
    setWorking(true); fail('');
    try { setStatus(await host.memory(await vaultRequestIdentity(), action)); }
    catch (e) { fail(e instanceof Error ? e.message : String(e)); }
    finally { setWorking(false); }
  }
  const modeHint = {
    off: '不读取或整理长期记忆，保留已有文件。',
    read: '回答时按需读取已有记忆，不自动整理。',
    auto: !canRun ? '当前权限为只读，仅使用已有记忆。'
      : '空闲时自动归类并更新摘要和档案。每批额外请求同一模型 1–3 次，占用额度。独立 Codex CLI 不支持自动整理。'
        + (access.mode === 'ask' ? '每批写入前确认一次。' : '完全访问下自动写入。'),
  };
  const summary = status && [status.running ? '正在整理' : '', `待整理 ${status.pending} 项`, status.message].filter(Boolean).join(' · ');
  return <SettingGroup title="长期记忆" desc="记忆以 Markdown 文件随仓库同步。更改模式会停止正在进行的回答和整理。">
    <Row name="记忆模式" desc={modeHint[access.memory]}>
      <select aria-label="记忆模式" disabled={busy} value={access.memory}
        onChange={e => { fail(''); void change({ memory: e.currentTarget.value as AgentMemoryMode }); }}>
        {Object.entries(agentMemoryModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </Row>
    <Row name="整理状态" desc={summary} error={error}>
      {working && <LoadingIndicator size="inline" label="处理中" />}
      <button className="btn secondary" disabled={busy || working || !canRun || !status?.pending || status.running}
        onClick={() => void perform('run')}>立即整理</button>
      <button className="btn secondary" disabled={busy || working} onClick={() => void perform('open')}>打开记忆目录</button>
    </Row>
  </SettingGroup>;
}

export default function AgentSettings() {
  const host = window.shaleDesktop!.agent!;
  const [accounts, set] = useState<AgentAccount[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [managerOpen, setManagerOpen] = useState(false);
  const run = async (operation: () => Promise<unknown>, reload = true) => {
    wait(true); fail('');
    try {
      await operation();
      if (reload) { set(await host.accounts()); refreshAgentModels(); }
    } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
    finally { wait(false); }
  };
  const [access, setAccess] = useState<AgentAccess>();
  const { groups } = useAgentModels();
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
    <MemorySettings access={access} busy={busy} change={change} />
    <SettingGroup title="模型默认值" desc="新建学习对话会使用这里的推理强度。已有对话会保留自己的设置。">
      <Row name="新对话默认推理强度" desc={access.defaultEffort ? '新对话将使用所选强度。' : '使用模型默认强度。'}>
        <select aria-label="新对话默认推理强度" disabled={busy} value={access.defaultEffort}
          onChange={e => void change({ defaultEffort: e.currentTarget.value })}>
          <option value="">模型默认</option>
          {[...new Set(groups.flatMap(group => group.models.flatMap(model => model.efforts)))].map(effort =>
            <option key={effort} value={effort}>{({ none: '关闭', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高' } as Record<string, string>)[effort] ?? effort}</option>)}
        </select>
      </Row>
    </SettingGroup>
    <PromptSettings />
    <SettingGroup title="技能与工具">
      <Row name="自动选择技能" desc="有候选技能时额外请求一次。手动输入 @ 指定的技能优先。">
        <input type="checkbox" disabled={busy} checked={access.autoSkill} onChange={e => void change({ autoSkill: e.target.checked })} />
      </Row>
      <Row name="本机工具包" desc="在学习对话文件夹的 _Prompts/Skills 下，每个技能可添加 tool.json。只启用可信的本机程序，配置改动后需要重新启用。只读模式不运行工具包。">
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
        <button className="btn secondary" disabled={busy} onClick={() => setManagerOpen(true)}>管理账户</button>
        <button className="btn secondary" disabled={busy} onClick={() => void run(async () => {})}>刷新服务</button>
      </Row>
      {accounts.map(a => <Row key={a.id} name={a.label} desc={!a.enabled ? '请检查授权' : a.kind === 'codex' ? '独立 Codex 运行时可能附加工具和协作指令。' : undefined}>
        {a.kind === 'plus' && <button className="btn secondary" disabled={busy} onClick={() => setManagerOpen(true)}>账户池管理</button>}
        {a.kind === 'plan' && <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.login(a.id))}>重新授权</button>}
        {a.kind !== 'plus' && <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.remove(a.id))}>移除账号</button>}
      </Row>)}
      <Row name="添加账号">
        <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.login())}>Continue with ChatGPT</button>
        <button className="btn secondary" disabled={busy} onClick={() => void run(() => host.importFile())}>导入 auth.json 或服务配置</button>
      </Row>
    </SettingGroup>
    <AgentAccountManagerModal
      open={managerOpen}
      onClose={() => {
        setManagerOpen(false);
        void run(async () => {});
      }}
    />
  </div>;
}
