import { useEffect, useState } from 'react';
import type { AgentBridge, AgentSkill } from '../../../desktop/src/agentTypes';
import { vaultRequestIdentity } from '../lib/api';

export function skillQuery(draft: string) {
  return /^\s*(?:@[\p{L}\p{N}_-]+\s+)*@([\p{L}\p{N}_-]*)$/u.exec(draft)?.[1];
}

export function AgentSkills({ host, draft, auto, onAuto, onInsert, close }: {
  host: AgentBridge; draft: string; auto: boolean;
  onAuto(value: boolean): void; onInsert(value: string): void; close(): void;
}) {
  const [skills, set] = useState<AgentSkill[]>();
  const [error, fail] = useState('');
  const query = skillQuery(draft);
  useEffect(() => {
    let active = true;
    void vaultRequestIdentity().then(id => host.skills(id)).then(list => {
      if (active) set(list);
    }).catch(e => { if (active) fail(String(e)); });
    return () => { active = false; };
  }, [host]);
  const visible = skills?.filter(s => s.error || (s.manual || query === undefined) &&
    [s.id, s.name, s.description].some(value => value.toLowerCase().includes(query?.toLowerCase() ?? '')));
  const insert = (id: string) => {
    const text = query === undefined ? draft : draft.slice(0, draft.lastIndexOf('@'));
    const leading = text.match(/^(?:@[\p{L}\p{N}_-]+\s+)*/u)![0];
    onInsert(leading.split(/\s+/).includes('@' + id) ? text : leading + '@' + id + ' ' + text.slice(leading.length));
  };
  return <div className="agent-skills" aria-label="学习技能">
    <div className="agent-skill-header">
      <label><input type="checkbox" checked={auto} onChange={e => onAuto(e.target.checked)} />自动选择</label>
      <span>有候选时额外请求一次，手动指定优先</span>
      <button onClick={close} aria-label="关闭技能列表">关闭</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {visible?.map(s => <button className="agent-skill-item" key={s.id} disabled={!s.manual || !!s.error}
      onMouseDown={e => e.preventDefault()} onClick={() => insert(s.id)}>
      <strong>@{s.id}</strong>
      {s.name !== s.id && <span>{s.name}</span>}
      <small>{s.error ? '不可用' : s.automatic ? s.manual ? '手动或自动' : '仅自动' : s.manual ? '仅手动' : '已停用'}</small>
      <span className="agent-skill-desc">{s.error || s.description}</span>
    </button>)}
    {visible?.length === 0 && <p>{skills?.length ? '没有匹配的手动技能' : '在学习目录下添加 Prompts/Skills/技能名/SKILL.md 即可使用。'}</p>}
  </div>;
}
