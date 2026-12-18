import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { AgentBridge, AgentSkill } from '../../../desktop/src/agentTypes';
import { vaultRequestIdentity } from '../lib/api';
import Icon from './Icon';
import LoadingIndicator from './LoadingIndicator';

export function skillQuery(draft: string) {
  return /^\s*(?:@[\p{L}\p{N}_-]+\s+)*@([\p{L}\p{N}_-]*)$/u.exec(draft)?.[1];
}

export interface AgentSkillsHandle {
  move(delta: number): void;
  pick(): boolean;
}

export const AgentSkills = forwardRef<AgentSkillsHandle, {
  host: AgentBridge; draft: string; auto: boolean;
  onAuto(value: boolean): void; onInsert(value: string): void; close(): void;
}>(function AgentSkills({ host, draft, auto, onAuto, onInsert, close }, ref) {
  const [skills, set] = useState<AgentSkill[]>();
  const [error, fail] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const query = skillQuery(draft);

  useEffect(() => {
    let activeLoad = true;
    void vaultRequestIdentity().then(id => host.skills(id)).then(list => {
      if (activeLoad) set(list);
    }).catch(e => { if (activeLoad) fail(e instanceof Error ? e.message : String(e)); });
    return () => { activeLoad = false; };
  }, [host]);

  const visible = useMemo(() => skills?.filter(s => s.error || (s.manual || query === undefined) &&
    [s.id, s.name, s.description].some(value => value.toLowerCase().includes(query?.toLowerCase() ?? ''))), [skills, query]);

  const pickable = useMemo(() => (visible ?? []).filter(s => s.manual && !s.error), [visible]);

  useEffect(() => { setActive(0); }, [query, skills]);

  useEffect(() => {
    listRef.current?.querySelector('.agent-skill-item.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const insert = (id: string) => {
    const text = query === undefined ? draft : draft.slice(0, draft.lastIndexOf('@'));
    const leading = text.match(/^(?:@[\p{L}\p{N}_-]+\s+)*/u)![0];
    onInsert(leading.split(/\s+/).includes('@' + id) ? text : leading + '@' + id + ' ' + text.slice(leading.length));
  };

  useImperativeHandle(ref, () => ({
    move(delta: number) {
      if (!pickable.length) return;
      setActive(i => (i + delta + pickable.length) % pickable.length);
    },
    pick() {
      const target = pickable[active];
      if (!target) return false;
      insert(target.id);
      return true;
    },
  }), [pickable, active, draft, query]);

  const activeId = pickable[active]?.id;

  return <div className="agent-skills" role="region" aria-label="学习技能">
    <div className="agent-skill-header">
      <label className="agent-skill-toggle">
        <input type="checkbox" className="agent-switch" checked={auto} onChange={e => onAuto(e.target.checked)} />
        <span>自动选择</span>
      </label>
      <span className="agent-skill-hint" title="开启后有可用候选时自动额外请求一次选择技能，手动 @ 指定始终优先">有候选时自动匹配 · 手动优先</span>
      <button type="button" className="agent-icon-btn" onClick={close} aria-label="关闭技能列表" title="关闭"><Icon name="x" size={16} /></button>
    </div>
    {error && <p className="agent-skill-error" role="alert">{error}</p>}
    {!skills && !error && <div className="agent-skill-loading"><LoadingIndicator compact label="正在读取技能" /></div>}
    {visible && visible.length > 0 && <div className="agent-skill-list" ref={listRef}>
      {visible.map(s => {
        const disabled = !s.manual || !!s.error;
        const badgeClass = s.error ? 'agent-skill-badge is-error' : s.automatic ? 'agent-skill-badge is-auto' : 'agent-skill-badge';
        const badgeText = s.error ? '不可用' : s.automatic ? s.manual ? '手动或自动' : '仅自动' : s.manual ? '仅手动' : '已停用';
        return <button type="button" className={`agent-skill-item${!disabled && s.id === activeId ? ' is-active' : ''}`}
          key={s.id} disabled={disabled}
          onMouseEnter={() => { const idx = pickable.findIndex(item => item.id === s.id); if (idx >= 0) setActive(idx); }}
          onMouseDown={e => e.preventDefault()} onClick={() => insert(s.id)}>
          <div className="agent-skill-row">
            <strong>@{s.id}</strong>
            {s.name !== s.id && <span className="agent-skill-name">{s.name}</span>}
            <small className={badgeClass}>{badgeText}</small>
          </div>
          {(s.error || s.description) && <span className="agent-skill-desc">{s.error || s.description}</span>}
        </button>;
      })}
    </div>}
    {visible?.length === 0 && <p className="agent-skill-empty">
      {skills?.length ? '没有匹配的手动技能' : '在学习目录下添加 Prompts/Skills/技能名/SKILL.md 即可使用。'}
    </p>}
  </div>;
});
